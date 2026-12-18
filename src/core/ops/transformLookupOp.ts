import { z } from 'zod';
import type {
  OperationDefinition,
  OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createReconciledLineage } from '../model/Lineage';
import { PlatformError, type CoreCell } from '../model/types';
import {
  buildCompositeKeyForRow,
  buildDerivedDatasetVersion,
  KeyNormalisationRuleSchema,
  makeUniqueColumnName,
  PREVIEW_ROW_LIMIT,
  requireColumnOnDataset,
  requireDatasetInput,
  resolveKeyNormalisation,
  SAFE_ROW_WARNING_THRESHOLD,
} from './shared';

export const LookupKeyPairSchema = z.object({
  primaryColumnId: z.string().min(1),
  lookupColumnId: z.string().min(1),
  normalisation: KeyNormalisationRuleSchema.optional(),
});

export const TransformLookupConfigSchema = z.object({
  keyPairs: z.array(LookupKeyPairSchema).min(1, 'Select at least one lookup key pair.'),
  returnColumnIds: z.array(z.string()).min(1, 'Select at least one column to bring over.'),
  columnPrefix: z.string().default(''),
  duplicatePolicy: z
    .enum(['flag-all', 'keep-first-and-flag', 'error-on-duplicate'])
    .default('flag-all'),
  includeStatusColumn: z.boolean().default(true),
  outputLabel: z.string().trim().optional(),
});

export type TransformLookupConfig = z.infer<typeof TransformLookupConfigSchema>;

export interface LookupDuplicateKeyDetail {
  readonly displayKey: string;
  readonly lookupMatchCount: number;
  readonly lookupRowIndices: readonly number[];
}

export interface TransformLookupReport {
  readonly primaryRows: number;
  readonly lookupRows: number;
  readonly outputRows: number;
  readonly matchedRows: number;
  readonly notFoundRows: number;
  readonly duplicateMatchRows: number;
  readonly missingKeyRows: number;
  readonly duplicateKeys: readonly LookupDuplicateKeyDetail[];
}

