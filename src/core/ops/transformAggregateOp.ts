import Decimal from 'decimal.js';
import { z } from 'zod';
import { serializeCompositeKey } from '../../engine/reconciliation/normalize';
import { parseExactDecimal } from '../model/decimal';
import type { OperationDefinition } from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createCompositeLineage } from '../model/Lineage';
import { PlatformError, type CoreCell } from '../model/types';
import {
  buildDerivedDatasetVersion,
  isCellBlank,
  makeUniqueColumnName,
  PREVIEW_ROW_LIMIT,
  requireColumnOnDataset,
  requireDatasetInput,
  sliceDatasetVersionForPreview,
} from './shared';

export type AggregationOpKind =
  | 'count'
  | 'sum'
  | 'min'
  | 'max'
  | 'avg'
  | 'distinct_count';

export const AggregateMetricSchema = z.object({
  columnId: z.string().optional(),
  op: z.enum(['count', 'sum', 'min', 'max', 'avg', 'distinct_count']),
  outputName: z.string().trim().min(1),
});

export const TransformAggregateConfigSchema = z.object({
  groupByColumnIds: z.array(z.string()).default([]),
  aggregations: z.array(AggregateMetricSchema).min(1, 'Add at least one summary metric.'),
  outputLabel: z.string().trim().optional(),
});

export type TransformAggregateConfig = z.infer<typeof TransformAggregateConfigSchema>;

export interface AggregateReport {
  readonly inputRows: number;
  readonly groupCount: number;
  readonly unparseableNumericSkipped: number;
  readonly exactSummaries: Readonly<Record<string, readonly string[]>>;
}

function formatExactDecimalCell(dec: Decimal): { cell: CoreCell; canonical: string } {
  const canonical = dec.toFixed();
  const num = Number(canonical);
  if (
    Number.isFinite(num) &&
    canonical.replace(/^-/, '').replace('.', '').length <= 15 &&
    new Decimal(num).eq(dec)
  ) {
    return { cell: num, canonical };
  }
  return { cell: canonical, canonical };
}

