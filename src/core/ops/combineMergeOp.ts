import { z } from 'zod';
import type {
  OperationDefinition,
  OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createCompositeLineage } from '../model/Lineage';
import {
  PlatformError,
  type CoreCell,
  type CoreColumnType,
  type RootOriginMeta,
} from '../model/types';
import {
  buildCompositeKeyForRow,
  buildDerivedDatasetVersion,
  isCellBlank,
  KeyNormalisationRuleSchema,
  makeUniqueColumnName,
  PREVIEW_ROW_LIMIT,
  requireColumnOnDataset,
  resolveKeyNormalisation,
  SAFE_ROW_WARNING_THRESHOLD,
} from './shared';

export const CombineMergeConfigSchema = z.object({
  keyColumnsBySlot: z.record(z.string(), z.array(z.string()).min(1)),
  keyNormalisation: KeyNormalisationRuleSchema.optional(),
  sourceOrder: z.array(z.string()).optional(),
  columnPrecedence: z.record(z.string(), z.array(z.string())).optional(),
  treatBlankAsMissing: z.boolean().default(true),
  includeConflictCountColumn: z.boolean().default(true),
  outputLabel: z.string().trim().optional(),
});

export type CombineMergeConfig = z.infer<typeof CombineMergeConfigSchema>;

export interface MergeConflictCandidate {
  readonly sourceSlot: string;
  readonly sourceFilename: string;
  readonly rowIndex: number;
  readonly value: CoreCell;
}

export interface MergeConflictRecord {
  readonly keyDisplay: string;
  readonly serializedKey: string;
  readonly columnName: string;
  readonly chosenSourceSlot: string;
  readonly chosenValue: CoreCell;
  readonly candidates: readonly MergeConflictCandidate[];
}

export interface CombineMergeReport {
  readonly sourceSlots: readonly string[];
  readonly totalInputRows: number;
  readonly mergedOutputRows: number;
  readonly conflictCount: number;
  readonly conflictedRowCount: number;
  readonly missingKeyRowsDroppedCount: number;
  readonly conflicts: readonly MergeConflictRecord[];
}

function resolveMergeSources(
  inputs: Readonly<Record<string, DatasetVersion>>,
  sourceOrder?: readonly string[],
): Array<{ slot: string; version: DatasetVersion }> {
  const keys = Object.keys(inputs);
  let ordered: string[];
  if (sourceOrder && sourceOrder.length > 0) {
    ordered = [
      ...sourceOrder.filter((k) => Boolean(inputs[k])),
      ...keys.filter((k) => !sourceOrder.includes(k)).sort(),
    ];
  } else {
    const preferred = ['left', 'right', 'primary', 'secondary'];
    ordered = [
      ...preferred.filter((k) => Boolean(inputs[k])),
      ...keys.filter((k) => !preferred.includes(k)).sort(),
    ];
  }
  return ordered
    .map((slot) => ({ slot, version: inputs[slot]! }))
    .filter((e) => Boolean(e.version));
}

function cellEqual(a: CoreCell, b: CoreCell): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return String(a) === String(b);
}

