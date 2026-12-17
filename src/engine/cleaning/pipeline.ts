import type { Cell, Column, ColumnId, ColumnType } from '../types';
import { createColumnarDataset, type ColumnarDataset, type ColumnStorage } from '../import/types';
import { inferColumnTypeFromValues } from '../import/warnings';
import { createRegexExecutionGuard } from './safeRegex';
import {
  applyChangeCaseCell,
  applyCollapseWhitespaceCell,
  applyPlaceholderCell,
  applyTrimCell,
  applyUnicodeNormalizeCell,
  buildFindReplaceMatcher,
  buildRemoveCharMatcher,
  computeChangedRanges,
  evaluateDerivedRuleCell,
  parseStandardizedNumber,
  scanCandidateDateFormats,
  standardizeDateCell,
} from './operations';
import type {
  CandidateDateFormatStat,
  ChangeCaseConfig,
  CleaningOperationType,
  CleaningPreviewResult,
  CleaningRowIssue,
  CleaningStepStats,
  CleaningTransformation,
  CollapseWhitespaceConfig,
  ConfirmTypeConfig,
  DeduplicateConfig,
  DerivedColumnConfig,
  DerivedDatasetResult,
  DuplicateGroup,
  FindReplaceConfig,
  NormalizePlaceholdersConfig,
  PreviewDiffSample,
  RemoveCharactersConfig,
  RemovedRowRecord,
  RenameColumnConfig,
  ReorderColumnsConfig,
  StandardizeDateConfig,
  StandardizeNumberConfig,
  SuggestedFix,
  TrimConfig,
  UnicodeNormalizeConfig,
} from './types';

function emptyStats(): CleaningStepStats {
  return {
    affectedCount: 0,
    unchangedCount: 0,
    unparseableCount: 0,
    ambiguousCount: 0,
    removedRowCount: 0,
    removedColumnCount: 0,
  };
}

export function cloneColumnarDataset(dataset: ColumnarDataset): ColumnarDataset {
  const columns: Column[] = dataset.meta.columns.map((c) => ({
    ...c,
    sampleValues: [...c.sampleValues],
  }));
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<ColumnId, ColumnStorage>;
  for (const col of columns) {
    const src = dataset.columnsById[col.id];
    if (src) {
      storage[col.id] = {
        columnId: col.id,
        raw: [...src.raw],
        displayText: src.displayText ? [...src.displayText] : undefined,
        formula: src.formula ? [...src.formula] : undefined,
      };
    }
  }
  return createColumnarDataset(
    {
      ...dataset.meta,
      warnings: [...dataset.meta.warnings],
      provenance: { ...dataset.meta.provenance },
    },
    columns,
    storage,
  );
}

function cellToDisplayString(cell: Cell, displayText?: string): string {
  if (displayText !== undefined) {
    return displayText;
  }
  if (cell === null || cell === undefined) {
    return '(empty)';
  }
  return String(cell);
}

function isBlankCell(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim().length === 0);
}

function refreshColumnMetadata(col: Column, storage: ColumnStorage): Column {
  const raw = storage.raw;
  const inferred = inferColumnTypeFromValues(raw);
  const nullCount = raw.reduce<number>((acc, v) => (isBlankCell(v) ? acc + 1 : acc), 0);
  return {
    ...col,
    inferredType: inferred.inferredType,
    nullCount,
    sampleValues: raw
      .filter((v) => v !== null)
      .slice(0, 5)
      .map((v) => ({ raw: v })),
  };
}