function executeAggregateCore(
  dataset: DatasetVersion,
  cfg: TransformAggregateConfig,
  ctx: Parameters<OperationDefinition<TransformAggregateConfig>['execute']>[2],
) {
  const groupCols = cfg.groupByColumnIds.map((id) =>
    requireColumnOnDataset(dataset, id, 'Group & summarize'),
  );

  const metrics = cfg.aggregations.map((agg) => {
    if (agg.op !== 'count' && !agg.columnId) {
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'Missing target column for aggregation',
        whatHappened: `Summary metric "${agg.outputName}" (${agg.op}) requires selecting a source column.`,
        whatIsUntouched: 'No grouped table was written.',
        nextStep: 'Choose a column for each sum, average, min, max, or distinct count metric.',
      });
    }
    const sourceCol = agg.columnId
      ? requireColumnOnDataset(dataset, agg.columnId, 'Group & summarize')
      : null;
    return { ...agg, sourceCol };
  });

  interface GroupBucket {
    keyValues: CoreCell[];
    rowIndices: number[];
  }

  const groupOrder: string[] = [];
  const groups = new Map<string, GroupBucket>();

  if (dataset.rowCount === 0 && groupCols.length === 0) {
    groupOrder.push('__ALL__');
    groups.set('__ALL__', { keyValues: [], rowIndices: [] });
  } else {
    for (let r = 0; r < dataset.rowCount; r += 1) {
      if (r % 10000 === 0 && r > 0) {
        ctx.assertNotAborted();
        ctx.emitProgress({
          stage: 'grouping',
          processed: r,
          total: dataset.rowCount,
          percent: Math.round((r / Math.max(1, dataset.rowCount)) * 50),
        });
      }

      if (groupCols.length === 0) {
        let bucket = groups.get('__ALL__');
        if (!bucket) {
          bucket = { keyValues: [], rowIndices: [] };
          groups.set('__ALL__', bucket);
          groupOrder.push('__ALL__');
        }
        bucket.rowIndices.push(r);
      } else {
        const keyCells: CoreCell[] = new Array(groupCols.length);
        const keyParts: string[] = new Array(groupCols.length);
        for (let g = 0; g < groupCols.length; g += 1) {
          const val = dataset.getCell(groupCols[g]!.id, r);
          keyCells[g] = val;
          keyParts[g] = isCellBlank(val) ? '__NULL__' : String(val);
        }
        const compositeKey = serializeCompositeKey(keyParts);
        let bucket = groups.get(compositeKey);
        if (!bucket) {
          bucket = { keyValues: keyCells, rowIndices: [] };
          groups.set(compositeKey, bucket);
          groupOrder.push(compositeKey);
        }
        bucket.rowIndices.push(r);
      }
    }
  }

  const outCount = groupOrder.length;
  const usedNamesLower = new Set<string>();
  const groupOutNames = groupCols.map((c) =>
    makeUniqueColumnName(c.displayName, usedNamesLower),
  );
  const metricOutNames = metrics.map((m) =>
    makeUniqueColumnName(m.outputName, usedNamesLower),
  );

  const groupBuffers: CoreCell[][] = groupCols.map(() => new Array<CoreCell>(outCount));
  const metricBuffers: CoreCell[][] = metrics.map(() => new Array<CoreCell>(outCount));
  const contributorsByRow: Array<Array<readonly [number, number]>> = new Array(outCount);
  const exactSummaries: Record<string, string[]> = {};
  for (const name of metricOutNames) {
    exactSummaries[name] = [];
  }

  let unparseableNumericSkipped = 0;

  for (let i = 0; i < outCount; i += 1) {
    if (i % 5000 === 0 && i > 0) {
      ctx.assertNotAborted();
    }
    const bucket = groups.get(groupOrder[i]!)!;
    for (let g = 0; g < groupCols.length; g += 1) {
      groupBuffers[g]![i] = bucket.keyValues[g] ?? null;
    }

    // Store lineage references (cap extreme single-group fanout cleanly at 1000 refs to stay memory-bounded)
    const maxTraceRefs = Math.min(bucket.rowIndices.length, 1000);
    const refs: Array<readonly [number, number]> = new Array(maxTraceRefs);
    for (let k = 0; k < maxTraceRefs; k += 1) {
      refs[k] = [0, bucket.rowIndices[k]!];
    }
    contributorsByRow[i] = refs;

    for (let mIdx = 0; mIdx < metrics.length; mIdx += 1) {
      const m = metrics[mIdx]!;
      const colId = m.sourceCol?.id;
      const outName = metricOutNames[mIdx]!;

      if (m.op === 'count') {
        if (!colId) {
          const val = bucket.rowIndices.length;
          metricBuffers[mIdx]![i] = val;
          exactSummaries[outName]!.push(String(val));
        } else {
          let nonBlank = 0;
          for (const rIdx of bucket.rowIndices) {
            if (!isCellBlank(dataset.getCell(colId, rIdx))) nonBlank += 1;
          }
          metricBuffers[mIdx]![i] = nonBlank;
          exactSummaries[outName]!.push(String(nonBlank));
        }
        continue;
      }

      if (m.op === 'distinct_count') {
        const distinct = new Set<string>();
        for (const rIdx of bucket.rowIndices) {
          const cell = dataset.getCell(colId!, rIdx);
          if (!isCellBlank(cell)) distinct.add(String(cell));
        }
        metricBuffers[mIdx]![i] = distinct.size;
        exactSummaries[outName]!.push(String(distinct.size));
        continue;
      }

      if (m.op === 'sum' || m.op === 'avg') {
        let sum = new Decimal(0);
        let numericCount = 0;
        for (const rIdx of bucket.rowIndices) {
          const cell = dataset.getCell(colId!, rIdx);
          if (isCellBlank(cell) || typeof cell === 'boolean') continue;
          const parsed = parseExactDecimal(cell!, { allowCurrency: true });
          if (!parsed.ok) {
            unparseableNumericSkipped += 1;
            continue;
          }
          sum = sum.plus(parsed.value);
          numericCount += 1;
        }
        if (m.op === 'sum') {
          const formatted = formatExactDecimalCell(sum);
          metricBuffers[mIdx]![i] = numericCount === 0 ? 0 : formatted.cell;
          exactSummaries[outName]!.push(numericCount === 0 ? '0' : formatted.canonical);
        } else {
          if (numericCount === 0) {
            metricBuffers[mIdx]![i] = null;
            exactSummaries[outName]!.push('null');
          } else {
            const avg = sum.div(numericCount);
            const formatted = formatExactDecimalCell(avg);
            metricBuffers[mIdx]![i] = formatted.cell;
            exactSummaries[outName]!.push(formatted.canonical);
          }
        }
        continue;
      }

      // min / max
      let bestDec: Decimal | null = null;
      let bestRaw: CoreCell = null;
      let allNumeric = true;
      for (const rIdx of bucket.rowIndices) {
        const cell = dataset.getCell(colId!, rIdx);
        if (isCellBlank(cell)) continue;
        const parsed =
          typeof cell === 'boolean'
            ? ({ ok: false } as const)
            : parseExactDecimal(cell!, { allowCurrency: true });
        if (allNumeric && parsed.ok) {
          if (bestDec === null) {
            bestDec = parsed.value;
            bestRaw = cell;
          } else {
            const cmp = parsed.value.cmp(bestDec);
            if ((m.op === 'min' && cmp < 0) || (m.op === 'max' && cmp > 0)) {
              bestDec = parsed.value;
              bestRaw = cell;
            }
          }
        } else {
          allNumeric = false;
          if (bestRaw === null) {
            bestRaw = cell;
          } else {
            const sA = String(cell);
            const sB = String(bestRaw);
            if ((m.op === 'min' && sA < sB) || (m.op === 'max' && sA > sB)) {
              bestRaw = cell;
            }
          }
        }
      }

      if (allNumeric && bestDec !== null) {
        const formatted = formatExactDecimalCell(bestDec);
        metricBuffers[mIdx]![i] = formatted.cell;
        exactSummaries[outName]!.push(formatted.canonical);
      } else {
        metricBuffers[mIdx]![i] = bestRaw;
        exactSummaries[outName]!.push(bestRaw === null ? 'null' : String(bestRaw));
      }
    }
  }

  const finalCols = [
    ...groupCols.map((c, idx) => ({
      id: `col_grp_${idx}`,
      originalName: groupOutNames[idx]!,
      displayName: groupOutNames[idx]!,
      inferredType: c.inferredType,
      confirmedType: c.confirmedType,
      raw: groupBuffers[idx]!,
    })),
    ...metrics.map((m, idx) => ({
      id: `col_agg_${idx}`,
      originalName: metricOutNames[idx]!,
      displayName: metricOutNames[idx]!,
      inferredType:
        m.op === 'count' || m.op === 'distinct_count'
          ? ('integer' as const)
          : ('number' as const),
      raw: metricBuffers[idx]!,
    })),
  ];

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: [dataset.id],
    rootVersionId: dataset.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `${dataset.label} (summary)`,
    origin: dataset.origin,
    createdAt: ctx.idGen.now(),
    columns: finalCols,
    rowCount: outCount,
    lineage: createCompositeLineage([dataset.id], contributorsByRow),
  });

  const report: AggregateReport = {
    inputRows: dataset.rowCount,
    groupCount: outCount,
    unparseableNumericSkipped,
    exactSummaries,
  };

  return { version, report };
}

