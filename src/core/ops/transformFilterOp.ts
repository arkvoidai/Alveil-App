import { z } from 'zod';
import { compileSafeRegex } from '../../engine/cleaning/safeRegex';
import { parseExactDecimal } from '../model/decimal';
import type { OperationDefinition } from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createSingleParentMappedLineage } from '../model/Lineage';
import { PlatformError, type CoreCell } from '../model/types';
import {
  buildDerivedDatasetVersion,
  isCellBlank,
  PREVIEW_ROW_LIMIT,
  requireColumnOnDataset,
  requireDatasetInput,
} from './shared';

export type FilterOperator =
  | 'equals'
  | 'not-equals'
  | 'contains'
  | 'not-contains'
  | 'starts-with'
  | 'ends-with'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'is-blank'
  | 'not-blank'
  | 'regex';

export interface FilterConditionNode {
  readonly kind: 'condition';
  readonly columnId: string;
  readonly operator: FilterOperator;
  readonly value?: string;
  readonly caseSensitive?: boolean;
}

export interface FilterGroupNode {
  readonly kind: 'group';
  readonly combinator: 'AND' | 'OR';
  readonly negate?: boolean;
  readonly children: readonly FilterNode[];
}

export type FilterNode = FilterConditionNode | FilterGroupNode;

export const FilterConditionSchema: z.ZodType<FilterConditionNode> = z.object({
  kind: z.literal('condition'),
  columnId: z.string().min(1),
  operator: z.enum([
    'equals',
    'not-equals',
    'contains',
    'not-contains',
    'starts-with',
    'ends-with',
    'gt',
    'gte',
    'lt',
    'lte',
    'is-blank',
    'not-blank',
    'regex',
  ]),
  value: z.string().optional(),
  caseSensitive: z.boolean().optional(),
});

export const FilterGroupSchema: z.ZodType<FilterGroupNode> = z.lazy(() =>
  z.object({
    kind: z.literal('group'),
    combinator: z.enum(['AND', 'OR']),
    negate: z.boolean().optional(),
    children: z.array(z.union([FilterConditionSchema, FilterGroupSchema])),
  }),
);

export const TransformFilterConfigSchema = z.object({
  root: FilterGroupSchema,
  outputLabel: z.string().trim().optional(),
});

export type TransformFilterConfig = z.infer<typeof TransformFilterConfigSchema>;

export interface TransformFilterReport {
  readonly inputRows: number;
  readonly keptRows: number;
  readonly filteredOutRows: number;
}

type CompiledRule = (rowIndex: number) => boolean;