function buildHumanSummary(
  operationType: CleaningOperationType,
  dataset: ColumnarDataset,
  targetColumnIds: ColumnId[],
  config: Record<string, unknown>,
  stats: CleaningStepStats,
): string {
  const colNames = targetColumnIds
    .map((id) => dataset.meta.columns.find((c) => c.id === id)?.displayName ?? String(id))
    .slice(0, 3);
  const colLabel =
    targetColumnIds.length > 3
      ? `${colNames.join(', ')} +${targetColumnIds.length - 3} more`
      : colNames.join(', ') || 'selected columns';

  switch (operationType) {
    case 'trim':
      return `Trimmed whitespace in ${targetColumnIds.length} column${targetColumnIds.length === 1 ? '' : 's'} (${colLabel}), ${stats.affectedCount.toLocaleString()} value${stats.affectedCount === 1 ? '' : 's'} changed`;
    case 'collapse-whitespace':
      return `Collapsed repeated spaces in ${colLabel}, ${stats.affectedCount.toLocaleString()} value${stats.affectedCount === 1 ? '' : 's'} changed`;
    case 'change-case':
      return `Changed case to ${String(config.mode ?? 'lower')} in ${colLabel}, ${stats.affectedCount.toLocaleString()} updated`;
    case 'unicode-normalize':
      return `Applied Unicode ${String(config.form ?? 'NFC')} normalization in ${colLabel}, ${stats.affectedCount.toLocaleString()} updated`;
    case 'remove-characters':
      return `Removed characters in ${colLabel}, ${stats.affectedCount.toLocaleString()} value${stats.affectedCount === 1 ? '' : 's'} changed`;
    case 'find-replace':
      return `Replaced "${String(config.find ?? '')}" with "${String(config.replace ?? '')}" in ${colLabel} (${stats.affectedCount.toLocaleString()} changed)`;
    case 'normalize-placeholders':
      return `Converted placeholder tokens to empty in ${colLabel} (${stats.affectedCount.toLocaleString()} updated)`;
    case 'remove-blank-rows':
      return `Moved ${stats.removedRowCount.toLocaleString()} fully blank row${stats.removedRowCount === 1 ? '' : 's'} to Removed rows tray`;
    case 'remove-empty-columns':
      return `Removed ${stats.removedColumnCount} completely empty column${stats.removedColumnCount === 1 ? '' : 's'}`;
    case 'deduplicate':
      return `Moved ${stats.removedRowCount.toLocaleString()} duplicate row${stats.removedRowCount === 1 ? '' : 's'} to Removed rows tray`;
    case 'standardize-number':
      return `Standardized numbers in ${colLabel} (${stats.affectedCount.toLocaleString()} converted${stats.unparseableCount + stats.ambiguousCount > 0 ? `, ${stats.unparseableCount + stats.ambiguousCount} preserved for review` : ''})`;
    case 'standardize-date':
      return `Formatted dates to ${String(config.targetFormat ?? 'YYYY-MM-DD')} in ${colLabel} (${stats.affectedCount.toLocaleString()} converted${stats.ambiguousCount > 0 ? `, ${stats.ambiguousCount} ambiguous flagged` : ''})`;
    case 'rename-column':
      return `Renamed column "${colLabel}" to "${String(config.newName ?? '')}"`;
    case 'reorder-columns':
      return `Reordered table columns`;
    case 'remove-column':
      return `Removed ${targetColumnIds.length} column${targetColumnIds.length === 1 ? '' : 's'} (${colLabel})`;
    case 'derived-column':
      return `Created derived column "${String(config.newColumnName ?? 'Derived')}"`;
    case 'confirm-type':
      return `Confirmed type "${String(config.targetType ?? 'string')}" for ${colLabel}`;
  }
}

function collectDuplicateGroups(
  dataset: ColumnarDataset,
  rowOriginIndices: number[],
  targetColumnIds: ColumnId[],
  scope: DeduplicateConfig['scope'],
): DuplicateGroup[] {
  const cols =
    scope === 'all-columns' || targetColumnIds.length === 0
      ? dataset.meta.columns.map((c) => c.id)
      : targetColumnIds;

  const buckets = new Map<string, number[]>();
  for (let r = 0; r < dataset.rowCount; r += 1) {
    const keyParts = cols.map((colId) => {
      const cell = dataset.columnsById[colId]?.raw[r] ?? null;
      return cell === null ? '\u0000NULL' : String(cell);
    });
    const groupKey = keyParts.join('\u0001');
    const existing = buckets.get(groupKey);
    if (existing) {
      existing.push(r);
    } else {
      buckets.set(groupKey, [r]);
    }
  }

  const groups: DuplicateGroup[] = [];
  for (const [groupKey, indices] of buckets.entries()) {
    if (indices.length <= 1) {
      continue;
    }
    const firstIdx = indices[0]!;
    const previewParts = cols.slice(0, 3).map((colId) => {
      const cell = dataset.columnsById[colId]?.raw[firstIdx] ?? null;
      return cell === null ? '(empty)' : String(cell);
    });
    groups.push({
      groupKey,
      currentRowIndices: indices,
      originalRowIndices: indices.map((r) => rowOriginIndices[r] ?? r),
      previewLabel: previewParts.join(' · '),
    });
  }
  return groups;
}

function resolveRemovedRowIndices(
  groups: DuplicateGroup[],
  config: DeduplicateConfig,
): Set<number> {
  const removedCurrentIndices = new Set<number>();

  for (const group of groups) {
    if (config.resolution === 'manual') {
      const manualOrigKeep = config.manualKeepByGroup?.[group.groupKey];
      const keepSet =
        manualOrigKeep && manualOrigKeep.length > 0
          ? new Set(manualOrigKeep)
          : new Set([group.originalRowIndices[0]!]);

      group.currentRowIndices.forEach((curIdx, i) => {
        const origIdx = group.originalRowIndices[i]!;
        if (!keepSet.has(origIdx)) {
          removedCurrentIndices.add(curIdx);
        }
      });
    } else if (config.resolution === 'keep-last') {
      for (let i = 0; i < group.currentRowIndices.length - 1; i += 1) {
        removedCurrentIndices.add(group.currentRowIndices[i]!);
      }
    } else {
      for (let i = 1; i < group.currentRowIndices.length; i += 1) {
        removedCurrentIndices.add(group.currentRowIndices[i]!);
      }
    }
  }

  return removedCurrentIndices;
}