function executeLookupCore(params: {
  primary: DatasetVersion;
  lookup: DatasetVersion;
  cfg: TransformLookupConfig;
  ctx: Parameters<OperationDefinition<TransformLookupConfig>['execute']>[2];
  rowLimit?: number;
}) {
  const { primary, lookup, cfg, ctx, rowLimit } = params;

  const primaryKeySpecs = cfg.keyPairs.map((kp) => ({
    columnId: requireColumnOnDataset(primary, kp.primaryColumnId, 'Lookup columns').id,
    normalisation: resolveKeyNormalisation(kp.normalisation),
  }));
  const lookupKeySpecs = cfg.keyPairs.map((kp) => ({
    columnId: requireColumnOnDataset(lookup, kp.lookupColumnId, 'Lookup columns').id,
    normalisation: resolveKeyNormalisation(kp.normalisation),
  }));

  const returnCols = cfg.returnColumnIds.map((id) =>
    requireColumnOnDataset(lookup, id, 'Lookup columns'),
  );

  // Build hash index of lookup table
  const lookupIndex = new Map<string, number[]>();
  const displayByKey = new Map<string, string>();
  const duplicateKeys: LookupDuplicateKeyDetail[] = [];

  for (let r = 0; r < lookup.rowCount; r += 1) {
    if (r % 10000 === 0 && r > 0) ctx.assertNotAborted();
    const keyRes = buildCompositeKeyForRow(lookup, r, lookupKeySpecs);
    if (!keyRes.ok) continue;
    const bucket = lookupIndex.get(keyRes.serialized);
    if (bucket) {
      bucket.push(r);
    } else {
      lookupIndex.set(keyRes.serialized, [r]);
      displayByKey.set(keyRes.serialized, keyRes.display);
    }
  }

  for (const [k, rowIndices] of lookupIndex.entries()) {
    if (rowIndices.length > 1) {
      duplicateKeys.push({
        displayKey: displayByKey.get(k) ?? k,
        lookupMatchCount: rowIndices.length,
        lookupRowIndices: rowIndices,
      });
    }
  }

  if (cfg.duplicatePolicy === 'error-on-duplicate' && duplicateKeys.length > 0) {
    const sample = duplicateKeys
      .slice(0, 5)
      .map((d) => `"${d.displayKey}" (${d.lookupMatchCount} rows)`)
      .join(', ');
    throw new PlatformError({
      code: 'LOOKUP_DUPLICATE_KEY',
      title: 'Duplicate keys found in lookup table',
      whatHappened: `Safe lookup detected duplicate key(s) in "${lookup.label}": ${sample}.`,
      whatIsUntouched: 'No enriched dataset was written.',
      nextStep:
        'Clean duplicate keys in the lookup file, or switch duplicate handling to "Flag all matches" or "Keep first and flag".',
    });
  }

  // First pass: calculate total output rows and match statuses cleanly
  let totalOutputRows = 0;
  let matchedRows = 0;
  let notFoundRows = 0;
  let duplicateMatchRows = 0;
  let missingKeyRows = 0;

  const primaryRowKeys = new Array<string | null>(primary.rowCount);
  for (let r = 0; r < primary.rowCount; r += 1) {
    if (r % 10000 === 0 && r > 0) ctx.assertNotAborted();
    const keyRes = buildCompositeKeyForRow(primary, r, primaryKeySpecs);
    if (!keyRes.ok) {
      primaryRowKeys[r] = null;
      missingKeyRows += 1;
      totalOutputRows += 1;
      continue;
    }
    primaryRowKeys[r] = keyRes.serialized;
    const matches = lookupIndex.get(keyRes.serialized);
    if (!matches || matches.length === 0) {
      notFoundRows += 1;
      totalOutputRows += 1;
    } else if (matches.length === 1) {
      matchedRows += 1;
      totalOutputRows += 1;
    } else {
      duplicateMatchRows += 1;
      totalOutputRows += cfg.duplicatePolicy === 'flag-all' ? matches.length : 1;
    }
  }

  const takeRows = rowLimit !== undefined ? Math.min(totalOutputRows, rowLimit) : totalOutputRows;

  const usedNamesLower = new Set<string>();
  const primaryOutNames = primary.schema.map((c) =>
    makeUniqueColumnName(c.displayName, usedNamesLower),
  );
  const returnOutNames = returnCols.map((c) => {
    const desired = cfg.columnPrefix ? `${cfg.columnPrefix}${c.displayName}` : c.displayName;
    if (usedNamesLower.has(desired.toLowerCase())) {
      return makeUniqueColumnName(`${c.displayName} (Lookup)`, usedNamesLower);
    }
    return makeUniqueColumnName(desired, usedNamesLower);
  });
  const statusColName = cfg.includeStatusColumn
    ? makeUniqueColumnName('_lookup_status', usedNamesLower)
    : null;

  const primaryBuffers: CoreCell[][] = primary.schema.map(() => new Array<CoreCell>(takeRows));
  const returnBuffers: CoreCell[][] = returnCols.map(() => new Array<CoreCell>(takeRows));
  const statusBuffer: CoreCell[] | null = statusColName ? new Array<CoreCell>(takeRows) : null;
  const lineagePairs: Array<{ leftRowIndex: number | null; rightRowIndex: number | null }> =
    new Array(takeRows);

  let outRow = 0;

  const pushRow = (pIdx: number, lIdx: number | null, status: string) => {
    if (outRow >= takeRows) return false;
    if (outRow % 10000 === 0 && outRow > 0) {
      ctx.assertNotAborted();
      ctx.emitProgress({
        stage: 'looking-up',
        processed: outRow,
        total: takeRows,
        percent: Math.round((outRow / Math.max(1, takeRows)) * 100),
      });
    }
    for (let c = 0; c < primary.schema.length; c += 1) {
      primaryBuffers[c]![outRow] = primary.getCell(primary.schema[c]!.id, pIdx);
    }
    for (let c = 0; c < returnCols.length; c += 1) {
      returnBuffers[c]![outRow] =
        lIdx !== null ? lookup.getCell(returnCols[c]!.id, lIdx) : null;
    }
    if (statusBuffer) {
      statusBuffer[outRow] = status;
    }
    lineagePairs[outRow] = { leftRowIndex: pIdx, rightRowIndex: lIdx };
    outRow += 1;
    return outRow < takeRows;
  };

  for (let r = 0; r < primary.rowCount && outRow < takeRows; r += 1) {
    const key = primaryRowKeys[r];
    if (key === null) {
      pushRow(r, null, 'MISSING_KEY');
      continue;
    }
    const matches = lookupIndex.get(key);
    if (!matches || matches.length === 0) {
      pushRow(r, null, 'NOT_FOUND');
    } else if (matches.length === 1) {
      pushRow(r, matches[0]!, 'MATCHED');
    } else if (cfg.duplicatePolicy === 'keep-first-and-flag') {
      pushRow(r, matches[0]!, 'DUPLICATE_MATCH');
    } else {
      for (const lIdx of matches) {
        if (!pushRow(r, lIdx, 'DUPLICATE_MATCH')) break;
      }
    }
  }

  const finalCols = [
    ...primary.schema.map((c, idx) => ({
      id: c.id,
      originalName: primaryOutNames[idx]!,
      displayName: primaryOutNames[idx]!,
      inferredType: c.inferredType,
      confirmedType: c.confirmedType,
      raw: primaryBuffers[idx]!,
    })),
    ...returnCols.map((c, idx) => ({
      id: `col_lkp_${idx}`,
      originalName: returnOutNames[idx]!,
      displayName: returnOutNames[idx]!,
      inferredType: c.inferredType,
      confirmedType: c.confirmedType,
      raw: returnBuffers[idx]!,
    })),
  ];

  if (statusColName && statusBuffer) {
    finalCols.push({
      id: 'col_lkp_status',
      originalName: statusColName,
      displayName: statusColName,
      inferredType: 'string',
      confirmedType: 'string',
      raw: statusBuffer,
    });
  }

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: [primary.id, lookup.id],
    rootVersionId: primary.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `${primary.label} + lookup (${lookup.label})`,
    origin: primary.origin,
    createdAt: ctx.idGen.now(),
    columns: finalCols,
    rowCount: outRow,
    lineage: createReconciledLineage(primary.id, lookup.id, lineagePairs),
  });

  const report: TransformLookupReport = {
    primaryRows: primary.rowCount,
    lookupRows: lookup.rowCount,
    outputRows: totalOutputRows,
    matchedRows,
    notFoundRows,
    duplicateMatchRows,
    missingKeyRows,
    duplicateKeys,
  };

  return { version, report };
}

