import { z } from 'zod';
import { runCleaningPipeline } from '../../engine/cleaning/pipeline';
import type {
  CleaningOperationType,
  CleaningRowIssue,
  CleaningStepStats,
  CleaningTransformation,
  RemovedRowRecord,
} from '../../engine/cleaning/types';
import type { ColumnId } from '../../engine/types';
import type { OperationDefinition } from '../engine/Operation';
import {
  columnarDatasetToDatasetVersion,
  datasetVersionToColumnarDataset,
} from '../engine/VersionBridge';
import {
  createIdentityLineage,
  createSingleParentMappedLineage,
} from '../model/Lineage';
import { PlatformError } from '../model/types';

export interface PrepareStepExecutionReport {
  readonly stats: CleaningStepStats;
  readonly summary: string;
  readonly rowsRequiringReview: readonly CleaningRowIssue[];
  readonly removedRows: readonly RemovedRowRecord[];
  readonly lastAppliedCellKeys: readonly string[];
}

export const CLEANING_OP_TO_ID: Record<CleaningOperationType, string> = {
  trim: 'prepare.trim',
  'collapse-whitespace': 'prepare.collapse-whitespace',
  'change-case': 'prepare.change-case',
  'unicode-normalize': 'prepare.unicode-normalize',
  'remove-characters': 'prepare.remove-characters',
  'find-replace': 'prepare.find-replace',
  'normalize-placeholders': 'prepare.normalize-placeholders',
  'remove-blank-rows': 'prepare.remove-blank-rows',
  'remove-empty-columns': 'prepare.remove-empty-columns',
  deduplicate: 'prepare.deduplicate',
  'standardize-number': 'prepare.standardize-number',
  'standardize-date': 'prepare.standardize-date',
  'rename-column': 'prepare.rename-column',
  'reorder-columns': 'prepare.reorder-columns',
  'remove-column': 'prepare.remove-column',
  'derived-column': 'prepare.derived-column',
  'confirm-type': 'prepare.confirm-type',
};

export function cleaningTypeToOperationId(type: CleaningOperationType): string {
  return CLEANING_OP_TO_ID[type];
}

const BaseTargetCols = z.object({
  targetColumnIds: z.array(z.string()).default([]),
});

const DerivedRuleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('concatenate'),
    sourceColumnIds: z.array(z.string()).min(1),
    separator: z.string(),
  }),
  z.object({
    kind: z.literal('extract-left'),
    sourceColumnId: z.string().min(1),
    count: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('extract-right'),
    sourceColumnId: z.string().min(1),
    count: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('split-delimiter'),
    sourceColumnId: z.string().min(1),
    delimiter: z.string().min(1),
    partIndex: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('constant'),
    value: z.string(),
  }),
  z.object({
    kind: z.literal('coalesce'),
    sourceColumnIds: z.array(z.string()).min(1),
    fallback: z.string(),
  }),
]);

interface PrepareSpec<T extends { targetColumnIds: string[] }> {
  operationType: CleaningOperationType;
  title: string;
  description: string;
  configSchema: z.ZodType<T>;
  rowReducing?: boolean;
}