function executeStepCore(
  dataset: ColumnarDataset,
  rowOriginIndices: number[],
  operationType: CleaningOperationType,
  targetColumnIds: ColumnId[],
  config: Record<string, unknown>,
  stepId: string,
  mutate: boolean,
): {
  preview: CleaningPreviewResult;
  nextDataset?: ColumnarDataset;
  nextRowOrigins?: number[];
  newlyRemovedRows?: RemovedRowRecord[];
} {
  const working = mutate ? cloneColumnarDataset(dataset) : dataset;
  const stats = emptyStats();
  const samples: PreviewDiffSample[] = [];
  const issues: CleaningRowIssue[] = [];
  const changedCellKeys: string[] = [];
  let duplicateGroups: DuplicateGroup[] = [];
  let candidateDateFormats: CandidateDateFormatStat[] = [];

  const colsToProcess = targetColumnIds.filter((id) => Boolean(working.columnsById[id]));

  const pushSample = (
    origRowIdx: number,
    col: Column,
    beforeStr: string,
    afterStr: string,
  ) => {
    if (samples.length >= 50) {
      return;
    }
    samples.push({
      rowNumber: origRowIdx + 1,
      columnId: col.id,
      columnName: col.displayName,
      before: beforeStr,
      after: afterStr,
      changedRanges: computeChangedRanges(beforeStr, afterStr),
    });
  };

  try {
    // 1. Cell-level Text & Placeholder operations
    if (
      operationType === 'trim' ||
      operationType === 'collapse-whitespace' ||
      operationType === 'change-case' ||
      operationType === 'unicode-normalize' ||
      operationType === 'remove-characters' ||
      operationType === 'find-replace' ||
      operationType === 'normalize-placeholders'
    ) {
      const guard = createRegexExecutionGuard();
      let customTransform: ((s: string) => string) | null = null;

      if (operationType === 'remove-characters') {
        const matcher = buildRemoveCharMatcher(
          config as unknown as RemoveCharactersConfig,
        );
        if (!matcher.ok) {
          return {
            preview: {
              operationType,
              targetColumnIds,
              stats,
              samples: [],
              issues: [],
              duplicateGroups: [],
              candidateDateFormats: [],
              changedCellKeys: [],
              summary: 'Invalid remove-characters rule',
              error: matcher.error,
            },
          };
        }
        customTransform = (s) => matcher.transform(s, guard);
      } else if (operationType === 'find-replace') {
        const matcher = buildFindReplaceMatcher(
          config as unknown as FindReplaceConfig,
        );
        if (!matcher.ok) {
          return {
            preview: {
              operationType,
              targetColumnIds,
              stats,
              samples: [],
              issues: [],
              duplicateGroups: [],
              candidateDateFormats: [],
              changedCellKeys: [],
              summary: 'Invalid find & replace rule',
              error: matcher.error,
            },
          };
        }
        customTransform = (s) => matcher.transform(s, guard);
      }

      for (const colId of colsToProcess) {
        const col = working.meta.columns.find((c) => c.id === colId)!;
        const storage = working.columnsById[colId]!;

        for (let r = 0; r < working.rowCount; r += 1) {
          const cur = storage.raw[r] ?? null;
          let next: Cell = cur;

          if (operationType === 'trim') {
            next = applyTrimCell(cur, config as unknown as TrimConfig);
          } else if (operationType === 'collapse-whitespace') {
            next = applyCollapseWhitespaceCell(
              cur,
              config as unknown as CollapseWhitespaceConfig,
            );
          } else if (operationType === 'change-case') {
            next = applyChangeCaseCell(cur, config as unknown as ChangeCaseConfig);
          } else if (operationType === 'unicode-normalize') {
            next = applyUnicodeNormalizeCell(
              cur,
              config as unknown as UnicodeNormalizeConfig,
            );
          } else if (
            (operationType === 'remove-characters' ||
              operationType === 'find-replace') &&
            customTransform
          ) {
            if (typeof cur === 'string') {
              next = customTransform(cur);
            }
          } else if (operationType === 'normalize-placeholders') {
            next = applyPlaceholderCell(
              cur,
              config as unknown as NormalizePlaceholdersConfig,
            );
          }

          if (next !== cur) {
            stats.affectedCount += 1;
            const origIdx = rowOriginIndices[r] ?? r;
            changedCellKeys.push(`${origIdx}:${colId}`);
            pushSample(
              origIdx,
              col,
              cellToDisplayString(cur, storage.displayText?.[r]),
              cellToDisplayString(next),
            );
            if (mutate) {
              storage.raw[r] = next;
              if (storage.displayText) {
                storage.displayText[r] = undefined;
              }
            }
          } else {
            stats.unchangedCount += 1;
          }
        }

        if (mutate) {
          const idx = working.meta.columns.findIndex((c) => c.id === colId);
          if (idx !== -1) {
            working.meta.columns[idx] = refreshColumnMetadata(col, storage);
          }
        }
      }
    }

    // 2. Number Standardization
    else if (operationType === 'standardize-number') {
      const numCfg = config as unknown as StandardizeNumberConfig;
      for (const colId of colsToProcess) {
        const col = working.meta.columns.find((c) => c.id === colId)!;
        const storage = working.columnsById[colId]!;

        for (let r = 0; r < working.rowCount; r += 1) {
          const cur = storage.raw[r] ?? null;
          const res = parseStandardizedNumber(cur, numCfg);
          if (!res) {
            stats.unchangedCount += 1;
            continue;
          }
          const origIdx = rowOriginIndices[r] ?? r;
          if (!res.ok) {
            if (res.category === 'ambiguous') {
              stats.ambiguousCount += 1;
            } else {
              stats.unparseableCount += 1;
            }
            issues.push({
              originalRowIndex: origIdx,
              columnId: colId,
              columnName: col.displayName,
              rawValue: cellToDisplayString(cur),
              category: res.category,
              detail: res.detail,
            });
            // Preserve original text untouched when ambiguous/unparseable
            stats.unchangedCount += 1;
            continue;
          }

          if (res.value !== cur || storage.displayText?.[r] !== undefined) {
            stats.affectedCount += 1;
            changedCellKeys.push(`${origIdx}:${colId}`);
            pushSample(
              origIdx,
              col,
              cellToDisplayString(cur, storage.displayText?.[r]),
              String(res.value),
            );
            if (mutate) {
              storage.raw[r] = res.value;
              if (storage.displayText) {
                storage.displayText[r] = undefined;
              }
            }
          } else {
            stats.unchangedCount += 1;
          }
        }

        if (mutate) {
          const idx = working.meta.columns.findIndex((c) => c.id === colId);
          if (idx !== -1) {
            const refreshed = refreshColumnMetadata(col, storage);
            working.meta.columns[idx] = refreshed;
          }
        }
      }
    }

    // 3. Date Standardization
    else if (operationType === 'standardize-date') {
      const dateCfg = config as unknown as StandardizeDateConfig;
      const firstColId = colsToProcess[0];
      if (firstColId) {
        candidateDateFormats = scanCandidateDateFormats(
          working.columnsById[firstColId]?.raw ?? [],
        );
      }

      for (const colId of colsToProcess) {
        const col = working.meta.columns.find((c) => c.id === colId)!;
        const storage = working.columnsById[colId]!;

        for (let r = 0; r < working.rowCount; r += 1) {
          const cur = storage.raw[r] ?? null;
          const res = standardizeDateCell(
            cur,
            dateCfg.sourceFormat,
            dateCfg.targetFormat,
          );
          if (!res) {
            stats.unchangedCount += 1;
            continue;
          }
          const origIdx = rowOriginIndices[r] ?? r;
          if (!res.ok) {
            if (res.category === 'ambiguous') {
              stats.ambiguousCount += 1;
            } else {
              stats.unparseableCount += 1;
            }
            issues.push({
              originalRowIndex: origIdx,
              columnId: colId,
              columnName: col.displayName,
              rawValue: cellToDisplayString(cur),
              category: res.category,
              detail: res.detail,
            });
            stats.unchangedCount += 1;
            continue;
          }

          if (res.value !== cur) {
            stats.affectedCount += 1;
            changedCellKeys.push(`${origIdx}:${colId}`);
            pushSample(
              origIdx,
              col,
              cellToDisplayString(cur, storage.displayText?.[r]),
              res.value,
            );
            if (mutate) {
              storage.raw[r] = res.value;
              if (storage.displayText) {
                storage.displayText[r] = undefined;
              }
            }
          } else {
            stats.unchangedCount += 1;
          }
        }

        if (mutate) {
          const idx = working.meta.columns.findIndex((c) => c.id === colId);
          if (idx !== -1) {
            working.meta.columns[idx] = {
              ...refreshColumnMetadata(col, storage),
              confirmedType: 'date',
            };
          }
        }
      }
    }

    // 4. Remove Fully Blank Rows
    else if (operationType === 'remove-blank-rows') {
      const keepIndices: number[] = [];
      const removedRecords: RemovedRowRecord[] = [];
      const colHeaders: Record<ColumnId, string> = {} as Record<ColumnId, string>;
      for (const col of working.meta.columns) {
        colHeaders[col.id] = col.displayName;
      }

      const summary = buildHumanSummary(operationType, working, [], config, stats);
      for (let r = 0; r < working.rowCount; r += 1) {
        const allBlank = working.meta.columns.every((c) =>
          isBlankCell(working.columnsById[c.id]?.raw[r] ?? null),
        );
        if (allBlank) {
          stats.removedRowCount += 1;
          stats.affectedCount += 1;
          const origIdx = rowOriginIndices[r] ?? r;
          if (samples.length < 50 && working.meta.columns[0]) {
            pushSample(origIdx, working.meta.columns[0], '(blank row)', '(moved to tray)');
          }
          if (mutate) {
            const values: Record<ColumnId, Cell> = {} as Record<ColumnId, Cell>;
            for (const c of working.meta.columns) {
              values[c.id] = working.columnsById[c.id]?.raw[r] ?? null;
            }
            removedRecords.push({
              originalRowIndex: origIdx,
              stepId,
              stepSummary: summary,
              reason: 'blank-row',
              values,
              columnHeaders: colHeaders,
            });
          }
        } else {
          keepIndices.push(r);
          stats.unchangedCount += 1;
        }
      }

      if (mutate) {
        for (const col of working.meta.columns) {
          const storage = working.columnsById[col.id]!;
          storage.raw = keepIndices.map((idx) => storage.raw[idx] ?? null);
          if (storage.displayText) {
            storage.displayText = keepIndices.map((idx) => storage.displayText![idx]);
          }
          if (storage.formula) {
            storage.formula = keepIndices.map((idx) => storage.formula![idx]);
          }
        }
        working.rowCount = keepIndices.length;
        working.meta.rowCount = keepIndices.length;
        const nextRowOrigins = keepIndices.map((idx) => rowOriginIndices[idx] ?? idx);
        const finalSummary = buildHumanSummary(
          operationType,
          working,
          targetColumnIds,
          config,
          stats,
        );
        removedRecords.forEach((rec) => {
          rec.stepSummary = finalSummary;
        });
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples,
            issues,
            duplicateGroups,
            candidateDateFormats,
            changedCellKeys,
            summary: finalSummary,
          },
          nextDataset: working,
          nextRowOrigins,
          newlyRemovedRows: removedRecords,
        };
      }
    }

    // 5. Remove Completely Empty Columns
    else if (operationType === 'remove-empty-columns') {
      const emptyColIds = working.meta.columns
        .filter((col) => {
          const raw = working.columnsById[col.id]?.raw ?? [];
          return raw.every((cell) => isBlankCell(cell));
        })
        .map((c) => c.id);

      stats.removedColumnCount = emptyColIds.length;
      stats.affectedCount = emptyColIds.length;
      stats.unchangedCount = working.meta.columns.length - emptyColIds.length;

      for (const colId of emptyColIds) {
        const col = working.meta.columns.find((c) => c.id === colId)!;
        pushSample(0, col, `${col.displayName} (100% empty)`, '(column removed)');
      }

      if (mutate && emptyColIds.length > 0) {
        const removeSet = new Set(emptyColIds);
        working.meta.columns = working.meta.columns
          .filter((c) => !removeSet.has(c.id))
          .map((c, idx) => ({ ...c, position: idx }));
        working.columnOrder = working.meta.columns.map((c) => c.id);
        for (const id of emptyColIds) {
          delete working.columnsById[id];
        }
      }
    }

    // 6. Deduplicate rows with Group inspection & Removed rows tray
    else if (operationType === 'deduplicate') {
      const dedupCfg = config as unknown as DeduplicateConfig;
      duplicateGroups = collectDuplicateGroups(
        working,
        rowOriginIndices,
        colsToProcess,
        dedupCfg.scope,
      );
      const removedCurSet = resolveRemovedRowIndices(duplicateGroups, dedupCfg);
      stats.removedRowCount = removedCurSet.size;
      stats.affectedCount = removedCurSet.size;
      stats.unchangedCount = working.rowCount - removedCurSet.size;

      const sampleCol =
        working.meta.columns.find((c) => c.id === colsToProcess[0]) ??
        working.meta.columns[0];
      if (sampleCol) {
        for (const g of duplicateGroups) {
          for (const curIdx of g.currentRowIndices) {
            if (removedCurSet.has(curIdx)) {
              const origIdx = rowOriginIndices[curIdx] ?? curIdx;
              pushSample(origIdx, sampleCol, g.previewLabel, '(moved to Removed rows)');
            }
          }
        }
      }

      if (mutate) {
        const keepIndices: number[] = [];
        const removedRecords: RemovedRowRecord[] = [];
        const colHeaders: Record<ColumnId, string> = {} as Record<ColumnId, string>;
        for (const c of working.meta.columns) {
          colHeaders[c.id] = c.displayName;
        }
        const summary = buildHumanSummary(
          operationType,
          working,
          targetColumnIds,
          config,
          stats,
        );

        for (let r = 0; r < working.rowCount; r += 1) {
          if (removedCurSet.has(r)) {
            const values: Record<ColumnId, Cell> = {} as Record<ColumnId, Cell>;
            for (const c of working.meta.columns) {
              values[c.id] = working.columnsById[c.id]?.raw[r] ?? null;
            }
            removedRecords.push({
              originalRowIndex: rowOriginIndices[r] ?? r,
              stepId,
              stepSummary: summary,
              reason: 'duplicate',
              values,
              columnHeaders: colHeaders,
            });
          } else {
            keepIndices.push(r);
          }
        }

        for (const col of working.meta.columns) {
          const storage = working.columnsById[col.id]!;
          storage.raw = keepIndices.map((idx) => storage.raw[idx] ?? null);
          if (storage.displayText) {
            storage.displayText = keepIndices.map((idx) => storage.displayText![idx]);
          }
          if (storage.formula) {
            storage.formula = keepIndices.map((idx) => storage.formula![idx]);
          }
        }
        working.rowCount = keepIndices.length;
        working.meta.rowCount = keepIndices.length;
        const nextRowOrigins = keepIndices.map((idx) => rowOriginIndices[idx] ?? idx);
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples,
            issues,
            duplicateGroups,
            candidateDateFormats,
            changedCellKeys,
            summary,
          },
          nextDataset: working,
          nextRowOrigins,
          newlyRemovedRows: removedRecords,
        };
      }
    }

    // 7. Rename Column
    else if (operationType === 'rename-column') {
      const renameCfg = config as unknown as RenameColumnConfig;
      const newName = (renameCfg.newName ?? '').trim();
      const targetId = colsToProcess[0];
      const targetCol = working.meta.columns.find((c) => c.id === targetId);
      if (!targetCol || newName.length === 0) {
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples: [],
            issues: [],
            duplicateGroups: [],
            candidateDateFormats: [],
            changedCellKeys: [],
            summary: 'Provide a non-empty column name.',
            error: 'Column name cannot be empty.',
          },
        };
      }
      const collision = working.meta.columns.some(
        (c) => c.id !== targetCol.id && c.displayName.toLowerCase() === newName.toLowerCase(),
      );
      if (collision) {
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples: [],
            issues: [],
            duplicateGroups: [],
            candidateDateFormats: [],
            changedCellKeys: [],
            summary: 'Column name conflict',
            error: `A column named "${newName}" already exists.`,
          },
        };
      }
      if (targetCol.displayName !== newName) {
        stats.affectedCount = 1;
        pushSample(0, targetCol, targetCol.displayName, newName);
        if (mutate) {
          targetCol.displayName = newName;
        }
      } else {
        stats.unchangedCount = 1;
      }
    }

    // 8. Reorder Columns
    else if (operationType === 'reorder-columns') {
      const reorderCfg = config as unknown as ReorderColumnsConfig;
      const ordered = reorderCfg.orderedColumnIds ?? [];
      const currentOrder = working.meta.columns.map((c) => c.id);
      const validSet = new Set(currentOrder);
      const nextOrder = [
        ...ordered.filter((id) => validSet.has(id)),
        ...currentOrder.filter((id) => !ordered.includes(id)),
      ];
      const changed = nextOrder.some((id, idx) => id !== currentOrder[idx]);
      stats.affectedCount = changed ? nextOrder.length : 0;
      stats.unchangedCount = changed ? 0 : nextOrder.length;
      if (changed && working.meta.columns[0]) {
        pushSample(
          0,
          working.meta.columns[0],
          currentOrder
            .slice(0, 4)
            .map((id) => working.meta.columns.find((c) => c.id === id)?.displayName ?? '')
            .join(', '),
          nextOrder
            .slice(0, 4)
            .map((id) => working.meta.columns.find((c) => c.id === id)?.displayName ?? '')
            .join(', '),
        );
      }
      if (mutate) {
        const colMap = new Map(working.meta.columns.map((c) => [c.id, c]));
        working.meta.columns = nextOrder
          .map((id, idx) => {
            const col = colMap.get(id);
            return col ? { ...col, position: idx } : null;
          })
          .filter((c): c is Column => Boolean(c));
        working.columnOrder = working.meta.columns.map((c) => c.id);
      }
    }

    // 9. Remove Column(s)
    else if (operationType === 'remove-column') {
      if (colsToProcess.length >= working.meta.columns.length) {
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples: [],
            issues: [],
            duplicateGroups: [],
            candidateDateFormats: [],
            changedCellKeys: [],
            summary: 'Cannot remove all columns',
            error: 'At least one column must remain in the dataset.',
          },
        };
      }
      stats.removedColumnCount = colsToProcess.length;
      stats.affectedCount = colsToProcess.length;
      stats.unchangedCount = working.meta.columns.length - colsToProcess.length;
      for (const id of colsToProcess) {
        const col = working.meta.columns.find((c) => c.id === id)!;
        pushSample(0, col, col.displayName, '(column removed)');
      }
      if (mutate) {
        const remSet = new Set(colsToProcess);
        working.meta.columns = working.meta.columns
          .filter((c) => !remSet.has(c.id))
          .map((c, idx) => ({ ...c, position: idx }));
        working.columnOrder = working.meta.columns.map((c) => c.id);
        for (const id of colsToProcess) {
          delete working.columnsById[id];
        }
      }
    }

    // 10. Create Derived Column (strictly declarative rules, zero eval)
    else if (operationType === 'derived-column') {
      const derivedCfg = config as unknown as DerivedColumnConfig;
      const newName = (derivedCfg.newColumnName ?? '').trim();
      if (!newName) {
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples: [],
            issues: [],
            duplicateGroups: [],
            candidateDateFormats: [],
            changedCellKeys: [],
            summary: 'Missing derived column name',
            error: 'Enter a name for the new derived column.',
          },
        };
      }
      const dup = working.meta.columns.some(
        (c) => c.displayName.toLowerCase() === newName.toLowerCase(),
      );
      if (dup) {
        return {
          preview: {
            operationType,
            targetColumnIds,
            stats,
            samples: [],
            issues: [],
            duplicateGroups: [],
            candidateDateFormats: [],
            changedCellKeys: [],
            summary: 'Column name already exists',
            error: `A column named "${newName}" already exists in this table.`,
          },
        };
      }

      const newColId = `${working.meta.id}-derived-${stepId}` as ColumnId;
      const rawValues: Cell[] = new Array<Cell>(working.rowCount);
      const previewCol: Column = {
        id: newColId,
        originalName: newName,
        displayName: newName,
        position: working.meta.columns.length,
        inferredType: 'string',
        confirmedType: null,
        nullCount: 0,
        sampleValues: [],
      };

      for (let r = 0; r < working.rowCount; r += 1) {
        const val = evaluateDerivedRuleCell(working, r, derivedCfg.rule);
        rawValues[r] = val;
        if (!isBlankCell(val)) {
          stats.affectedCount += 1;
        } else {
          stats.unchangedCount += 1;
        }
        const origIdx = rowOriginIndices[r] ?? r;
        changedCellKeys.push(`${origIdx}:${newColId}`);
        pushSample(origIdx, previewCol, '(new column)', cellToDisplayString(val));
      }

      if (mutate) {
        const storage: ColumnStorage = {
          columnId: newColId,
          raw: rawValues,
        };
        const refreshedCol = refreshColumnMetadata(previewCol, storage);
        working.columnsById[newColId] = storage;
        working.meta.columns.push(refreshedCol);
        working.columnOrder.push(newColId);
      }
    }

    // 11. Type Confirmation
    else if (operationType === 'confirm-type') {
      const typeCfg = config as unknown as ConfirmTypeConfig;
      const targetType: ColumnType = typeCfg.targetType;
      for (const colId of colsToProcess) {
        const col = working.meta.columns.find((c) => c.id === colId)!;
        const previousType = col.confirmedType ?? col.inferredType;
        if (previousType !== targetType) {
          stats.affectedCount += 1;
          pushSample(0, col, previousType, targetType);
        } else {
          stats.unchangedCount += 1;
        }
        if (mutate) {
          col.confirmedType = targetType;
        }
      }
    }
  } catch (err) {
    return {
      preview: {
        operationType,
        targetColumnIds,
        stats,
        samples: [],
        issues: [],
        duplicateGroups: [],
        candidateDateFormats: [],
        changedCellKeys: [],
        summary: 'Operation halted safely',
        error: err instanceof Error ? err.message : 'Unexpected cleaning error.',
      },
    };
  }

  const summary = buildHumanSummary(
    operationType,
    working,
    targetColumnIds,
    config,
    stats,
  );

  return {
    preview: {
      operationType,
      targetColumnIds,
      stats,
      samples,
      issues,
      duplicateGroups,
      candidateDateFormats,
      changedCellKeys,
      summary,
    },
    nextDataset: mutate ? working : undefined,
    nextRowOrigins: mutate ? [...rowOriginIndices] : undefined,
  };
}

