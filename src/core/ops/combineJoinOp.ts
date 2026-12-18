import { z } from 'zod';
import type {
  OperationDefinition,
  OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { createReconciledLineage } from '../model/Lineage';
import {
  PlatformError,
  type CoreCell,
  type RootOriginMeta,
} from '../model/types';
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

export const JoinKeyPairSchema = z.object({
  leftColumnId: z.string().min(1),
  rightColumnId: z.string().min(1),
  normalisation: KeyNormalisationRuleSchema.optional(),
});

export const CombineJoinConfigSchema = z.object({
  joinType: z.enum(['inner', 'left', 'right', 'full']).default('left'),
  keyPairs: z.array(JoinKeyPairSchema).min(1, 'Select at least one key pair.'),
  duplicatePolicy: z
    .enum(['allow-cartesian', 'flag-duplicates', 'reject-duplicates'])
    .default('allow-cartesian'),
  explosionThresholdFactor: z.number().min(1).max(100).default(3),
  confirmedExplosion: z.boolean().default(false),
  rightColumnPrefix: z.string().default(''),
  selectLeftColumnIds: z.array(z.string()).optional(),
  selectRightColumnIds: z.array(z.string()).optional(),
  outputLabel: z.string().trim().optional(),
});

export type CombineJoinConfig = z.infer<typeof CombineJoinConfigSchema>;

export interface OffendingJoinKey {
  readonly displayKey: string;
  readonly leftCount: number;
  readonly rightCount: number;
  readonly outputPairs: number;
}

export interface JoinEstimateStats {
  readonly leftRows: number;
  readonly rightRows: number;
  readonly predictedOutputRows: number;
  readonly matchedOutputRows: number;
  readonly unmatchedLeftRows: number;
  readonly unmatchedRightRows: number;
  readonly leftDuplicateKeyCount: number;
  readonly rightDuplicateKeyCount: number;
  readonly explosionFactor: number;
  readonly requiresConfirmation: boolean;
  readonly topOffendingKeys: readonly OffendingJoinKey[];
}

export interface CombineJoinReport extends JoinEstimateStats {
  readonly joinType: CombineJoinConfig['joinType'];
  readonly duplicatePolicy: CombineJoinConfig['duplicatePolicy'];
  readonly actualOutputRows: number;
}

interface IndexedSide {
  rowsByKey: Map<string, number[]>;
  displayByKey: Map<string, string>;
  missingKeyRows: number[];
  duplicateKeys: Set<string>;
}

function indexJoinSide(
  dataset: DatasetVersion,
  keySpecs: ReadonlyArray<{ columnId: string; normalisation: ReturnType<typeof resolveKeyNormalisation> }>,
): IndexedSide {
  const rowsByKey = new Map<string, number[]>();
  const displayByKey = new Map<string, string>();
  const missingKeyRows: number[] = [];
  const duplicateKeys = new Set<string>();

  for (let r = 0; r < dataset.rowCount; r += 1) {
    const keyRes = buildCompositeKeyForRow(dataset, r, keySpecs);
    if (!keyRes.ok) {
      missingKeyRows.push(r);
      continue;
    }
    const bucket = rowsByKey.get(keyRes.serialized);
    if (bucket) {
      bucket.push(r);
      duplicateKeys.add(keyRes.serialized);
    } else {
      rowsByKey.set(keyRes.serialized, [r]);
      displayByKey.set(keyRes.serialized, keyRes.display);
    }
  }

  return { rowsByKey, displayByKey, missingKeyRows, duplicateKeys };
}

export function estimateJoinOutcome(params: {
  left: DatasetVersion;
  right: DatasetVersion;
  cfg: CombineJoinConfig;
}): {
  estimate: JoinEstimateStats;
  leftIndex: IndexedSide;
  rightIndex: IndexedSide;
  leftKeySpecs: Array<{ columnId: string; normalisation: ReturnType<typeof resolveKeyNormalisation> }>;
  rightKeySpecs: Array<{ columnId: string; normalisation: ReturnType<typeof resolveKeyNormalisation> }>;
} {
  const { left, right, cfg } = params;
  const leftKeySpecs = cfg.keyPairs.map((kp) => {
    const col = requireColumnOnDataset(left, kp.leftColumnId, 'Join tables');
    return {
      columnId: col.id,
      normalisation: resolveKeyNormalisation(kp.normalisation),
    };
  });
  const rightKeySpecs = cfg.keyPairs.map((kp) => {
    const col = requireColumnOnDataset(right, kp.rightColumnId, 'Join tables');
    return {
      columnId: col.id,
      normalisation: resolveKeyNormalisation(kp.normalisation),
    };
  });

  const leftIndex = indexJoinSide(left, leftKeySpecs);
  const rightIndex = indexJoinSide(right, rightKeySpecs);

  let matchedOutputRows = 0;
  let unmatchedLeftRows = leftIndex.missingKeyRows.length;
  let unmatchedRightRows = rightIndex.missingKeyRows.length;
  const offending: OffendingJoinKey[] = [];
  let hasCartesian = false;

  for (const [k, leftRows] of leftIndex.rowsByKey.entries()) {
    const rightRows = rightIndex.rowsByKey.get(k);
    if (rightRows && rightRows.length > 0) {
      const pairs = leftRows.length * rightRows.length;
      matchedOutputRows += pairs;
      if (leftRows.length > 1 || rightRows.length > 1) {
        hasCartesian = true;
        offending.push({
          displayKey: leftIndex.displayByKey.get(k) ?? '(key)',
          leftCount: leftRows.length,
          rightCount: rightRows.length,
          outputPairs: pairs,
        });
      }
    } else {
      unmatchedLeftRows += leftRows.length;
    }
  }

  for (const [k, rightRows] of rightIndex.rowsByKey.entries()) {
    if (!leftIndex.rowsByKey.has(k)) {
      unmatchedRightRows += rightRows.length;
    }
  }

  offending.sort((a, b) => b.outputPairs - a.outputPairs);
  const topOffendingKeys = offending.slice(0, 10);

  let predictedOutputRows = matchedOutputRows;
  if (cfg.joinType === 'left') {
    predictedOutputRows += unmatchedLeftRows;
  } else if (cfg.joinType === 'right') {
    predictedOutputRows += unmatchedRightRows;
  } else if (cfg.joinType === 'full') {
    predictedOutputRows += unmatchedLeftRows + unmatchedRightRows;
  }

  const baseScale = Math.max(left.rowCount, right.rowCount, 1);
  const explosionFactor = Math.round((predictedOutputRows / baseScale) * 100) / 100;
  const requiresConfirmation =
    hasCartesian &&
    predictedOutputRows > baseScale * cfg.explosionThresholdFactor;

  return {
    estimate: {
      leftRows: left.rowCount,
      rightRows: right.rowCount,
      predictedOutputRows,
      matchedOutputRows,
      unmatchedLeftRows,
      unmatchedRightRows,
      leftDuplicateKeyCount: leftIndex.duplicateKeys.size,
      rightDuplicateKeyCount: rightIndex.duplicateKeys.size,
      explosionFactor,
      requiresConfirmation,
      topOffendingKeys,
    },
    leftIndex,
    rightIndex,
    leftKeySpecs,
    rightKeySpecs,
  };
}

function executeJoinCore(params: {
  left: DatasetVersion;
  right: DatasetVersion;
  cfg: CombineJoinConfig;
  ctx: Parameters<OperationDefinition<CombineJoinConfig>['execute']>[2];
  rowLimit?: number;
}) {
  const { left, right, cfg, ctx, rowLimit } = params;
  const { estimate, leftIndex, rightIndex } = estimateJoinOutcome({
    left,
    right,
    cfg,
  });

  if (
    cfg.duplicatePolicy === 'reject-duplicates' &&
    (leftIndex.duplicateKeys.size > 0 || rightIndex.duplicateKeys.size > 0)
  ) {
    const sampleKeys = Array.from(
      new Set([
        ...Array.from(leftIndex.duplicateKeys).map((k) => leftIndex.displayByKey.get(k) ?? k),
        ...Array.from(rightIndex.duplicateKeys).map((k) => rightIndex.displayByKey.get(k) ?? k),
      ]),
    )
      .slice(0, 5)
      .join(', ');
    throw new PlatformError({
      code: 'DUPLICATE_JOIN_KEYS',
      title: 'Duplicate keys detected in strict join',
      whatHappened: `Duplicate key values were found (${sampleKeys || 'multiple keys'}) while duplicate policy is set to Reject duplicates.`,
      whatIsUntouched: 'No joined table was written.',
      nextStep: 'Deduplicate your key column first, or switch duplicate handling to Flag duplicates.',
    });
  }

  if (rowLimit === undefined && estimate.requiresConfirmation && !cfg.confirmedExplosion) {
    const sample = estimate.topOffendingKeys
      .slice(0, 3)
      .map((k) => `"${k.displayKey}" (${k.leftCount}×${k.rightCount}=${k.outputPairs})`)
      .join(', ');
    throw new PlatformError({
      code: 'JOIN_EXPLOSION_REQUIRES_CONFIRMATION',
      title: 'Row explosion confirmation required',
      whatHappened: `Many-to-many duplicate keys expand ${Math.max(left.rowCount, right.rowCount).toLocaleString()} input rows into ${estimate.predictedOutputRows.toLocaleString()} rows (${estimate.explosionFactor}x). Offending keys: ${sample}.`,
      whatIsUntouched: 'Join execution was paused before allocating the output table.',
      nextStep: 'Review the offending duplicate keys and confirm the row explosion or clean duplicates first.',
    });
  }

  const takeCount =
    rowLimit !== undefined
      ? Math.min(estimate.predictedOutputRows, rowLimit)
      : estimate.predictedOutputRows;

  // Determine selected columns
  const leftCols =
    cfg.selectLeftColumnIds && cfg.selectLeftColumnIds.length > 0
      ? left.schema.filter((c) => cfg.selectLeftColumnIds!.includes(c.id))
      : [...left.schema];
  const rightCols =
    cfg.selectRightColumnIds && cfg.selectRightColumnIds.length > 0
      ? right.schema.filter((c) => cfg.selectRightColumnIds!.includes(c.id))
      : [...right.schema];

  const includeDupFlagCol = cfg.duplicatePolicy === 'flag-duplicates';
  const usedNamesLower = new Set<string>();
  const leftColNames = leftCols.map((c) =>
    makeUniqueColumnName(c.displayName, usedNamesLower),
  );
  const rightColNames = rightCols.map((c) => {
    const desired = cfg.rightColumnPrefix
      ? `${cfg.rightColumnPrefix}${c.displayName}`
      : c.displayName;
    if (usedNamesLower.has(desired.toLowerCase())) {
      return makeUniqueColumnName(`${c.displayName} (B)`, usedNamesLower);
    }
    return makeUniqueColumnName(desired, usedNamesLower);
  });
  const dupFlagColName = includeDupFlagCol
    ? makeUniqueColumnName('_join_duplicate_flag', usedNamesLower)
    : null;

  const leftBuffers: CoreCell[][] = leftCols.map(() => new Array<CoreCell>(takeCount));
  const rightBuffers: CoreCell[][] = rightCols.map(() => new Array<CoreCell>(takeCount));
  const dupFlagBuffer: CoreCell[] | null = dupFlagColName
    ? new Array<CoreCell>(takeCount)
    : null;
  const lineagePairs: Array<{ leftRowIndex: number | null; rightRowIndex: number | null }> =
    new Array(takeCount);

  let outRow = 0;

  const pushPair = (lIdx: number | null, rIdx: number | null, isDup: boolean): boolean => {
    if (outRow >= takeCount) {
      return false;
    }
    if (outRow % 10000 === 0 && outRow > 0) {
      ctx.assertNotAborted();
      ctx.emitProgress({
        stage: 'joining',
        processed: outRow,
        total: takeCount,
        percent: Math.round((outRow / Math.max(1, takeCount)) * 100),
      });
    }
    for (let c = 0; c < leftCols.length; c += 1) {
      leftBuffers[c]![outRow] =
        lIdx !== null ? left.getCell(leftCols[c]!.id, lIdx) : null;
    }
    for (let c = 0; c < rightCols.length; c += 1) {
      rightBuffers[c]![outRow] =
        rIdx !== null ? right.getCell(rightCols[c]!.id, rIdx) : null;
    }
    if (dupFlagBuffer) {
      dupFlagBuffer[outRow] = isDup ? 'DUPLICATE_KEY' : 'UNIQUE';
    }
    lineagePairs[outRow] = { leftRowIndex: lIdx, rightRowIndex: rIdx };
    outRow += 1;
    return outRow < takeCount;
  };

  if (cfg.joinType === 'right') {
    // Emit right rows in order for deterministic right-driven ordering
    const rightRowOrder = new Array<number>(right.rowCount);
    for (let i = 0; i < right.rowCount; i += 1) rightRowOrder[i] = i;

    const rightKeyForRow = new Map<number, string>();
    for (const [k, list] of rightIndex.rowsByKey.entries()) {
      for (const rIdx of list) rightKeyForRow.set(rIdx, k);
    }

    for (const rIdx of rightRowOrder) {
      if (outRow >= takeCount) break;
      const k = rightKeyForRow.get(rIdx);
      if (k === undefined) {
        pushPair(null, rIdx, false);
        continue;
      }
      const leftMatches = leftIndex.rowsByKey.get(k);
      const isDup = leftIndex.duplicateKeys.has(k) || rightIndex.duplicateKeys.has(k);
      if (!leftMatches || leftMatches.length === 0) {
        pushPair(null, rIdx, isDup);
      } else {
        for (const lIdx of leftMatches) {
          if (!pushPair(lIdx, rIdx, isDup)) break;
        }
      }
    }
  } else {
    // Left-ordered pass for inner, left, and full
    const leftKeyForRow = new Map<number, string>();
    for (const [k, list] of leftIndex.rowsByKey.entries()) {
      for (const lIdx of list) leftKeyForRow.set(lIdx, k);
    }

    for (let lIdx = 0; lIdx < left.rowCount && outRow < takeCount; lIdx += 1) {
      const k = leftKeyForRow.get(lIdx);
      if (k === undefined) {
        if (cfg.joinType === 'left' || cfg.joinType === 'full') {
          pushPair(lIdx, null, false);
        }
        continue;
      }
      const rightMatches = rightIndex.rowsByKey.get(k);
      const isDup = leftIndex.duplicateKeys.has(k) || rightIndex.duplicateKeys.has(k);
      if (!rightMatches || rightMatches.length === 0) {
        if (cfg.joinType === 'left' || cfg.joinType === 'full') {
          pushPair(lIdx, null, isDup);
        }
      } else {
        for (const rIdx of rightMatches) {
          if (!pushPair(lIdx, rIdx, isDup)) break;
        }
      }
    }

    // For full outer join, append unmatched right rows in original right order
    if (cfg.joinType === 'full' && outRow < takeCount) {
      const unmatchedRightRows: Array<{ rIdx: number; isDup: boolean }> = [];
      for (const [k, rList] of rightIndex.rowsByKey.entries()) {
        if (!leftIndex.rowsByKey.has(k)) {
          const isDup = rightIndex.duplicateKeys.has(k);
          for (const rIdx of rList) {
            unmatchedRightRows.push({ rIdx, isDup });
          }
        }
      }
      for (const rIdx of rightIndex.missingKeyRows) {
        unmatchedRightRows.push({ rIdx, isDup: false });
      }
      unmatchedRightRows.sort((a, b) => a.rIdx - b.rIdx);
      for (const item of unmatchedRightRows) {
        if (!pushPair(null, item.rIdx, item.isDup)) break;
      }
    }
  }

  const finalCols = [
    ...leftCols.map((c, idx) => ({
      id: `col_jl_${idx}`,
      originalName: leftColNames[idx]!,
      displayName: leftColNames[idx]!,
      inferredType: c.inferredType,
      confirmedType: c.confirmedType,
      raw: leftBuffers[idx]!,
    })),
    ...rightCols.map((c, idx) => ({
      id: `col_jr_${idx}`,
      originalName: rightColNames[idx]!,
      displayName: rightColNames[idx]!,
      inferredType: c.inferredType,
      confirmedType: c.confirmedType,
      raw: rightBuffers[idx]!,
    })),
  ];

  if (dupFlagColName && dupFlagBuffer) {
    finalCols.push({
      id: 'col_j_dup_flag',
      originalName: dupFlagColName,
      displayName: dupFlagColName,
      inferredType: 'string',
      confirmedType: 'string',
      raw: dupFlagBuffer,
    });
  }

  const origin: RootOriginMeta = {
    filename: `${left.origin.filename} ⋈ ${right.origin.filename}`,
    format: left.origin.format,
    sheetName: null,
    headerRowIndex: 0,
    byteSize: left.origin.byteSize + right.origin.byteSize,
    importedVia: 'connector',
  };

  const version = buildDerivedDatasetVersion({
    id: ctx.idGen.next('ver'),
    parentIds: [left.id, right.id],
    rootVersionId: left.rootVersionId,
    operationRunId: ctx.runId,
    label: cfg.outputLabel?.trim() || `${cfg.joinType.toUpperCase()} join (${left.label} + ${right.label})`,
    origin,
    createdAt: ctx.idGen.now(),
    columns: finalCols,
    rowCount: outRow,
    lineage: createReconciledLineage(left.id, right.id, lineagePairs),
  });

  const report: CombineJoinReport = {
    ...estimate,
    joinType: cfg.joinType,
    duplicatePolicy: cfg.duplicatePolicy,
    actualOutputRows: outRow,
  };

  return { version, report, estimate };
}

export const combineJoinOperation: OperationDefinition<CombineJoinConfig> = {
  id: 'combine.join',
  version: '1.0.0',
  category: 'combine',
  title: 'Join tables by key',
  description:
    'Inner, left, right, or full join across normalized composite keys with exact row-explosion estimation and full lineage.',
  configSchema: CombineJoinConfigSchema as z.ZodType<CombineJoinConfig>,
  explain(cfg) {
    const typeLabel =
      cfg.joinType === 'inner'
        ? 'Inner join (only matching keys)'
        : cfg.joinType === 'left'
          ? 'Left join (keep all File A rows)'
          : cfg.joinType === 'right'
            ? 'Right join (keep all File B rows)'
            : 'Full outer join (keep all rows from both files)';
    return `${typeLabel} on ${cfg.keyPairs.length} key pair(s) (${cfg.duplicatePolicy}).`;
  },
  plan(inputs, cfg) {
    const left = requireDatasetInput(inputs, 'left', 'Join tables');
    const right = requireDatasetInput(inputs, 'right', 'Join tables');
    const { estimate } = estimateJoinOutcome({ left, right, cfg });
    const warnings: OperationPlanWarning[] = [];

    if (
      cfg.duplicatePolicy === 'reject-duplicates' &&
      (estimate.leftDuplicateKeyCount > 0 || estimate.rightDuplicateKeyCount > 0)
    ) {
      warnings.push({
        code: 'DUPLICATE_JOIN_KEYS',
        severity: 'danger',
        message: `${estimate.leftDuplicateKeyCount + estimate.rightDuplicateKeyCount} duplicate key group(s) will block strict execution.`,
      });
    } else if (estimate.requiresConfirmation) {
      warnings.push({
        code: 'ROW_EXPLOSION',
        severity: 'warning',
        requiresConfirmation: true,
        message: `Join expands output to ${estimate.predictedOutputRows.toLocaleString()} rows (${estimate.explosionFactor}x input size). Confirm before applying.`,
      });
    }

    if (estimate.predictedOutputRows > SAFE_ROW_WARNING_THRESHOLD) {
      warnings.push({
        code: 'LARGE_OUTPUT_ROWS',
        severity: 'warning',
        message: `Predicted output (${estimate.predictedOutputRows.toLocaleString()} rows) exceeds the ${SAFE_ROW_WARNING_THRESHOLD.toLocaleString()}-row safe browser target.`,
      });
    }

    const totalCols = left.schema.length + right.schema.length;
    return {
      estimatedOutputRows: estimate.predictedOutputRows,
      estimatedMemoryBytes: Math.max(4096, estimate.predictedOutputRows * Math.max(1, totalCols) * 16),
      warnings,
      metadata: estimate as unknown as Readonly<Record<string, unknown>>,
    };
  },
  preview(inputs, cfg, ctx) {
    const left = requireDatasetInput(inputs, 'left', 'Join tables');
    const right = requireDatasetInput(inputs, 'right', 'Join tables');
    const { version, report, estimate } = executeJoinCore({
      left,
      right,
      cfg,
      ctx,
      rowLimit: PREVIEW_ROW_LIMIT,
    });
    const warnings: OperationPlanWarning[] = [];
    if (estimate.requiresConfirmation) {
      warnings.push({
        code: 'ROW_EXPLOSION',
        severity: 'warning',
        requiresConfirmation: true,
        message: `Duplicate keys produce ${estimate.predictedOutputRows.toLocaleString()} total rows (${estimate.explosionFactor}x input).`,
      });
    }
    if (estimate.predictedOutputRows > SAFE_ROW_WARNING_THRESHOLD) {
      warnings.push({
        code: 'LARGE_OUTPUT_ROWS',
        severity: 'warning',
        message: `Output exceeds the ${SAFE_ROW_WARNING_THRESHOLD.toLocaleString()}-row safe browser limit.`,
      });
    }
    return {
      previewDataset: version,
      totalOutputRows: estimate.predictedOutputRows,
      warnings,
      summary: `Predicted ${estimate.predictedOutputRows.toLocaleString()} output rows (showing first ${version.rowCount})`,
      report,
    };
  },
  execute(inputs, cfg, ctx) {
    const left = requireDatasetInput(inputs, 'left', 'Join tables');
    const right = requireDatasetInput(inputs, 'right', 'Join tables');
    const { version, report } = executeJoinCore({ left, right, cfg, ctx });
    ctx.assertMemoryBudget(version.estimateMemoryBytes(), 'joined dataset');
    return {
      versions: { dataset: version },
      report,
      summary: `${cfg.joinType.toUpperCase()} join produced ${version.rowCount.toLocaleString()} rows (${report.matchedOutputRows.toLocaleString()} matched)`,
      stats: {
        leftRows: report.leftRows,
        rightRows: report.rightRows,
        outputRows: version.rowCount,
        matchedOutputRows: report.matchedOutputRows,
        unmatchedLeftRows: report.unmatchedLeftRows,
        unmatchedRightRows: report.unmatchedRightRows,
        explosionFactor: report.explosionFactor,
      },
    };
  },
};