function compileCondition(
  dataset: DatasetVersion,
  node: FilterConditionNode,
): CompiledRule {
  const col = requireColumnOnDataset(dataset, node.columnId, 'Filter rows');
  const colId = col.id;
  const targetStr = node.value ?? '';
  const targetNorm = node.caseSensitive ? targetStr : targetStr.toLowerCase();
  const targetDec = parseExactDecimal(targetStr, { allowCurrency: true });

  let compiledRegex: RegExp | null = null;
  if (node.operator === 'regex') {
    const res = compileSafeRegex(targetStr, node.caseSensitive ? '' : 'i');
    if (!res.ok) {
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'Invalid filter regular expression',
        whatHappened: res.reason,
        whatIsUntouched: 'Dataset and ledger were not changed.',
        nextStep: 'Fix or simplify the filter pattern and run again.',
      });
    }
    compiledRegex = res.regex;
  }

  return (rowIndex: number): boolean => {
    const cell = dataset.getCell(colId, rowIndex);

    switch (node.operator) {
      case 'is-blank':
        return isCellBlank(cell);
      case 'not-blank':
        return !isCellBlank(cell);
      case 'equals':
      case 'not-equals': {
        let eq = false;
        if (isCellBlank(cell) && targetStr.trim().length === 0) {
          eq = true;
        } else if (!isCellBlank(cell)) {
          const decCell = parseExactDecimal(
            typeof cell === 'boolean' ? String(cell) : cell!,
            { allowCurrency: true },
          );
          if (decCell.ok && targetDec.ok) {
            eq = decCell.value.eq(targetDec.value);
          } else {
            const raw = String(cell);
            eq = (node.caseSensitive ? raw : raw.toLowerCase()) === targetNorm;
          }
        }
        return node.operator === 'equals' ? eq : !eq;
      }
      case 'contains':
      case 'not-contains':
      case 'starts-with':
      case 'ends-with': {
        const raw = cell === null ? '' : String(cell);
        const hay = node.caseSensitive ? raw : raw.toLowerCase();
        if (node.operator === 'contains') return hay.includes(targetNorm);
        if (node.operator === 'not-contains') return !hay.includes(targetNorm);
        if (node.operator === 'starts-with') return hay.startsWith(targetNorm);
        return hay.endsWith(targetNorm);
      }
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte': {
        if (isCellBlank(cell)) return false;
        const decCell = parseExactDecimal(
          typeof cell === 'boolean' ? String(cell) : cell!,
          { allowCurrency: true },
        );
        let cmp: number;
        if (decCell.ok && targetDec.ok) {
          cmp = decCell.value.cmp(targetDec.value);
        } else {
          cmp = String(cell).localeCompare(targetStr);
        }
        if (node.operator === 'gt') return cmp > 0;
        if (node.operator === 'gte') return cmp >= 0;
        if (node.operator === 'lt') return cmp < 0;
        return cmp <= 0;
      }
      case 'regex': {
        if (isCellBlank(cell) || !compiledRegex) return false;
        compiledRegex.lastIndex = 0;
        return compiledRegex.test(String(cell));
      }
    }
  };
}

function compileGroup(dataset: DatasetVersion, node: FilterNode): CompiledRule {
  if (node.kind === 'condition') {
    return compileCondition(dataset, node);
  }
  const childFns = node.children.map((ch) => compileGroup(dataset, ch));
  const evalInner = (rowIndex: number): boolean => {
    if (childFns.length === 0) return true;
    if (node.combinator === 'AND') {
      for (const fn of childFns) {
        if (!fn(rowIndex)) return false;
      }
      return true;
    }
    for (const fn of childFns) {
      if (fn(rowIndex)) return true;
    }
    return false;
  };
  return node.negate ? (r: number) => !evalInner(r) : evalInner;
}

function countRules(node: FilterNode): number {
  if (node.kind === 'condition') return 1;
  return node.children.reduce((acc, c) => acc + countRules(c), 0);
}

function describeGroup(node: FilterNode): string {
  if (node.kind === 'condition') {
    const valPart =
      node.operator === 'is-blank' || node.operator === 'not-blank'
        ? ''
        : ` "${node.value ?? ''}"`;
    return `${node.columnId} ${node.operator}${valPart}`;
  }
  if (node.children.length === 0) return 'all rows';
  const parts = node.children.map(describeGroup);
  const joined = parts.join(` ${node.combinator} `);
  return node.negate ? `NOT (${joined})` : `(${joined})`;
}