const PREPARE_SPECS: Array<PrepareSpec<any>> = [
  {
    operationType: 'trim',
    title: 'Trim spaces',
    description: 'Remove leading or trailing spaces without altering internal characters.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      mode: z.enum(['both', 'leading', 'trailing']).default('both'),
    }),
  },
  {
    operationType: 'collapse-whitespace',
    title: 'Collapse spaces',
    description: 'Turn repeated spaces or tabs into a single space.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      collapseNewlines: z.boolean().default(false),
    }),
  },
  {
    operationType: 'change-case',
    title: 'Change case',
    description: 'Convert text to lowercase, UPPERCASE, Title Case, or Sentence case.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      mode: z.enum(['lower', 'upper', 'title', 'sentence']),
    }),
  },
  {
    operationType: 'unicode-normalize',
    title: 'Normalize Unicode',
    description: 'Apply explicit NFC or NFKC Unicode normalization.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      form: z.enum(['NFC', 'NFKC']).default('NFC'),
    }),
  },
  {
    operationType: 'remove-characters',
    title: 'Remove characters',
    description: 'Strip selected presets, explicit character sets, or validated regex matches.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      mode: z.enum(['preset', 'custom-chars', 'regex']),
      preset: z.enum(['digits', 'punctuation', 'non-ascii', 'control']).optional(),
      customChars: z.string().optional(),
      regexPattern: z.string().max(120).optional(),
      regexFlags: z.string().max(8).optional(),
    }),
  },
  {
    operationType: 'find-replace',
    title: 'Find & replace',
    description: 'Replace exact substrings or validated patterns in target columns.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      find: z.string().min(1),
      replace: z.string().default(''),
      useRegex: z.boolean().default(false),
      caseSensitive: z.boolean().default(false),
      replaceAll: z.boolean().default(true),
    }),
  },
  {
    operationType: 'normalize-placeholders',
    title: 'Normalize placeholders',
    description: 'Convert sentinel tokens like N/A, NULL, or - into empty cells.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      tokens: z.array(z.string()).min(1),
      caseSensitive: z.boolean().default(false),
      action: z.enum(['to-empty', 'keep']).default('to-empty'),
    }),
  },
  {
    operationType: 'remove-blank-rows',
    title: 'Remove blank rows',
    description: 'Move completely blank rows to the review tray cleanly.',
    configSchema: BaseTargetCols,
    rowReducing: true,
  },
  {
    operationType: 'remove-empty-columns',
    title: 'Remove empty columns',
    description: 'Drop columns whose values are 100% blank.',
    configSchema: BaseTargetCols,
  },
  {
    operationType: 'deduplicate',
    title: 'Remove duplicates',
    description: 'Detect duplicate groups and keep first, last, or manually chosen rows.',
    configSchema: BaseTargetCols.extend({
      scope: z.enum(['all-columns', 'selected-columns']).default('all-columns'),
      resolution: z.enum(['keep-first', 'keep-last', 'manual']).default('keep-first'),
      manualKeepByGroup: z.record(z.string(), z.array(z.number().int())).optional(),
    }),
    rowReducing: true,
  },
  {
    operationType: 'standardize-number',
    title: 'Standardize numbers',
    description: 'Parse localized currency or numeric formatting into clean numbers.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      thousandsSeparator: z.enum([',', '.', ' ', 'none']).default(','),
      decimalSeparator: z.enum(['.', ',']).default('.'),
      stripCurrency: z.boolean().default(true),
      outputMode: z.enum(['number', 'fixed-2']).default('number'),
    }),
  },
  {
    operationType: 'standardize-date',
    title: 'Standardize dates',
    description: 'Convert unambiguous dates into canonical formats while flagging ambiguous values.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      sourceFormat: z
        .enum([
          'auto-strict',
          'YYYY-MM-DD',
          'MM/DD/YYYY',
          'DD/MM/YYYY',
          'DD-MM-YYYY',
          'MM-DD-YYYY',
          'MMM DD, YYYY',
          'EXCEL_SERIAL',
        ])
        .default('auto-strict'),
      targetFormat: z
        .enum([
          'YYYY-MM-DD',
          'MM/DD/YYYY',
          'DD/MM/YYYY',
          'DD-MM-YYYY',
          'MM-DD-YYYY',
          'MMM DD, YYYY',
        ])
        .default('YYYY-MM-DD'),
    }),
  },
  {
    operationType: 'rename-column',
    title: 'Rename column',
    description: 'Rename an existing column without altering original source provenance.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      newName: z.string().trim().min(1),
    }),
  },
  {
    operationType: 'reorder-columns',
    title: 'Reorder columns',
    description: 'Change display column ordering cleanly.',
    configSchema: BaseTargetCols.extend({
      orderedColumnIds: z.array(z.string()).min(1),
    }),
  },
  {
    operationType: 'remove-column',
    title: 'Remove column',
    description: 'Drop selected columns while preserving at least one remaining column.',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
    }),
  },
  {
    operationType: 'derived-column',
    title: 'Create derived column',
    description: 'Add a declarative computed column without dynamic code execution.',
    configSchema: BaseTargetCols.extend({
      newColumnName: z.string().trim().min(1),
      rule: DerivedRuleSchema,
    }),
  },
  {
    operationType: 'confirm-type',
    title: 'Confirm column type',
    description: 'Lock a column type explicitly (such as identifier to protect leading zeros).',
    configSchema: BaseTargetCols.extend({
      targetColumnIds: z.array(z.string()).min(1),
      targetType: z.enum(['string', 'number', 'date', 'identifier']),
    }),
  },
];

