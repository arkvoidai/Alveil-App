import { z } from 'zod';
import type {
  CleaningTransformation,
  DerivedDatasetResult,
} from '../../engine/cleaning/types';
import {
  buildCleanedCsvBytes,
  buildCleanedXlsxBytes,
} from '../../engine/export/pureExporters';
import {
  buildDifferencesCsvBytes,
  buildReconciliationXlsxBytes,
  defaultReconciliationReportOptions,
} from '../../engine/export/pureReconciliationReport';
import type {
  ReconciliationReportOptions,
  ReconciliationRun,
  ReviewAnnotation,
} from '../../engine/reconciliation/types';
import { createArtifact, type OperationDefinition, type OperationOutputs } from '../engine/Operation';
import { datasetVersionToColumnarDataset } from '../engine/VersionBridge';
import { PlatformError } from '../model/types';

export const ExportXlsxConfigSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('cleaned-dataset'),
    filename: z.string().min(1).default('cleaned-data.xlsx'),
    appliedSteps: z.array(z.any()).default([]),
    rowsRequiringReview: z.array(z.any()).default([]),
    removedRows: z.array(z.any()).default([]),
    rowOriginIndices: z.array(z.number().int()).optional(),
  }),
  z.object({
    kind: z.literal('reconciliation-report'),
    run: z.any(),
    annotations: z.record(z.string(), z.any()).default({}),
    options: z.any().optional(),
  }),
]);

export type ExportXlsxConfig = z.infer<typeof ExportXlsxConfigSchema>;

export const ExportCsvConfigSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('dataset'),
    filename: z.string().min(1).default('dataset.csv'),
    delimiter: z.enum([',', ';', '\t', '|']).default(','),
    encoding: z
      .enum(['utf-8', 'utf-16le', 'utf-16be', 'windows-1252'])
      .default('utf-8'),
    includeUtf8Bom: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('reconciliation-differences'),
    filename: z.string().min(1).default('differences.csv'),
    run: z.any(),
    delimiter: z.enum([',', ';', '\t', '|']).default(','),
    encoding: z
      .enum(['utf-8', 'utf-16le', 'utf-16be', 'windows-1252'])
      .default('utf-8'),
    includeUtf8Bom: z.boolean().default(true),
    includeSourceDetails: z.boolean().default(true),
  }),
]);

export type ExportCsvConfig = z.infer<typeof ExportCsvConfigSchema>;

export const exportXlsxOperation: OperationDefinition<ExportXlsxConfig> = {
  id: 'export.xlsx',
  version: '1.0.0',
  category: 'export',
  title: 'Export Excel workbook (.xlsx)',
  description:
    'Generates a formula-neutralized multi-sheet Excel workbook as a verifiable byte Artifact.',
  configSchema: ExportXlsxConfigSchema as z.ZodType<ExportXlsxConfig>,
  explain(cfg) {
    return cfg.kind === 'reconciliation-report'
      ? 'Export multi-sheet reconciliation workbook (.xlsx).'
      : `Export cleaned dataset to "${cfg.filename}".`;
  },
  execute(inputs, cfg, ctx): OperationOutputs {
    ctx.assertNotAborted();

    if (cfg.kind === 'reconciliation-report') {
      const run = cfg.run as ReconciliationRun;
      if (!run || !run.config || !run.summary) {
        throw new PlatformError({
          code: 'INVALID_CONFIG',
          title: 'Missing comparison run for report export',
          whatHappened: 'Reconciliation report export requires a valid comparison run object.',
          whatIsUntouched: 'No report file was generated.',
          nextStep: 'Run a file comparison first, then export the Excel report.',
        });
      }
      const opts =
        (cfg.options as ReconciliationReportOptions | undefined) ??
        defaultReconciliationReportOptions(run);
      const annotations = (cfg.annotations ?? {}) as Record<string, ReviewAnnotation>;
      const bytes = buildReconciliationXlsxBytes(
        run,
        annotations,
        opts,
        (percent, sheetName) => {
          ctx.emitProgress({
            stage: 'building-xlsx',
            processed: percent,
            total: 100,
            percent,
            detail: sheetName,
          });
        },
        () => Boolean(ctx.signal?.aborted),
      );
      const artifact = createArtifact({
        id: ctx.idGen.next('art'),
        name: opts.filename,
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes,
        createdAt: ctx.idGen.now(),
        metadata: { kind: 'reconciliation-report', runId: run.id },
      });
      return {
        artifacts: [artifact],
        summary: `Generated Excel report "${artifact.name}" (${artifact.byteSize.toLocaleString()} bytes)`,
        stats: { byteSize: artifact.byteSize },
      };
    }

    const version = inputs['dataset'];
    if (!version) {
      throw new PlatformError({
        code: 'MISSING_INPUT_VERSION',
        title: 'Dataset missing for XLSX export',
        whatHappened: 'Operation "export.xlsx" (cleaned-dataset) requires a "dataset" input version.',
        whatIsUntouched: 'No workbook was generated.',
        nextStep: 'Select a dataset before exporting.',
      });
    }

    const columnar = datasetVersionToColumnarDataset(version);
    const derived: DerivedDatasetResult = {
      dataset: columnar,
      rowOriginIndices:
        cfg.rowOriginIndices ??
        Array.from({ length: columnar.rowCount }, (_, i) => i),
      removedRows: cfg.removedRows ?? [],
      rowsRequiringReview: cfg.rowsRequiringReview ?? [],
      changedCellKeys: [],
      lastAppliedCellKeys: [],
      stepStatsByStepId: {},
    };
    const steps = (cfg.appliedSteps ?? []) as CleaningTransformation[];
    const bytes = buildCleanedXlsxBytes(derived, steps);
    const artifact = createArtifact({
      id: ctx.idGen.next('art'),
      name: cfg.filename.endsWith('.xlsx') ? cfg.filename : `${cfg.filename}.xlsx`,
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes,
      createdAt: ctx.idGen.now(),
      metadata: { kind: 'cleaned-dataset', versionId: version.id },
    });

    return {
      artifacts: [artifact],
      summary: `Exported "${artifact.name}" (${version.rowCount.toLocaleString()} rows)`,
      stats: { byteSize: artifact.byteSize, rows: version.rowCount },
    };
  },
};

