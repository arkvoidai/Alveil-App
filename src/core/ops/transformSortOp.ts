import { z } from 'zod';
import { standardizeDateCell } from '../../engine/cleaning/operations';
import { parseExactDecimal } from '../model/decimal';
import type { OperationDefinition } from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createSingleParentMappedLineage } from '../model/Lineage';
import type { CoreCell } from '../model/types';
import {
  buildDerivedDatasetVersion,
  isCellBlank,
  PREVIEW_ROW_LIMIT,
  requireColumnOnDataset,
  requireDatasetInput,
  sliceDatasetVersionForPreview,
} from './shared';

export const SortKeySchema = z.object({
  columnId: z.string().min(1),
  direction: z.enum(['asc', 'desc']).default('asc'),
  mode: z.enum(['auto', 'numeric', 'text', 'date']).default('auto'),
  nullsPosition: z.enum(['last', 'first']).default('last'),
});

export const TransformSortConfigSchema = z.object({
  keys: z.array(SortKeySchema).min(1, 'Select at least one sort column.'),
  outputLabel: z.string().trim().optional(),
});

export type TransformSortConfig = z.infer<typeof TransformSortConfigSchema>;

function compareCellsForSort(
  a: CoreCell,
  b: CoreCell,
  mode: 'auto' | 'numeric' | 'text' | 'date',
): number {
  if (mode === 'numeric' || mode === 'auto') {
    const da =
      typeof a === 'number' || typeof a === 'string'
        ? parseExactDecimal(a, { allowCurrency: true })
        : ({ ok: false } as const);
    const db =
      typeof b === 'number' || typeof b === 'string'
        ? parseExactDecimal(b, { allowCurrency: true })
        : ({ ok: false } as const);
    if (da.ok && db.ok) {
      return da.value.cmp(db.value);
    }
    if (mode === 'numeric') {
      if (da.ok && !db.ok) return -1;
      if (!da.ok && db.ok) return 1;
    }
  }

  if (mode === 'date' || mode === 'auto') {
    const isoA = standardizeDateCell(a, 'auto-strict', 'YYYY-MM-DD');
    const isoB = standardizeDateCell(b, 'auto-strict', 'YYYY-MM-DD');
    if (isoA?.ok && isoB?.ok) {
      return isoA.value < isoB.value ? -1 : isoA.value > isoB.value ? 1 : 0;
    }
  }

  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function executeSortCore(
  dataset: DatasetVersion,
  cfg: TransformSortConfig,
  ctx: Parameters<OperationDefinition<TransformSortConfig>['execute']>[2],
) {
  const resolvedKeys = cfg.keys.map((k) => ({
    ...k,
    column: requireColumnOnDataset(dataset, k.columnId, 'Sort rows'),
  }));

  const rowCount = dataset.rowCount;
  const indices = new Array<number>(rowCount);
  for (let i = 0; i < rowCount; i += 1) {
    indices[i] = i;
  }

  // Pre-materialize sort columns cleanly once for O(1) lookup inside comparator
  const materializedCols = resolvedKeys.map((k) => {
    const colVals = new Array<CoreCell>(rowCount);
    for (let i = 0; i < rowCount; i += 1) {
      colVals[i] = dataset.getCell(k.column.id, i);
    }
    return colVals;
  });

  indices.sort((idxA, idxB) => {
    for (let k = 0; k < resolvedKeys.length; k += 1) {
      const rule = resolvedKeys[k]!;
      const colVals = materializedCols[k]!;
      const cellA = colVals[idxA] ?? null;
      const cellB = colVals[idxB] ?? null;
      const blankA = isCellBlank(cellA);
      const blankB = isCellBlank(cellB);

      if (blankA && blankB) continue;
      if (blankA) return rule.nullsPosition === 'first' ? -1 : 1;
      if (blankB) return rule.nullsPosition === 'first' ? 1 : -1;

      const base = compareCellsForSort(cellA, cellB, rule.mode);
      if (base !== 0) {
        return rule.direction === 'desc' ? -base : base;
      }
    }
    // Guarantee strict stability by original index tie-break
    return idxA - idxB;
  });

  ctx.assertNotAborted();

  const cols = dataset.schema.map((col, idx) => {
    if (idx % 4 === 0) ctx.assertNotAborted();
    const raw: CoreCell[] = new Array<CoreCell>(rowCount);
    for (let outR = 0; outR < rowCount; outR += 1) {
      raw[outR] = dataset.getCell(col.id, indices[outR]!);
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
    label: cfg.outputLabel?.trim() || `${dataset.label} (sorted)`,
    origin: dataset.origin,
    createdAt: ctx.idGen.now(),
    columns: cols,
    rowCount,
    lineage: createSingleParentMappedLineage(dataset.id, indices),
  });

  return { version, resolvedKeys };
}

export const transformSortOperation: OperationDefinition<TransformSortConfig> = {
  id: 'transform.sort',
  version: '1.0.0',
  category: 'transform',
  title: 'Sort rows',
  description:
    'Stable multi-column sort supporting numeric, date, and text modes with explicit blank ordering.',
  configSchema: TransformSortConfigSchema as z.ZodType<TransformSortConfig>,
  explain(cfg) {
    const desc = cfg.keys
      .map((k) => `${k.columnId} (${k.direction})`)
      .join(', then ');
    return `Sort rows stably by ${desc}.`;
  },
  plan(inputs, cfg) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Sort rows');
    for (const k of cfg.keys) {
      requireColumnOnDataset(dataset, k.columnId, 'Sort rows');
    }
    return {
      estimatedOutputRows: dataset.rowCount,
      estimatedMemoryBytes: dataset.estimateMemoryBytes(),
      warnings: [],
    };
  },
  preview(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Sort rows');
    const { version } = executeSortCore(dataset, cfg, ctx);
    return {
      previewDataset: sliceDatasetVersionForPreview(version, PREVIEW_ROW_LIMIT),
      totalOutputRows: version.rowCount,
      warnings: [],
      summary: `Sorted ${version.rowCount.toLocaleString()} rows stably by ${cfg.keys.length} key(s)`,
    };
  },
  execute(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Sort rows');
    const { version, resolvedKeys } = executeSortCore(dataset, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'sorted dataset');
    return {
      versions: { dataset: version },
      summary: `Sorted ${version.rowCount.toLocaleString()} rows by ${resolvedKeys.map((k) => `${k.column.displayName} ${k.direction}`).join(', ')}`,
      stats: {
        inputRows: dataset.rowCount,
        outputRows: version.rowCount,
        sortKeys: resolvedKeys.length,
      },
    };
  },
};
