import { z } from 'zod';
import { runDeterministicReconciliation } from '../../engine/reconciliation/reconcile';
import type {
  ReconciliationConfig,
  ReconciliationRun,
} from '../../engine/reconciliation/types';
import { createDatasetVersion, type DatasetVersion } from '../model/DatasetVersion';
import { buildColumnStore } from '../model/ColumnStore';
import { createReconciledLineage } from '../model/Lineage';
import {
  PlatformError,
  type ColumnDef,
  type CoreCell,
  type RootOriginMeta,
} from '../model/types';
import type { OperationDefinition } from '../engine/Operation';
import { datasetVersionToColumnarDataset } from '../engine/VersionBridge';

const KeyNormalisationSchema = z.object({
  trimSpaces: z.boolean(),
  collapseSpaces: z.boolean(),
  ignoreCapitals: z.boolean(),
  removeLeadingZeros: z.boolean(),
  standardizeNumbers: z.object({
    enabled: z.boolean(),
    thousandsSeparator: z.enum([',', '.', ' ', 'none']),
    decimalSeparator: z.enum(['.', ',']),
  }),
  standardizeDates: z.object({
    enabled: z.boolean(),
    sourceFormat: z.enum([
      'auto-strict',
      'YYYY-MM-DD',
      'MM/DD/YYYY',
      'DD/MM/YYYY',
      'DD-MM-YYYY',
      'MM-DD-YYYY',
      'MMM DD, YYYY',
      'EXCEL_SERIAL',
    ]),
  }),
});

export const ReconcileMatchConfigSchema = z.object({
  config: z.object({
    leftDataset: z.object({
      datasetId: z.string(),
      filename: z.string(),
      sheetName: z.string().nullable(),
      rowCount: z.number().int().min(0),
      usedCleanedDataset: z.boolean(),
      cleaningStepSummaries: z.array(z.string()),
    }),
    rightDataset: z.object({
      datasetId: z.string(),
      filename: z.string(),
      sheetName: z.string().nullable(),
      rowCount: z.number().int().min(0),
      usedCleanedDataset: z.boolean(),
      cleaningStepSummaries: z.array(z.string()),
    }),
    mappings: z.array(z.any()),
    keyParts: z
      .array(
        z.object({
          id: z.string(),
          mappingId: z.string(),
          leftColumnId: z.string(),
          rightColumnId: z.string(),
          leftColumnName: z.string(),
          rightColumnName: z.string(),
          normalisation: KeyNormalisationSchema,
        }),
      )
      .min(1, 'Select at least one ID column pair.'),
    comparisons: z.array(z.any()),
  }),
  leftRowOriginIndices: z.array(z.number().int().min(0)).optional(),
  rightRowOriginIndices: z.array(z.number().int().min(0)).optional(),
});

export type ReconcileMatchConfig = z.infer<typeof ReconcileMatchConfigSchema>;

function buildReconciledChildVersion(params: {
  id: string;
  label: string;
  runId: string;
  createdAt: number;
  leftVersion: DatasetVersion;
  rightVersion: DatasetVersion;
  rows: Array<{
    key: string;
    disposition: string;
    detail: string;
    leftRowIndex: number | null;
    rightRowIndex: number | null;
  }>;
}): DatasetVersion {
  const schema: ColumnDef[] = [
    {
      id: 'col_key',
      originalName: 'ID Key',
      displayName: 'ID Key',
      position: 0,
      inferredType: 'identifier',
      confirmedType: 'identifier',
      nullCount: 0,
      rawPreserved: true,
      sampleValues: params.rows.slice(0, 5).map((r) => r.key),
    },
    {
      id: 'col_disp',
      originalName: 'Outcome',
      displayName: 'Outcome',
      position: 1,
      inferredType: 'string',
      confirmedType: 'string',
      nullCount: 0,
      rawPreserved: true,
      sampleValues: params.rows.slice(0, 5).map((r) => r.disposition),
    },
    {
      id: 'col_row_a',
      originalName: 'File A Row',
      displayName: 'File A Row',
      position: 2,
      inferredType: 'integer',
      confirmedType: 'integer',
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    },
    {
      id: 'col_row_b',
      originalName: 'File B Row',
      displayName: 'File B Row',
      position: 3,
      inferredType: 'integer',
      confirmedType: 'integer',
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    },
    {
      id: 'col_detail',
      originalName: 'Detail',
      displayName: 'Detail',
      position: 4,
      inferredType: 'string',
      confirmedType: 'string',
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    },
  ];

  const colKey: CoreCell[] = params.rows.map((r) => r.key);
  const colDisp: CoreCell[] = params.rows.map((r) => r.disposition);
  const colRowA: CoreCell[] = params.rows.map((r) =>
    r.leftRowIndex === null ? null : r.leftRowIndex + 1,
  );
  const colRowB: CoreCell[] = params.rows.map((r) =>
    r.rightRowIndex === null ? null : r.rightRowIndex + 1,
  );
  const colDetail: CoreCell[] = params.rows.map((r) => r.detail);

  const store = buildColumnStore(
    schema.map((s) => s.id),
    {
      col_key: { raw: colKey, inferredType: 'identifier' },
      col_disp: { raw: colDisp, inferredType: 'string' },
      col_row_a: { raw: colRowA, inferredType: 'integer' },
      col_row_b: { raw: colRowB, inferredType: 'integer' },
      col_detail: { raw: colDetail, inferredType: 'string' },
    },
    params.rows.length,
  );

  const origin: RootOriginMeta = {
    filename: `${params.leftVersion.origin.filename} vs ${params.rightVersion.origin.filename}`,
    format: params.leftVersion.origin.format,
    sheetName: null,
    headerRowIndex: 0,
    byteSize: 0,
    importedVia: 'connector',
  };

  return createDatasetVersion({
    id: params.id,
    parentIds: [params.leftVersion.id, params.rightVersion.id],
    rootVersionId: params.leftVersion.rootVersionId,
    operationRunId: params.runId,
    label: params.label,
    origin,
    createdAt: params.createdAt,
    schema,
    store,
    lineage: createReconciledLineage(
      params.leftVersion.id,
      params.rightVersion.id,
      params.rows.map((r) => ({
        leftRowIndex: r.leftRowIndex,
        rightRowIndex: r.rightRowIndex,
      })),
    ),
  });
}