function executeFilterCore(
  dataset: DatasetVersion,
  cfg: TransformFilterConfig,
  ctx: Parameters<OperationDefinition<TransformFilterConfig>['execute']>[2],
  rowLimit?: number,
) {
  const predicate = compileGroup(dataset, cfg.root);
  const keptIndices: number[] = [];

  for (let r = 0; r < dataset.rowCount; r += 1) {
    if (r % 10000 === 0 && r > 0) {
      ctx.assertNotAborted();
      ctx.emitProgress({
        stage: 'filtering',
        processed: r,
        total: dataset.rowCount,
        percent: Math.round((r / Math.max(1, dataset.rowCount)) * 100),
      });
    }
    if (predicate(r)) {
      keptIndices.push(r);
      if (rowLimit !== undefined && keptIndices.length >= rowLimit) {
        // When previewing, continue scanning or break? Scan full count? Breaking at limit keeps preview instant.
        break;
      }
    }
  }

  const outCount = keptIndices.length;
  const cols = dataset.schema.map((col) => {
    const raw: CoreCell[] = new Array<CoreCell>(outCount);
    for (let i = 0; i < outCount; i += 1) {
      raw[i] = dataset.getCell(col.id, keptIndices[i]!);
    }
    return {
      id: col.id,
      originalName: col.originalName,
      displayName: col.displayName,
      inferredType: col.inferredType,
      confirmedType: col.confirmedType,
      raw,
    };
  });

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: [dataset.id],
    rootVersionId: dataset.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `${dataset.label} (filtered)`,
    origin: dataset.origin,
    createdAt: ctx.idGen.now(),
    columns: cols,
    rowCount: outCount,
    lineage: createSingleParentMappedLineage(dataset.id, keptIndices),
  });

  const report: TransformFilterReport = {
    inputRows: dataset.rowCount,
    keptRows: outCount,
    filteredOutRows: Math.max(0, dataset.rowCount - outCount),
  };

  return { version, report };
}

export const transformFilterOperation: OperationDefinition<TransformFilterConfig> = {
  id: 'transform.filter',
  version: '1.0.0',
  category: 'transform',
  title: 'Filter rows',
  description:
    'Keeps rows matching nested AND/OR rules across columns while preserving exact source lineage.',
  configSchema: TransformFilterConfigSchema as z.ZodType<TransformFilterConfig>,
  explain(cfg) {
    const n = countRules(cfg.root);
    if (n === 0) return 'Keep all rows (no filter rules active).';
    if (n <= 3) return `Keep rows where ${describeGroup(cfg.root)}.`;
    return `Filter rows using ${n} nested ${cfg.root.combinator} rule(s).`;
  },
  plan(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Filter rows');
    const predicate = compileGroup(dataset, cfg.root);
    let kept = 0;
    for (let r = 0; r < dataset.rowCount; r += 1) {
      if (r % 15000 === 0 && r > 0) ctx.assertNotAborted();
      if (predicate(r)) kept += 1;
    }
    const estBytes = Math.max(
      4096,
      Math.round(
        (dataset.estimateMemoryBytes() * kept) / Math.max(1, dataset.rowCount),
      ),
    );
    return {
      estimatedOutputRows: kept,
      estimatedMemoryBytes: estBytes,
      warnings:
        kept === 0
          ? [
              {
                code: 'EMPTY_FILTER_RESULT',
                severity: 'warning',
                message: 'No rows match the current filter rules.',
              },
            ]
          : [],
    };
  },
  preview(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Filter rows');
    const { version } = executeFilterCore(dataset, cfg, ctx, PREVIEW_ROW_LIMIT);
    const predicate = compileGroup(dataset, cfg.root);
    let totalMatched = 0;
    for (let r = 0; r < dataset.rowCount; r += 1) {
      if (predicate(r)) totalMatched += 1;
    }
    return {
      previewDataset: version,
      totalOutputRows: totalMatched,
      warnings:
        totalMatched === 0
          ? [
              {
                code: 'EMPTY_FILTER_RESULT',
                severity: 'warning',
                message: 'Zero rows match the configured rules.',
              },
            ]
          : [],
      summary: `${totalMatched.toLocaleString()} of ${dataset.rowCount.toLocaleString()} rows match (showing first ${version.rowCount})`,
    };
  },
  execute(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Filter rows');
    const { version, report } = executeFilterCore(dataset, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'filtered dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Filtered ${report.inputRows.toLocaleString()} rows down to ${report.keptRows.toLocaleString()}`,
      stats: {
        inputRows: report.inputRows,
        outputRows: report.keptRows,
        filteredOutRows: report.filteredOutRows,
      },
    };
  },
};
