import { z } from 'zod';
import type {
  OperationDefinition,
  OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createIdentityLineage } from '../model/Lineage';
import { PlatformError, type CoreCell } from '../model/types';
import {
  collectReferencedColumns,
  evaluateFormulaAst,
  ExpressionParseError,
  parseFormulaExpression,
} from './expressionParser';
import {
  buildDerivedDatasetVersion,
  makeUniqueColumnName,
  PREVIEW_ROW_LIMIT,
  requireDatasetInput,
} from './shared';

export const TransformComputeConfigSchema = z.object({
  targetColumnName: z.string().trim().min(1, 'Provide a name for the computed column.'),
  expression: z.string().min(1, 'Enter a formula expression.'),
  replaceIfExists: z.boolean().default(false),
  outputLabel: z.string().trim().optional(),
});

export type TransformComputeConfig = z.infer<typeof TransformComputeConfigSchema>;

export interface TransformComputeReport {
  readonly targetColumnName: string;
  readonly rowCount: number;
  readonly nonNullCount: number;
  readonly rowErrorCount: number;
  readonly sampleRowErrors: readonly { rowIndex: number; reason: string }[];
  readonly referencedColumns: readonly string[];
}

function compileComputeFormula(dataset: DatasetVersion, expression: string) {
  const colsByLower = new Map<string, string>();
  for (const col of dataset.schema) {
    colsByLower.set(col.displayName.toLowerCase(), col.id);
    colsByLower.set(col.id.toLowerCase(), col.id);
  }
  const knownColumnsLower = new Set(colsByLower.keys());

  try {
    const ast = parseFormulaExpression(expression, { knownColumnsLower });
    const referencedColumns = Array.from(collectReferencedColumns(ast));
    return { ast, colsByLower, referencedColumns };
  } catch (err) {
    if (err instanceof ExpressionParseError) {
      throw new PlatformError({
        code: `FORMULA_${err.code}`,
        title: 'Formula syntax error',
        whatHappened: `${err.message} (offset ${err.position + 1})`,
        whatIsUntouched: 'No computed column was added and ledger history is untouched.',
        nextStep: 'Correct the formula expression and check the live preview.',
      });
    }
    throw err;
  }
}