export const exportCsvOperation: OperationDefinition<ExportCsvConfig> = {
  id: 'export.csv',
  version: '1.0.0',
  category: 'export',
  title: 'Export CSV file',
  description:
    'Generates an encoding-explicit, formula-safe CSV file as a SHA-256 verifiable byte Artifact.',
  configSchema: ExportCsvConfigSchema as z.ZodType<ExportCsvConfig>,
  explain(cfg) {
    return cfg.kind === 'reconciliation-differences'
      ? `Export comparison differences CSV ("${cfg.filename}").`
      : `Export dataset to CSV ("${cfg.filename}").`;
  },
  execute(inputs, cfg, ctx): OperationOutputs {
    ctx.assertNotAborted();

    if (cfg.kind === 'reconciliation-differences') {
      const run = cfg.run as ReconciliationRun;
      if (!run || !run.results) {
        throw new PlatformError({
          code: 'INVALID_CONFIG',
          title: 'Missing comparison run for CSV export',
          whatHappened: 'Differences CSV export requires a completed comparison run.',
          whatIsUntouched: 'No CSV file was created.',
          nextStep: 'Run Compare before exporting differences.',
        });
      }
      const bytes = buildDifferencesCsvBytes(run, {
        delimiter: cfg.delimiter,
        encoding: cfg.encoding,
        includeUtf8Bom: cfg.includeUtf8Bom,
        includeSourceDetails: cfg.includeSourceDetails,
      });
      const artifact = createArtifact({
        id: ctx.idGen.next('art'),
        name: cfg.filename.endsWith('.csv') ? cfg.filename : `${cfg.filename}.csv`,
        mimeType:
          cfg.encoding === 'utf-8' && cfg.includeUtf8Bom
            ? 'text/csv;charset=utf-8'
            : 'text/csv',
        bytes,
        createdAt: ctx.idGen.now(),
        metadata: { kind: 'reconciliation-differences', runId: run.id },
      });
      return {
        artifacts: [artifact],
        summary: `Exported "${artifact.name}" (${artifact.byteSize.toLocaleString()} bytes)`,
        stats: { byteSize: artifact.byteSize },
      };
    }

    const version = inputs['dataset'];
    if (!version) {
      throw new PlatformError({
        code: 'MISSING_INPUT_VERSION',
        title: 'Dataset missing for CSV export',
        whatHappened: 'Operation "export.csv" requires a "dataset" input version.',
        whatIsUntouched: 'No CSV file was created.',
        nextStep: 'Select a dataset before exporting.',
      });
    }

    const columnar = datasetVersionToColumnarDataset(version);
    const bytes = buildCleanedCsvBytes(columnar, {
      delimiter: cfg.delimiter,
      encoding: cfg.encoding,
      includeUtf8Bom: cfg.includeUtf8Bom,
    });
    const artifact = createArtifact({
      id: ctx.idGen.next('art'),
      name: cfg.filename.endsWith('.csv') ? cfg.filename : `${cfg.filename}.csv`,
      mimeType:
        cfg.encoding === 'utf-8' && cfg.includeUtf8Bom
          ? 'text/csv;charset=utf-8'
          : 'text/csv',
      bytes,
      createdAt: ctx.idGen.now(),
      metadata: { kind: 'dataset', versionId: version.id },
    });

    return {
      artifacts: [artifact],
      summary: `Exported "${artifact.name}" (${version.rowCount.toLocaleString()} rows)`,
      stats: { byteSize: artifact.byteSize, rows: version.rowCount },
    };
  },
};