export const transformLookupOperation: OperationDefinition<TransformLookupConfig> = {
  id: 'transform.lookup',
  version: '1.0.0',
  category: 'transform',
  title: 'Safe lookup (VLOOKUP)',
  description:
    'Enriches a primary table with columns from a reference table while explicitly flagging duplicate lookup keys.',
  configSchema: TransformLookupConfigSchema as z.ZodType<TransformLookupConfig>,
  explain(cfg) {
    return `Look up ${cfg.returnColumnIds.length} column(s) using ${cfg.keyPairs.length} key pair(s) (${cfg.duplicatePolicy}).`;
  },
  plan(inputs, cfg, ctx) {
    const primary = requireDatasetInput(inputs, 'primary', 'Safe lookup');
    const lookup = requireDatasetInput(inputs, 'lookup', 'Safe lookup');
    const { report } = executeLookupCore({ primary, lookup, cfg, ctx, rowLimit: 0 });
    const warnings: OperationPlanWarning[] = [];
    if (report.duplicateKeys.length > 0) {
      warnings.push({
        code: 'LOOKUP_DUPLICATES_PRESENT',
        severity: cfg.duplicatePolicy === 'error-on-duplicate' ? 'danger' : 'warning',
        message: `${report.duplicateKeys.length} key(s) appear multiple times in "${lookup.label}".`,
      });
    }
    if (report.outputRows > SAFE_ROW_WARNING_THRESHOLD) {
      warnings.push({
        code: 'LARGE_OUTPUT_ROWS',
        severity: 'warning',
        message: `Lookup output reaches ${report.outputRows.toLocaleString()} rows.`,
      });
    }
    return {
      estimatedOutputRows: report.outputRows,
      estimatedMemoryBytes: Math.max(
        4096,
        report.outputRows * (primary.schema.length + cfg.returnColumnIds.length + 1) * 16,
      ),
      warnings,
      metadata: {
        duplicateKeyCount: report.duplicateKeys.length,
        notFoundRows: report.notFoundRows,
      },
    };
  },
  preview(inputs, cfg, ctx) {
    const primary = requireDatasetInput(inputs, 'primary', 'Safe lookup');
    const lookup = requireDatasetInput(inputs, 'lookup', 'Safe lookup');
    const { version, report } = executeLookupCore({
      primary,
      lookup,
      cfg,
      ctx,
      rowLimit: PREVIEW_ROW_LIMIT,
    });
    const warnings: OperationPlanWarning[] = [];
    if (report.duplicateKeys.length > 0) {
      warnings.push({
        code: 'LOOKUP_DUPLICATES_PRESENT',
        severity: 'warning',
        message: `${report.duplicateKeys.length} key(s) have multiple rows in the lookup table and will be explicitly flagged.`,
      });
    }
    return {
      previewDataset: version,
      totalOutputRows: report.outputRows,
      warnings,
      summary: `${report.matchedRows.toLocaleString()} matched, ${report.duplicateMatchRows.toLocaleString()} duplicate-flagged, ${report.notFoundRows.toLocaleString()} not found`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const primary = requireDatasetInput(inputs, 'primary', 'Safe lookup');
    const lookup = requireDatasetInput(inputs, 'lookup', 'Safe lookup');
    const { version, report } = executeLookupCore({ primary, lookup, cfg, ctx });
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'lookup-enriched dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Lookup added ${cfg.returnColumnIds.length} column(s) across ${version.rowCount.toLocaleString()} rows (${report.duplicateMatchRows.toLocaleString()} duplicate-flagged)`,
      stats: {
        primaryRows: report.primaryRows,
        outputRows: version.rowCount,
        matchedRows: report.matchedRows,
        notFoundRows: report.notFoundRows,
        duplicateMatchRows: report.duplicateMatchRows,
        missingKeyRows: report.missingKeyRows,
        duplicateLookupKeys: report.duplicateKeys.length,
      },
    };
  },
};
