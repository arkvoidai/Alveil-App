import { z } from 'zod';
import type {
  OperationDefinition,
  OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createMultiParentMappedLineage } from '../model/Lineage';
import {
  PlatformError,
  type CoreCell,
  type CoreColumnType,
  type RootOriginMeta,
} from '../model/types';
import {
  buildDerivedDatasetVersion,
  makeUniqueColumnName,
  PREVIEW_ROW_LIMIT,
  SAFE_ROW_WARNING_THRESHOLD,
  sliceDatasetVersionForPreview,
} from './shared';

export const CombineAppendMappingSchema = z.object({
  targetName: z.string().trim().min(1),
  sourceColumnsBySlot: z.record(z.string(), z.string()),
});

export const CombineAppendConfigSchema = z.object({
  inputSlotOrder: z.array(z.string()).optional(),
  columnMappings: z.array(CombineAppendMappingSchema).optional(),
  createMissingColumns: z.boolean().default(true),
  addSourceColumn: z.boolean().default(true),
  sourceColumnName: z.string().trim().min(1).default('Source file'),
  outputLabel: z.string().trim().optional(),
});

export type CombineAppendConfig = z.infer<typeof CombineAppendConfigSchema>;

export interface AppendSchemaMismatch {
  readonly targetColumn: string;
  readonly presentInSlots: readonly string[];
  readonly missingInSlots: readonly string[];
  readonly distinctTypes: readonly CoreColumnType[];
}

export interface CombineAppendReport {
  readonly sourceCount: number;
  readonly rowsPerSlot: Readonly<Record<string, number>>;
  readonly totalRows: number;
  readonly schemaMismatches: readonly AppendSchemaMismatch[];
}

function resolveOrderedEntries(
  inputs: Readonly<Record<string, DatasetVersion>>,
  slotOrder?: readonly string[],
): Array<{ slot: string; version: DatasetVersion }> {
  const keys = Object.keys(inputs);
  let ordered: string[];
  if (slotOrder && slotOrder.length > 0) {
    ordered = [
      ...slotOrder.filter((k) => Boolean(inputs[k])),
      ...keys.filter((k) => !slotOrder.includes(k)).sort(),
    ];
  } else {
    const preferred = ['primary', 'secondary', 'left', 'right'];
    ordered = [
      ...preferred.filter((k) => Boolean(inputs[k])),
      ...keys.filter((k) => !preferred.includes(k)).sort(),
    ];
  }
  return ordered
    .map((slot) => ({ slot, version: inputs[slot]! }))
    .filter((e) => Boolean(e.version));
}

function resolveTargetColumns(
  entries: ReadonlyArray<{ slot: string; version: DatasetVersion }>,
  cfg: CombineAppendConfig,
): {
  columns: Array<{
    targetName: string;
    sourceColIdBySlot: Record<string, string | null>;
  }>;
  mismatches: AppendSchemaMismatch[];
} {
  const columns: Array<{
    targetName: string;
    sourceColIdBySlot: Record<string, string | null>;
  }> = [];
  const mismatches: AppendSchemaMismatch[] = [];

  if (cfg.columnMappings && cfg.columnMappings.length > 0) {
    for (const m of cfg.columnMappings) {
      const sourceColIdBySlot: Record<string, string | null> = {};
      const presentInSlots: string[] = [];
      const missingInSlots: string[] = [];
      const types = new Set<CoreColumnType>();

      for (const entry of entries) {
        const ref = m.sourceColumnsBySlot[entry.slot];
        const found = ref
          ? entry.version.schema.find(
              (c) =>
                c.id === ref ||
                c.displayName.toLowerCase() === ref.trim().toLowerCase(),
            )
          : undefined;
        if (found) {
          sourceColIdBySlot[entry.slot] = found.id;
          presentInSlots.push(entry.slot);
          types.add(found.confirmedType ?? found.inferredType);
        } else {
          sourceColIdBySlot[entry.slot] = null;
          missingInSlots.push(entry.slot);
        }
      }

      if (missingInSlots.length > 0 || types.size > 1) {
        mismatches.push({
          targetColumn: m.targetName,
          presentInSlots,
          missingInSlots,
          distinctTypes: Array.from(types),
        });
      }
      if (cfg.createMissingColumns || missingInSlots.length === 0) {
        columns.push({ targetName: m.targetName, sourceColIdBySlot });
      }
    }
    return { columns, mismatches };
  }

  // Automatic union / intersection by case-insensitive displayName
  const seenOrder: string[] = [];
  const byNorm = new Map<
    string,
    {
      targetName: string;
      bySlot: Record<string, { id: string; type: CoreColumnType }>;
    }
  >();

  for (const entry of entries) {
    for (const col of entry.version.schema) {
      const norm = col.displayName.trim().toLowerCase();
      let bucket = byNorm.get(norm);
      if (!bucket) {
        bucket = { targetName: col.displayName.trim(), bySlot: {} };
        byNorm.set(norm, bucket);
        seenOrder.push(norm);
      }
      if (!bucket.bySlot[entry.slot]) {
        bucket.bySlot[entry.slot] = {
          id: col.id,
          type: col.confirmedType ?? col.inferredType,
        };
      }
    }
  }

  for (const norm of seenOrder) {
    const bucket = byNorm.get(norm)!;
    const sourceColIdBySlot: Record<string, string | null> = {};
    const presentInSlots: string[] = [];
    const missingInSlots: string[] = [];
    const types = new Set<CoreColumnType>();

    for (const entry of entries) {
      const hit = bucket.bySlot[entry.slot];
      if (hit) {
        sourceColIdBySlot[entry.slot] = hit.id;
        presentInSlots.push(entry.slot);
        types.add(hit.type);
      } else {
        sourceColIdBySlot[entry.slot] = null;
        missingInSlots.push(entry.slot);
      }
    }

    if (missingInSlots.length > 0 || types.size > 1) {
      mismatches.push({
        targetColumn: bucket.targetName,
        presentInSlots,
        missingInSlots,
        distinctTypes: Array.from(types),
      });
    }

    if (cfg.createMissingColumns || missingInSlots.length === 0) {
      columns.push({ targetName: bucket.targetName, sourceColIdBySlot });
    }
  }

  return { columns, mismatches };
}