/**
 * Pure non-destructive pipeline execution from the immutable original dataset
 * up through `pointer` (`0..pointer`). Pointer `-1` yields the original dataset untouched.
 */
export function runCleaningPipeline(
  originalDataset: ColumnarDataset,
  steps: CleaningTransformation[],
  pointer: number,
): DerivedDatasetResult {
  let currentDataset = cloneColumnarDataset(originalDataset);
  let rowOriginIndices = Array.from({ length: originalDataset.rowCount }, (_, i) => i);
  const removedRows: RemovedRowRecord[] = [];
  const rowsRequiringReview: CleaningRowIssue[] = [];
  const changedKeySet = new Set<string>();
  let lastAppliedKeys: string[] = [];
  const stepStatsByStepId: Record<string, CleaningStepStats> = {};

  const activeEnd = Math.min(pointer, steps.length - 1);
  for (let i = 0; i <= activeEnd; i += 1) {
    const step = steps[i]!;
    if (step.status === 'skipped') {
      continue;
    }

    const res = executeStepCore(
      currentDataset,
      rowOriginIndices,
      step.operationType,
      step.targetColumnIds,
      step.config,
      step.id,
      true,
    );

    if (res.nextDataset) {
      currentDataset = res.nextDataset;
    }
    if (res.nextRowOrigins) {
      rowOriginIndices = res.nextRowOrigins;
    }
    if (res.newlyRemovedRows && res.newlyRemovedRows.length > 0) {
      removedRows.push(...res.newlyRemovedRows);
    }
    if (res.preview.issues.length > 0) {
      rowsRequiringReview.push(...res.preview.issues);
    }
    for (const k of res.preview.changedCellKeys) {
      changedKeySet.add(k);
    }
    if (i === activeEnd) {
      lastAppliedKeys = res.preview.changedCellKeys;
    }
    stepStatsByStepId[step.id] = res.preview.stats;
  }

  return {
    dataset: currentDataset,
    rowOriginIndices,
    removedRows,
    rowsRequiringReview,
    changedCellKeys: Array.from(changedKeySet),
    lastAppliedCellKeys: lastAppliedKeys,
    stepStatsByStepId,
  };
}