function makePrepareOperation(spec: PrepareSpec<any>): OperationDefinition<any> {
  return {
    id: CLEANING_OP_TO_ID[spec.operationType],
    version: '1.0.0',
    category: 'prepare',
    title: spec.title,
    description: spec.description,
    configSchema: spec.configSchema,
    explain(config, summary) {
      const cols = Array.isArray((config as { targetColumnIds?: string[] })?.targetColumnIds)
        ? (config as { targetColumnIds: string[] }).targetColumnIds
        : [];
      if (summary) return summary;
      return cols.length > 0
        ? `${spec.title} on ${cols.join(', ')}.`
        : `${spec.title}.`;
    },
    execute(inputs, config, ctx) {
      ctx.assertNotAborted();
      const parent = inputs['dataset'];
      if (!parent) {
        throw new PlatformError({
          code: 'MISSING_INPUT_VERSION',
          title: 'Dataset missing for prepare operation',
          whatHappened: `Operation "${spec.title}" requires a "dataset" input version.`,
          whatIsUntouched: 'No version was written to the ledger.',
          nextStep: 'Select an active dataset and run the step again.',
        });
      }

      const { targetColumnIds, ...restConfig } = config as {
        targetColumnIds: string[];
        [key: string]: unknown;
      };

      const stepId = `step_${ctx.runId}`;
      const step: CleaningTransformation = {
        id: stepId,
        operationType: spec.operationType,
        targetColumnIds: targetColumnIds as ColumnId[],
        config: restConfig,
        createdAt: ctx.idGen.now(),
        status: 'applied',
        stats: {
          affectedCount: 0,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: spec.title,
      };

      const columnar = datasetVersionToColumnarDataset(parent);
      const derived = runCleaningPipeline(columnar, [step], 0);
      ctx.assertNotAborted();

      const stats = derived.stepStatsByStepId[stepId] ?? step.stats;
      const versionId = ctx.idGen.next('ver');
      const lineage = spec.rowReducing
        ? createSingleParentMappedLineage(parent.id, derived.rowOriginIndices)
        : createIdentityLineage(parent.id);

      const nextVersion = columnarDatasetToDatasetVersion({
        dataset: derived.dataset,
        versionId,
        label: parent.label,
        parentIds: [parent.id],
        rootVersionId: parent.rootVersionId,
        operationRunId: ctx.runId,
        lineage,
        originOverride: parent.origin,
        createdAt: ctx.idGen.now(),
      });

      ctx.assertMemoryBudget(nextVersion.estimateMemoryBytes(), spec.title);

      const summary = `${spec.title} (${stats.affectedCount.toLocaleString()} affected, ${stats.removedRowCount.toLocaleString()} rows removed)`;
      const report: PrepareStepExecutionReport = {
        stats,
        summary,
        rowsRequiringReview: derived.rowsRequiringReview,
        removedRows: derived.removedRows,
        lastAppliedCellKeys: derived.lastAppliedCellKeys,
      };

      return {
        versions: { dataset: nextVersion },
        report,
        summary,
        stats: {
          affectedCount: stats.affectedCount,
          unchangedCount: stats.unchangedCount,
          unparseableCount: stats.unparseableCount,
          ambiguousCount: stats.ambiguousCount,
          removedRowCount: stats.removedRowCount,
          removedColumnCount: stats.removedColumnCount,
          outputRows: nextVersion.rowCount,
        },
      };
    },
  };
}

export const prepareOperations: readonly OperationDefinition<any>[] =
  PREPARE_SPECS.map(makePrepareOperation);