export const reconcileMatchOperation: OperationDefinition<ReconcileMatchConfig> = {
  id: 'reconcile.match',
  version: '1.0.0',
  category: 'reconcile',
  title: 'Compare & reconcile datasets',
  description:
    'Deterministic key pairing and field-by-field comparison with full row accounting and bi-directional parent lineage.',
  configSchema: ReconcileMatchConfigSchema as z.ZodType<ReconcileMatchConfig>,
  explain(cfg, summary) {
    if (summary) return summary;
    const keys = cfg.config.keyParts
      .map((k) =>
        k.leftColumnName === k.rightColumnName
          ? k.leftColumnName
          : `${k.leftColumnName} ↔ ${k.rightColumnName}`,
      )
      .join(' + ');
    return `Compare tables on ${keys || 'ID keys'} across ${cfg.config.comparisons.length} field rule(s).`;
  },
  execute(inputs, cfg, ctx) {
    ctx.assertNotAborted();
    const leftVersion = inputs['left'];
    const rightVersion = inputs['right'];
    if (!leftVersion || !rightVersion) {
      throw new PlatformError({
        code: 'MISSING_INPUT_VERSION',
        title: 'Missing dataset for comparison',
        whatHappened: 'Both "left" (File A) and "right" (File B) DatasetVersions are required.',
        whatIsUntouched: 'No comparison run was written.',
        nextStep: 'Select both File A and File B datasets before comparing.',
      });
    }

    const leftCol = datasetVersionToColumnarDataset(leftVersion);
    const rightCol = datasetVersionToColumnarDataset(rightVersion);

    const run: ReconciliationRun = runDeterministicReconciliation({
      leftDataset: leftCol,
      rightDataset: rightCol,
      leftRowOriginIndices: cfg.leftRowOriginIndices,
      rightRowOriginIndices: cfg.rightRowOriginIndices,
      config: cfg.config as unknown as ReconciliationConfig,
      runId: ctx.runId,
      shouldAbort: () => Boolean(ctx.signal?.aborted),
      onProgress: (p) => {
        ctx.emitProgress({
          stage: p.stage,
          processed: p.processed,
          total: p.total,
          percent: p.percent,
        });
      },
    });

    // Map serializedKey -> 0-based parent DatasetVersion row indices cleanly via dispositionsA / dispositionsB
    const leftRowsByKey = new Map<string, number[]>();
    for (const d of run.dispositionsA) {
      if (!d.serializedKey) continue;
      const arr = leftRowsByKey.get(d.serializedKey);
      if (arr) arr.push(d.rowIndex);
      else leftRowsByKey.set(d.serializedKey, [d.rowIndex]);
    }
    const rightRowsByKey = new Map<string, number[]>();
    for (const d of run.dispositionsB) {
      if (!d.serializedKey) continue;
      const arr = rightRowsByKey.get(d.serializedKey);
      if (arr) arr.push(d.rowIndex);
      else rightRowsByKey.set(d.serializedKey, [d.rowIndex]);
    }

    const now = ctx.idGen.now();

    const matchedRows = run.results
      .filter((r) => r.category === 'match')
      .map((r) => ({
        key: r.displayKey,
        disposition: r.dispositionCode,
        detail: r.reasonText,
        leftRowIndex: r.serializedKey
          ? (leftRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
        rightRowIndex: r.serializedKey
          ? (rightRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
      }));

    const differsRows = run.results
      .filter((r) => r.category === 'differs')
      .map((r) => ({
        key: r.displayKey,
        disposition: r.dispositionCode,
        detail: r.reasonText,
        leftRowIndex: r.serializedKey
          ? (leftRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
        rightRowIndex: r.serializedKey
          ? (rightRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
      }));

    const onlyARows = run.results
      .filter((r) => r.category === 'only-in-A')
      .map((r) => ({
        key: r.displayKey,
        disposition: r.dispositionCode,
        detail: r.reasonText,
        leftRowIndex: r.serializedKey
          ? (leftRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
        rightRowIndex: null,
      }));

    const onlyBRows = run.results
      .filter((r) => r.category === 'only-in-B')
      .map((r) => ({
        key: r.displayKey,
        disposition: r.dispositionCode,
        detail: r.reasonText,
        leftRowIndex: null,
        rightRowIndex: r.serializedKey
          ? (rightRowsByKey.get(r.serializedKey)?.[0] ?? null)
          : null,
      }));

    const duplicateRows = [
      ...run.dispositionsA
        .filter((d) => d.disposition === 'DUPLICATE')
        .map((d) => ({
          key: d.displayKey ?? '—',
          disposition: d.reasonCode ?? 'DUPLICATE',
          detail: d.reasonText,
          leftRowIndex: d.rowIndex,
          rightRowIndex: null,
        })),
      ...run.dispositionsB
        .filter((d) => d.disposition === 'DUPLICATE')
        .map((d) => ({
          key: d.displayKey ?? '—',
          disposition: d.reasonCode ?? 'DUPLICATE',
          detail: d.reasonText,
          leftRowIndex: null,
          rightRowIndex: d.rowIndex,
        })),
    ];

    const ambiguousRows = [
      ...run.dispositionsA
        .filter((d) => d.disposition === 'AMBIGUOUS')
        .map((d) => ({
          key: d.displayKey ?? '—',
          disposition: d.reasonCode ?? 'AMBIGUOUS',
          detail: d.reasonText,
          leftRowIndex: d.rowIndex,
          rightRowIndex: null,
        })),
      ...run.dispositionsB
        .filter((d) => d.disposition === 'AMBIGUOUS')
        .map((d) => ({
          key: d.displayKey ?? '—',
          disposition: d.reasonCode ?? 'AMBIGUOUS',
          detail: d.reasonText,
          leftRowIndex: null,
          rightRowIndex: d.rowIndex,
        })),
    ];

    const missingKeyRows = [
      ...run.dispositionsA
        .filter((d) => d.disposition === 'MISSING_KEY' || d.disposition === 'INVALID_KEY')
        .map((d) => ({
          key: '(missing/invalid)',
          disposition: d.disposition,
          detail: d.reasonText,
          leftRowIndex: d.rowIndex,
          rightRowIndex: null,
        })),
      ...run.dispositionsB
        .filter((d) => d.disposition === 'MISSING_KEY' || d.disposition === 'INVALID_KEY')
        .map((d) => ({
          key: '(missing/invalid)',
          disposition: d.disposition,
          detail: d.reasonText,
          leftRowIndex: null,
          rightRowIndex: d.rowIndex,
        })),
    ];

    const matched = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Matches',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: matchedRows,
    });
    const differs = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Different',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: differsRows,
    });
    const onlyA = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Only in File A',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: onlyARows,
    });
    const onlyB = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Only in File B',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: onlyBRows,
    });
    const duplicates = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Duplicates',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: duplicateRows,
    });
    const ambiguous = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Needs review',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: ambiguousRows,
    });
    const missingKey = buildReconciledChildVersion({
      id: ctx.idGen.next('ver'),
      label: 'Missing ID',
      runId: ctx.runId,
      createdAt: now,
      leftVersion,
      rightVersion,
      rows: missingKeyRows,
    });

    const totalMem =
      matched.estimateMemoryBytes() +
      differs.estimateMemoryBytes() +
      onlyA.estimateMemoryBytes() +
      onlyB.estimateMemoryBytes() +
      duplicates.estimateMemoryBytes() +
      ambiguous.estimateMemoryBytes() +
      missingKey.estimateMemoryBytes();
    ctx.assertMemoryBudget(totalMem, 'comparison outputs');

    return {
      versions: {
        matched,
        differs,
        onlyA,
        onlyB,
        duplicates,
        ambiguous,
        missingKey,
      },
      report: run,
      summary: `Compared ${leftVersion.origin.filename} (${run.summary.left.totalInputRows}) vs ${rightVersion.origin.filename} (${run.summary.right.totalInputRows}): ${run.summary.exactMatchCount} matched, ${run.summary.differencePairCount} different`,
      stats: {
        leftRows: run.summary.left.totalInputRows,
        rightRows: run.summary.right.totalInputRows,
        exactMatchCount: run.summary.exactMatchCount,
        differencePairCount: run.summary.differencePairCount,
        onlyInACount: run.summary.onlyInACount,
        onlyInBCount: run.summary.onlyInBCount,
        duplicateGroupCount: run.summary.duplicateGroupCount,
        ambiguousGroupCount: run.summary.ambiguousGroupCount,
        missingOrInvalidCount: run.summary.missingOrInvalidCount,
      },
    };
  },
};