export function previewCleaningOperation(
  currentDataset: ColumnarDataset,
  rowOriginIndices: number[],
  operationType: CleaningOperationType,
  targetColumnIds: ColumnId[],
  config: Record<string, unknown>,
): CleaningPreviewResult {
  return executeStepCore(
    currentDataset,
    rowOriginIndices,
    operationType,
    targetColumnIds,
    config,
    'preview',
    false,
  ).preview;
}

/**
 * Generates deterministic, explainable "Suggested fixes" for Guided mode.
 * Nothing is applied automatically; clicking a suggestion opens the matching operation pre-configured.
 */
export function suggestCleaningFixes(dataset: ColumnarDataset): SuggestedFix[] {
  const suggestions: SuggestedFix[] = [];
  const PLACEHOLDER_SET = new Set(['null', 'n/a', 'na', 'none', '-', '--', 'nil']);

  for (const col of dataset.meta.columns) {
    const raw = dataset.columnsById[col.id]?.raw ?? [];
    let trimCount = 0;
    let collapseCount = 0;
    let placeholderCount = 0;
    let leadingZeroCount = 0;

    for (let r = 0; r < raw.length; r += 1) {
      const cell = raw[r];
      if (typeof cell !== 'string') {
        continue;
      }
      if (cell !== cell.trim()) {
        trimCount += 1;
      }
      if (/ {2,}|\t/.test(cell.trim())) {
        collapseCount += 1;
      }
      if (PLACEHOLDER_SET.has(cell.trim().toLowerCase())) {
        placeholderCount += 1;
      }
      if (/^0\d+$/.test(cell.trim())) {
        leadingZeroCount += 1;
      }
    }

    if (trimCount > 0) {
      suggestions.push({
        id: `sug-trim-${col.id}`,
        title: `${trimCount.toLocaleString()} cell${trimCount === 1 ? '' : 's'} have leading or trailing spaces in ${col.displayName}`,
        detail: 'Trim surrounding whitespace so keys match cleanly.',
        operationType: 'trim',
        targetColumnIds: [col.id],
        config: { mode: 'both' },
      });
    }

    if (collapseCount > 0) {
      suggestions.push({
        id: `sug-collapse-${col.id}`,
        title: `${collapseCount.toLocaleString()} value${collapseCount === 1 ? '' : 's'} have repeated internal spaces in ${col.displayName}`,
        detail: 'Collapse multiple spaces into a single space.',
        operationType: 'collapse-whitespace',
        targetColumnIds: [col.id],
        config: { collapseNewlines: false },
      });
    }

    if (placeholderCount > 0) {
      suggestions.push({
        id: `sug-placeholder-${col.id}`,
        title: `${placeholderCount.toLocaleString()} placeholder token${placeholderCount === 1 ? '' : 's'} (e.g. N/A, NULL, -) in ${col.displayName}`,
        detail: 'Normalize sentinel placeholders into true empty cells.',
        operationType: 'normalize-placeholders',
        targetColumnIds: [col.id],
        config: {
          tokens: ['NULL', 'N/A', 'NONE', '-', '--'],
          caseSensitive: false,
          action: 'to-empty',
        },
      });
    }

    if (leadingZeroCount > 0 && col.confirmedType !== 'identifier') {
      suggestions.push({
        id: `sug-id-${col.id}`,
        title: `Confirm "${col.displayName}" as identifier (${leadingZeroCount.toLocaleString()} leading-zero values)`,
        detail: 'Protects leading zeros from being interpreted as integers.',
        operationType: 'confirm-type',
        targetColumnIds: [col.id],
        config: { targetType: 'identifier' },
      });
    }

    const dateFormats = scanCandidateDateFormats(raw);
    if (dateFormats.length > 1) {
      suggestions.push({
        id: `sug-date-${col.id}`,
        title: `${dateFormats.length} mixed date formats detected in ${col.displayName}`,
        detail: 'Standardize dates to YYYY-MM-DD while flagging ambiguous slash dates.',
        operationType: 'standardize-date',
        targetColumnIds: [col.id],
        config: { sourceFormat: 'auto-strict', targetFormat: 'YYYY-MM-DD' },
      });
    }
  }

  // Exact duplicate check
  const dupGroups = collectDuplicateGroups(
    dataset,
    Array.from({ length: dataset.rowCount }, (_, i) => i),
    [],
    'all-columns',
  );
  if (dupGroups.length > 0) {
    suggestions.push({
      id: 'sug-dedup-exact',
      title: `${dupGroups.length} duplicate row group${dupGroups.length === 1 ? '' : 's'} detected`,
      detail: 'Inspect duplicate groups and move redundant copies to the Removed rows tray.',
      operationType: 'deduplicate',
      targetColumnIds: dataset.meta.columns.slice(0, 1).map((c) => c.id),
      config: { scope: 'all-columns', resolution: 'keep-first' },
    });
  }

  // Completely blank rows check
  let blankRows = 0;
  for (let r = 0; r < dataset.rowCount; r += 1) {
    if (
      dataset.meta.columns.every((c) =>
        isBlankCell(dataset.columnsById[c.id]?.raw[r] ?? null),
      )
    ) {
      blankRows += 1;
    }
  }
  if (blankRows > 0) {
    suggestions.push({
      id: 'sug-blank-rows',
      title: `${blankRows} completely blank row${blankRows === 1 ? '' : 's'} found`,
      detail: 'Remove trailing or mid-sheet blank rows cleanly.',
      operationType: 'remove-blank-rows',
      targetColumnIds: [],
      config: {},
    });
  }

  return suggestions.slice(0, 8);
}