function executeMergeCore(
  inputs: Readonly<Record<string, DatasetVersion>>,
  cfg: CombineMergeConfig,
  ctx: Parameters<OperationDefinition<CombineMergeConfig>['execute']>[2],
  rowLimit?: number,
) {
  const sources = resolveMergeSources(inputs, cfg.sourceOrder);
  if (sources.length < 2) {
    throw new PlatformError({
      code: 'MISSING_INPUT_VERSION',
      title: 'Need at least two tables to merge',
      whatHappened: `Coalescing records requires at least 2 source tables; got ${sources.length}.`,
      whatIsUntouched: 'No merged dataset was created.',
      nextStep: 'Provide at least two input datasets with key columns selected.',
    });
  }

  const norm = resolveKeyNormalisation(cfg.keyNormalisation);
  const keySpecsBySlot: Record<string, Array<{ columnId: string; normalisation: typeof norm }>> = {};

  let expectedKeyLen: number | null = null;
  for (const src of sources) {
    const colRefs = cfg.keyColumnsBySlot[src.slot];
    if (!colRefs || colRefs.length === 0) {
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'Missing key mapping for merge source',
        whatHappened: `Source "${src.version.label}" (slot "${src.slot}") has no key column configured.`,
        whatIsUntouched: 'No merged dataset was written.',
        nextStep: 'Select matching key columns for every input table.',
      });
    }
    if (expectedKeyLen !== null && colRefs.length !== expectedKeyLen) {
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'Composite key length mismatch',
        whatHappened: 'Every source table in a merge must have the same number of key columns.',
        whatIsUntouched: 'No merged dataset was written.',
        nextStep: 'Ensure each source table maps the same number of key parts.',
      });
    }
    expectedKeyLen = colRefs.length;
    keySpecsBySlot[src.slot] = colRefs.map((ref) => ({
      columnId: requireColumnOnDataset(src.version, ref, 'Merge records').id,
      normalisation: norm,
    }));
  }

  // Group records by composite key preserving first-seen key order
  interface KeyBucket {
    serialized: string;
    display: string;
    rowsBySourceIdx: Array<{ srcIdx: number; rowIndex: number }>;
  }
  const keyOrder: string[] = [];
  const buckets = new Map<string, KeyBucket>();
  let missingKeyRowsDroppedCount = 0;

  for (let sIdx = 0; sIdx < sources.length; sIdx += 1) {
    const src = sources[sIdx]!;
    const specs = keySpecsBySlot[src.slot]!;
    for (let r = 0; r < src.version.rowCount; r += 1) {
      if (r % 5000 === 0 && r > 0) ctx.assertNotAborted();
      const keyRes = buildCompositeKeyForRow(src.version, r, specs);
      if (!keyRes.ok) {
        missingKeyRowsDroppedCount += 1;
        continue;
      }
      let b = buckets.get(keyRes.serialized);
      if (!b) {
        b = {
          serialized: keyRes.serialized,
          display: keyRes.display,
          rowsBySourceIdx: [],
        };
        buckets.set(keyRes.serialized, b);
        keyOrder.push(keyRes.serialized);
      }
      b.rowsBySourceIdx.push({ srcIdx: sIdx, rowIndex: r });
    }
  }

  // Unified output columns across all sources by trimmed lowercase header
  const colNamesOrdered: string[] = [];
  const colIdLookupByNorm = new Map<
    string,
    {
      displayName: string;
      colIdBySrcIdx: Record<number, string | undefined>;
    }
  >();

  for (let sIdx = 0; sIdx < sources.length; sIdx += 1) {
    for (const col of sources[sIdx]!.version.schema) {
      const normName = col.displayName.trim().toLowerCase();
      let entry = colIdLookupByNorm.get(normName);
      if (!entry) {
        entry = { displayName: col.displayName.trim(), colIdBySrcIdx: {} };
        colIdLookupByNorm.set(normName, entry);
        colNamesOrdered.push(normName);
      }
      if (!entry.colIdBySrcIdx[sIdx]) {
        entry.colIdBySrcIdx[sIdx] = col.id;
      }
    }
  }

  const slotToSrcIdx = new Map<string, number>();
  sources.forEach((s, idx) => slotToSrcIdx.set(s.slot, idx));

  const totalGroups = keyOrder.length;
  const takeGroups = rowLimit !== undefined ? Math.min(totalGroups, rowLimit) : totalGroups;

  const usedNamesLower = new Set<string>();
  const outputColNames = colNamesOrdered.map((n) =>
    makeUniqueColumnName(colIdLookupByNorm.get(n)!.displayName, usedNamesLower),
  );
  const conflictColName = cfg.includeConflictCountColumn
    ? makeUniqueColumnName('_merge_conflicts', usedNamesLower)
    : null;

  const colBuffers: CoreCell[][] = colNamesOrdered.map(() => new Array<CoreCell>(takeGroups));
  const conflictCountBuffer: CoreCell[] | null = conflictColName
    ? new Array<CoreCell>(takeGroups)
    : null;
  const contributorsByRow: Array<Array<readonly [number, number]>> = new Array(takeGroups);
  const conflicts: MergeConflictRecord[] = [];
  let conflictedRowCount = 0;

  for (let g = 0; g < takeGroups; g += 1) {
    if (g % 2500 === 0 && g > 0) {
      ctx.assertNotAborted();
      ctx.emitProgress({
        stage: 'merging',
        processed: g,
        total: takeGroups,
        percent: Math.round((g / Math.max(1, takeGroups)) * 100),
      });
    }

    const bucket = buckets.get(keyOrder[g]!)!;
    contributorsByRow[g] = bucket.rowsBySourceIdx.map(
      (item): readonly [number, number] => [item.srcIdx, item.rowIndex],
    );

    let rowConflicts = 0;

    for (let cIdx = 0; cIdx < colNamesOrdered.length; cIdx += 1) {
      const colMeta = colIdLookupByNorm.get(colNamesOrdered[cIdx]!)!;
      const colName = outputColNames[cIdx]!;

      // Determine precedence order for this column
      const customSlots =
        cfg.columnPrecedence?.[colName] ?? cfg.columnPrecedence?.[colMeta.displayName];
      const orderedSrcIndices: number[] = [];
      if (customSlots && customSlots.length > 0) {
        for (const s of customSlots) {
          const idx = slotToSrcIdx.get(s);
          if (idx !== undefined && !orderedSrcIndices.includes(idx)) {
            orderedSrcIndices.push(idx);
          }
        }
      }
      for (let idx = 0; idx < sources.length; idx += 1) {
        if (!orderedSrcIndices.includes(idx)) orderedSrcIndices.push(idx);
      }

      // Collect non-missing candidate values across all occurrences in precedence order
      const candidates: MergeConflictCandidate[] = [];
      for (const sIdx of orderedSrcIndices) {
        const colId = colMeta.colIdBySrcIdx[sIdx];
        if (!colId) continue;
        const src = sources[sIdx]!;
        for (const item of bucket.rowsBySourceIdx) {
          if (item.srcIdx !== sIdx) continue;
          const val = src.version.getCell(colId, item.rowIndex);
          const missing = cfg.treatBlankAsMissing ? isCellBlank(val) : val === null;
          if (!missing) {
            candidates.push({
              sourceSlot: src.slot,
              sourceFilename: src.version.origin.filename,
              rowIndex: item.rowIndex,
              value: val,
            });
          }
        }
      }

      if (candidates.length === 0) {
        colBuffers[cIdx]![g] = null;
        continue;
      }

      const chosen = candidates[0]!;
      colBuffers[cIdx]![g] = chosen.value;

      // Detect distinct conflicting values across candidates
      const hasDisagreement = candidates.some((cand) => !cellEqual(cand.value, chosen.value));
      if (hasDisagreement) {
        rowConflicts += 1;
        conflicts.push({
          keyDisplay: bucket.display,
          serializedKey: bucket.serialized,
          columnName: colName,
          chosenSourceSlot: chosen.sourceSlot,
          chosenValue: chosen.value,
          candidates,
        });
      }
    }

    if (rowConflicts > 0) {
      conflictedRowCount += 1;
    }
    if (conflictCountBuffer) {
      conflictCountBuffer[g] = rowConflicts;
    }
  }

  const finalCols: Array<{
    id: string;
    originalName: string;
    displayName: string;
    inferredType?: CoreColumnType;
    confirmedType?: CoreColumnType | null;
    raw: readonly CoreCell[];
  }> = colNamesOrdered.map((_n, idx) => ({
    id: `col_mg_${idx}`,
    originalName: outputColNames[idx]!,
    displayName: outputColNames[idx]!,
    raw: colBuffers[idx]!,
  }));
  if (conflictColName && conflictCountBuffer) {
    finalCols.push({
      id: 'col_mg_conflicts',
      originalName: conflictColName,
      displayName: conflictColName,
      inferredType: 'integer',
      confirmedType: 'integer',
      raw: conflictCountBuffer,
    });
  }

  const origin: RootOriginMeta = {
    filename: sources.map((s) => s.version.origin.filename).join(' ⊕ '),
    format: sources[0]!.version.origin.format,
    sheetName: null,
    headerRowIndex: 0,
    byteSize: sources.reduce((sum, s) => sum + s.version.origin.byteSize, 0),
    importedVia: 'connector',
  };

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: sources.map((s) => s.version.id),
    rootVersionId: sources[0]!.version.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `Merged (${sources.map((s) => s.version.label).join(', ')})`,
    origin,
    createdAt: ctx.idGen.now(),
    columns: finalCols,
    rowCount: takeGroups,
    lineage: createCompositeLineage(
      sources.map((s) => s.version.id),
      contributorsByRow,
    ),
  });

  const report: CombineMergeReport = {
    sourceSlots: sources.map((s) => s.slot),
    totalInputRows: sources.reduce((sum, s) => sum + s.version.rowCount, 0),
    mergedOutputRows: totalGroups,
    conflictCount: conflicts.length,
    conflictedRowCount,
    missingKeyRowsDroppedCount,
    conflicts,
  };

  return { version, report, totalGroups };
}