function executeAppendCore(
  inputs: Readonly<Record<string, DatasetVersion>>,
  cfg: CombineAppendConfig,
  ctx: Parameters<OperationDefinition<CombineAppendConfig>['execute']>[2],
  rowLimit?: number,
) {
  const entries = resolveOrderedEntries(inputs, cfg.inputSlotOrder);
  if (entries.length < 2) {
    throw new PlatformError({
      code: 'MISSING_INPUT_VERSION',
      title: 'Need at least two tables to append',
      whatHappened: `Stack rows (Append) requires at least 2 input tables; received ${entries.length}.`,
      whatIsUntouched: 'No combined dataset was created.',
      nextStep: 'Select two or more loaded tables before stacking rows.',
    });
  }

  const { columns: resolvedCols, mismatches } = resolveTargetColumns(entries, cfg);
  if (resolvedCols.length === 0) {
    throw new PlatformError({
      code: 'INVALID_CONFIG',
      title: 'No matching columns to append',
      whatHappened:
        'None of the columns matched across the selected tables with "create missing columns" disabled.',
      whatIsUntouched: 'No new dataset version was created.',
      nextStep: 'Enable "Create missing columns" or map matching column pairs explicitly.',
    });
  }

  const totalInputRows = entries.reduce((sum, e) => sum + e.version.rowCount, 0);
  const takeRows = rowLimit !== undefined ? Math.min(totalInputRows, rowLimit) : totalInputRows;

  const usedNamesLower = new Set<string>();
  const finalColNames = resolvedCols.map((c) =>
    makeUniqueColumnName(c.targetName, usedNamesLower),
  );
  const sourceColName = cfg.addSourceColumn
    ? makeUniqueColumnName(cfg.sourceColumnName, usedNamesLower)
    : null;

  const colBuffers: CoreCell[][] = resolvedCols.map(() => new Array<CoreCell>(takeRows));
  const sourceBuffer: CoreCell[] | null = sourceColName ? new Array<CoreCell>(takeRows) : null;
  const lineageEntries: Array<{ parentRefIndex: number; parentRowIndex: number }> = new Array(
    takeRows,
  );

  let outRow = 0;
  const rowsPerSlot: Record<string, number> = {};

  for (let sIdx = 0; sIdx < entries.length; sIdx += 1) {
    const entry = entries[sIdx]!;
    rowsPerSlot[entry.slot] = entry.version.rowCount;
    const sourceLabel = entry.version.origin.filename || entry.version.label;

    for (let r = 0; r < entry.version.rowCount && outRow < takeRows; r += 1) {
      if (outRow % 5000 === 0) {
        ctx.assertNotAborted();
        ctx.emitProgress({
          stage: 'appending',
          processed: outRow,
          total: takeRows,
          percent: Math.round((outRow / Math.max(1, takeRows)) * 100),
          detail: entry.version.label,
        });
      }
      for (let c = 0; c < resolvedCols.length; c += 1) {
        const srcColId = resolvedCols[c]!.sourceColIdBySlot[entry.slot];
        colBuffers[c]![outRow] = srcColId ? entry.version.getCell(srcColId, r) : null;
      }
      if (sourceBuffer) {
        sourceBuffer[outRow] = sourceLabel;
      }
      lineageEntries[outRow] = { parentRefIndex: sIdx, parentRowIndex: r };
      outRow += 1;
    }
  }

  const columnDefs: Array<{
    id: string;
    originalName: string;
    displayName: string;
    inferredType?: CoreColumnType;
    confirmedType?: CoreColumnType | null;
    raw: readonly CoreCell[];
  }> = resolvedCols.map((_c, idx) => ({
    id: `col_app_${idx}`,
    originalName: finalColNames[idx]!,
    displayName: finalColNames[idx]!,
    raw: colBuffers[idx]!,
  }));
  if (sourceColName && sourceBuffer) {
    columnDefs.push({
      id: 'col_app_source',
      originalName: sourceColName,
      displayName: sourceColName,
      inferredType: 'string',
      confirmedType: 'string',
      raw: sourceBuffer,
    });
  }

  const origin: RootOriginMeta = {
    filename: entries.map((e) => e.version.origin.filename).join(' + '),
    format: entries[0]!.version.origin.format,
    sheetName: null,
    headerRowIndex: 0,
    byteSize: entries.reduce((sum, e) => sum + e.version.origin.byteSize, 0),
    importedVia: 'connector',
  };

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: entries.map((e) => e.version.id),
    rootVersionId: entries[0]!.version.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `Appended (${entries.length} tables)`,
    origin,
    createdAt: ctx.idGen.now(),
    columns: columnDefs,
    rowCount: outRow,
    lineage: createMultiParentMappedLineage(
      entries.map((e) => e.version.id),
      lineageEntries,
    ),
  });

  const report: CombineAppendReport = {
    sourceCount: entries.length,
    rowsPerSlot,
    totalRows: totalInputRows,
    schemaMismatches: mismatches,
  };

  return { version, report, totalInputRows, mismatches };
}