export const transformAggregateOperation: OperationDefinition<TransformAggregateConfig> = {
  id: 'transform.aggregate',
  version: '1.0.0',
  category: 'transform',
  title: 'Group & summarize',
  description:
    'Groups rows by selected columns and computes exact decimal sums, averages, min, max, counts, and distinct counts.',
  configSchema: TransformAggregateConfigSchema as z.ZodType<TransformAggregateConfig>,
  explain(cfg) {
    const grp =
      cfg.groupByColumnIds.length > 0
        ? `Group by ${cfg.groupByColumnIds.join(', ')}`
        : 'Summarize entire table';
    const aggs = cfg.aggregations.map((a) => `${a.op} as "${a.outputName}"`).join(', ');
    return `${grp} and compute ${aggs}.`;
  },
  plan(inputs, cfg) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Group & summarize');
    for (const id of cfg.groupByColumnIds) {
      requireColumnOnDataset(dataset, id, 'Group & summarize');
    }
    const estGroups =
      cfg.groupByColumnIds.length === 0 ? 1 : Math.min(dataset.rowCount, Math.max(1, dataset.rowCount));
    return {
      estimatedOutputRows: estGroups,
      estimatedMemoryBytes: Math.max(4096, Math.round(dataset.estimateMemoryBytes() * 0.5)),
      warnings: [],
    };
  },
  preview(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Group & summarize');
    const { version, report } = executeAggregateCore(dataset, cfg, ctx);
    return {
      previewDataset: sliceDatasetVersionForPreview(version, PREVIEW_ROW_LIMIT),
      totalOutputRows: version.rowCount,
      warnings:
        report.unparseableNumericSkipped > 0
          ? [
              {
                code: 'NON_NUMERIC_SKIPPED',
                severity: 'info',
                message: `Skipped ${report.unparseableNumericSkipped} non-numeric cell(s) during decimal aggregation.`,
              },
            ]
          : [],
      summary: `Grouped ${dataset.rowCount.toLocaleString()} rows into ${version.rowCount.toLocaleString()} summary rows`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Group & summarize');
    const { version, report } = executeAggregateCore(dataset, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'aggregated dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Summarized ${report.inputRows.toLocaleString()} rows into ${report.groupCount.toLocaleString()} groups`,
      stats: {
        inputRows: report.inputRows,
        outputRows: report.groupCount,
        unparseableNumericSkipped: report.unparseableNumericSkipped,
      },
    };
  },
};