function executeComputeCore(
  dataset: DatasetVersion,
  cfg: TransformComputeConfig,
  ctx: Parameters<OperationDefinition<TransformComputeConfig>['execute']>[2],
  rowLimit?: number,
) {
  const { ast, colsByLower, referencedColumns } = compileComputeFormula(
    dataset,
    cfg.expression,
  );
  const takeRows = rowLimit !== undefined ? Math.min(dataset.rowCount, rowLimit) : dataset.rowCount;
  const computedValues = new Array<CoreCell>(takeRows);

  let nonNullCount = 0;
  let rowErrorCount = 0;
  const sampleRowErrors: Array<{ rowIndex: number; reason: string }> = [];

  for (let r = 0; r < takeRows; r += 1) {
    if (r % 10000 === 0 && r > 0) {
      ctx.assertNotAborted();
      ctx.emitProgress({
        stage: 'computing',
        processed: r,
        total: takeRows,
        percent: Math.round((r / Math.max(1, takeRows)) * 100),
      });
    }

    const getColumnValue = (colName: string): CoreCell => {
      const colId = colsByLower.get(colName.toLowerCase());
      if (!colId) return null;
      return dataset.getCell(colId, r);
    };

    try {
      const res = evaluateFormulaAst(ast, getColumnValue);
      computedValues[r] = res;
      if (res !== null && res !== '') {
        nonNullCount += 1;
      }
    } catch (err) {
      computedValues[r] = null;
      rowErrorCount += 1;
      if (sampleRowErrors.length < 15) {
        sampleRowErrors.push({
          rowIndex: r,
          reason: err instanceof Error ? err.message : 'Evaluation error',
        });
      }
    }
  }

  // Copy existing columns cleanly (and optionally replace matching name)
  const existingCols = dataset.schema.map((col) => {
    const raw: CoreCell[] = new Array<CoreCell>(takeRows);
    for (let r = 0; r < takeRows; r += 1) {
      raw[r] = dataset.getCell(col.id, r);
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

  const existingMatchIdx = cfg.replaceIfExists
    ? existingCols.findIndex(
        (c) => c.displayName.toLowerCase() === cfg.targetColumnName.trim().toLowerCase(),
      )
    : -1;

  let finalColumnName = cfg.targetColumnName.trim();
  if (existingMatchIdx !== -1) {
    existingCols[existingMatchIdx] = {
      ...existingCols[existingMatchIdx]!,
      raw: computedValues,
      inferredType: undefined as any,
    };
  } else {
    const usedNames = new Set(existingCols.map((c) => c.displayName.toLowerCase()));
    finalColumnName = makeUniqueColumnName(finalColumnName, usedNames);
    existingCols.push({
      id: `col_comp_${existingCols.length}`,
      originalName: finalColumnName,
      displayName: finalColumnName,
      inferredType: undefined as any,
      confirmedType: null,
      raw: computedValues,
    });
  }

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: [dataset.id],
    rootVersionId: dataset.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `${dataset.label} (+ ${finalColumnName})`,
    origin: dataset.origin,
    createdAt: ctx.idGen.now(),
    columns: existingCols,
    rowCount: takeRows,
    lineage: createIdentityLineage(dataset.id),
  });

  const report: TransformComputeReport = {
    targetColumnName: finalColumnName,
    rowCount: takeRows,
    nonNullCount,
    rowErrorCount,
    sampleRowErrors,
    referencedColumns,
  };

  return { version, report };
}

export const transformComputeOperation: OperationDefinition<TransformComputeConfig> = {
  id: 'transform.compute',
  version: '1.0.0',
  category: 'transform',
  title: 'Compute formula column',
  description:
    'Adds or updates a calculated column using a safe, exact-decimal formula parser without dynamic code execution.',
  configSchema: TransformComputeConfigSchema as z.ZodType<TransformComputeConfig>,
  explain(cfg) {
    return `Compute "${cfg.targetColumnName}" = ${cfg.expression}.`;
  },
  plan(inputs, cfg) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Compute formula column');
    const { referencedColumns } = compileComputeFormula(dataset, cfg.expression);
    return {
      estimatedOutputRows: dataset.rowCount,
      estimatedMemoryBytes: Math.round(dataset.estimateMemoryBytes() * 1.15),
      warnings: [],
      metadata: { referencedColumns },
    };
  },
  preview(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Compute formula column');
    const { version, report } = executeComputeCore(
      dataset,
      cfg,
      ctx,
      PREVIEW_ROW_LIMIT,
    );
    const warnings: OperationPlanWarning[] = [];
    if (report.rowErrorCount > 0) {
      warnings.push({
        code: 'COMPUTE_ROW_ERRORS',
        severity: 'warning',
        message: `${report.rowErrorCount} preview row(s) returned blank due to evaluation error (e.g. division by zero or invalid date).`,
      });
    }
    return {
      previewDataset: version,
      totalOutputRows: dataset.rowCount,
      warnings,
      summary: `Previewing "${report.targetColumnName}" across first ${version.rowCount} rows`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const dataset = requireDatasetInput(inputs, 'dataset', 'Compute formula column');
    const { version, report } = executeComputeCore(dataset, cfg, ctx);
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'computed column dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `Computed column "${report.targetColumnName}" across ${version.rowCount.toLocaleString()} rows (${report.rowErrorCount} row error(s))`,
      stats: {
        outputRows: version.rowCount,
        nonNullCount: report.nonNullCount,
        rowErrorCount: report.rowErrorCount,
      },
    };
  },
};