export const combineAppendOperation: OperationDefinition<CombineAppendConfig> = {
  id: 'combine.append',
  version: '1.0.0',
  category: 'combine',
  title: 'Stack rows (Append)',
  description:
    'Stacks rows from two or more tables, aligning matching headers and reporting any column mismatches.',
  configSchema: CombineAppendConfigSchema as z.ZodType<CombineAppendConfig>,
  explain(cfg) {
    const mode = cfg.createMissingColumns
      ? 'adding missing columns as empty cells'
      : 'keeping shared columns only';
    const src = cfg.addSourceColumn ? ` and recording "${cfg.sourceColumnName}"` : '';
    return `Stack rows vertically (${mode}${src}).`;
  },
  plan(inputs, cfg) {
    const entries = resolveOrderedEntries(inputs, cfg.inputSlotOrder);
    const totalRows = entries.reduce((sum, e) => sum + e.version.rowCount, 0);
    const { columns, mismatches } = resolveTargetColumns(entries, cfg);
    const warnings: OperationPlanWarning[] = [];

    if (mismatches.length > 0) {
      warnings.push({
        code: 'SCHEMA_MISMATCH',
        severity: 'info',
        message: `${mismatches.length} column(s) differ across source tables (missing in some files or different types).`,
      });
    }
    if (totalRows > SAFE_ROW_WARNING_THRESHOLD) {
      warnings.push({
        code: 'LARGE_OUTPUT_ROWS',
        severity: 'warning',
        message: `Combined output has ${totalRows.toLocaleString()} rows (above the ${SAFE_ROW_WARNING_THRESHOLD.toLocaleString()}-row safe browser target).`,
      });
    }

    const estBytes = Math.max(4096, totalRows * Math.max(1, columns.length) * 16);
    return {
      estimatedOutputRows: totalRows,
      estimatedMemoryBytes: estBytes,
      warnings,
      metadata: { mismatches, columnCount: columns.length },
    };
  },
  preview(inputs, cfg, ctx) {
    const { version, report, totalInputRows, mismatches } = executeAppendCore(
      inputs,
      cfg,
      ctx,
      PREVIEW_ROW_LIMIT,
    );
    const warnings: OperationPlanWarning[] = [];
    if (mismatches.length > 0) {
      warnings.push({
        code: 'SCHEMA_MISMATCH',
        severity: 'info',
        message: `${mismatches.length} column(s) have schema differences across sources.`,
      });
    }
    return {
      previewDataset: sliceDatasetVersionForPreview(version, PREVIEW_ROW_LIMIT),
      totalOutputRows: totalInputRows,
      warnings,
      summary: `Previewing first ${Math.min(PREVIEW_ROW_LIMIT, totalInputRows)} of ${totalInputRows.toLocaleString()} stacked rows`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const { version, report } = executeAppendCore(inputs, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'appended dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Appended ${report.sourceCount} tables into ${version.rowCount.toLocaleString()} rows (${version.schema.length} columns)`,
      stats: {
        sourceCount: report.sourceCount,
        outputRows: version.rowCount,
        outputColumns: version.schema.length,
        mismatchCount: report.schemaMismatches.length,
      },
    };
  },
};