export const combineMergeOperation: OperationDefinition<CombineMergeConfig> = {
  id: 'combine.merge',
  version: '1.0.0',
  category: 'combine',
  title: 'Merge records by precedence',
  description:
    'Coalesces matching key records across multiple tables with per-column source precedence and full conflict reporting.',
  configSchema: CombineMergeConfigSchema as z.ZodType<CombineMergeConfig>,
  explain(cfg) {
    const order = cfg.sourceOrder?.length ? cfg.sourceOrder.join(' → ') : 'configured sources';
    const overrides = cfg.columnPrecedence ? Object.keys(cfg.columnPrecedence).length : 0;
    return `Merge records by key prioritizing ${order}${overrides > 0 ? ` (${overrides} column override${overrides === 1 ? '' : 's'})` : ''} and flag every conflict.`;
  },
  plan(inputs, cfg, ctx) {
    const { report, version } = executeMergeCore(inputs, cfg, ctx, 5000);
    const warnings: OperationPlanWarning[] = [];
    if (report.conflictCount > 0) {
      warnings.push({
        code: 'MERGE_CONFLICTS',
        severity: 'warning',
        message: `Detected ${report.conflictCount} field conflict(s) in sample; all conflicting values will be recorded in the report.`,
      });
    }
    if (report.mergedOutputRows > SAFE_ROW_WARNING_THRESHOLD) {
      warnings.push({
        code: 'LARGE_OUTPUT_ROWS',
        severity: 'warning',
        message: `Merged output has ${report.mergedOutputRows.toLocaleString()} unique keys.`,
      });
    }
    return {
      estimatedOutputRows: report.mergedOutputRows,
      estimatedMemoryBytes: Math.max(
        4096,
        (version.estimateMemoryBytes() / Math.max(1, version.rowCount)) *
          report.mergedOutputRows,
      ),
      warnings,
    };
  },
  preview(inputs, cfg, ctx) {
    const { version, report, totalGroups } = executeMergeCore(
      inputs,
      cfg,
      ctx,
      PREVIEW_ROW_LIMIT,
    );
    const warnings: OperationPlanWarning[] = [];
    if (report.conflictCount > 0) {
      warnings.push({
        code: 'MERGE_CONFLICTS',
        severity: 'info',
        message: `${report.conflictCount} value conflict(s) detected in preview rows and logged for review.`,
      });
    }
    return {
      previewDataset: version,
      totalOutputRows: totalGroups,
      warnings,
      summary: `Previewing first ${version.rowCount} of ${totalGroups.toLocaleString()} merged records (${report.conflictCount} conflicts in preview)`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const { version, report } = executeMergeCore(inputs, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'merged dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Merged ${report.totalInputRows.toLocaleString()} rows into ${version.rowCount.toLocaleString()} unique records (${report.conflictCount} conflicts logged)`,
      stats: {
        totalInputRows: report.totalInputRows,
        outputRows: version.rowCount,
        conflictCount: report.conflictCount,
        conflictedRowCount: report.conflictedRowCount,
        missingKeyRowsDroppedCount: report.missingKeyRowsDroppedCount,
      },
    };
  },
};
