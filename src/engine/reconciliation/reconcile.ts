import type { ColumnId } from '../types';
import type { ColumnarDataset } from '../import/types';
import {
  cellToDisplayString,
  evaluateColumnComparison,
  formatCompositeKeyForDisplay,
  normalizeKeyPartValue,
  serializeCompositeKey,
} from './normalize';
import {
  ALVEIL_SOFTWARE_VERSION,
  type AmbiguousGroupRecord,
  type DuplicateGroupRecord,
  type FieldDiscrepancy,
  type KeyPartConfig,
  type ReconciliationConfig,
  type ReconciliationResultRow,
  type ReconciliationRun,
  type RecordDisposition,
  type SideAccountingSummary,
  type SideRowDetail,
} from './types';

export interface ReconcileProgressPayload {
  stage: 'indexing-a' | 'indexing-b' | 'comparing' | 'finalizing';
  processed: number;
  total: number;
  percent: number;
}

export class ReconciliationIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReconciliationIntegrityError';
  }
}

export interface ReconcileExecutionOptions {
  leftDataset: ColumnarDataset;
  rightDataset: ColumnarDataset;
  leftRowOriginIndices?: number[];
  rightRowOriginIndices?: number[];
  config: ReconciliationConfig;
  runId?: string;
  onProgress?: (progress: ReconcileProgressPayload) => void;
  shouldAbort?: () => boolean;
}

function buildRowPreview(
  dataset: ColumnarDataset,
  rowIndex: number,
  maxCols = 4,
): Record<string, string> {
  const preview: Record<string, string> = {};
  const cols = dataset.meta.columns.slice(0, maxCols);
  for (const col of cols) {
    const storage = dataset.columnsById[col.id];
    const cell = storage?.raw[rowIndex] ?? null;
    const disp = storage?.displayText?.[rowIndex];
    preview[col.displayName] = cellToDisplayString(cell, disp) || '—';
  }
  return preview;
}

function extractPrimaryDisplay(
  dataset: ColumnarDataset,
  rowIndex: number,
  keyParts: KeyPartConfig[],
  side: 'A' | 'B',
  firstComparisonColId?: ColumnId,
): string {
  const targetColId =
    firstComparisonColId ??
    dataset.meta.columns.find(
      (c) =>
        !keyParts.some((k) =>
          side === 'A' ? k.leftColumnId === c.id : k.rightColumnId === c.id,
        ),
    )?.id ??
    dataset.meta.columns[0]?.id;

  if (!targetColId) {
    return '—';
  }
  const storage = dataset.columnsById[targetColId];
  const str = cellToDisplayString(
    storage?.raw[rowIndex] ?? null,
    storage?.displayText?.[rowIndex],
  );
  return str || '—';
}

export function assertAccountingInvariant(
  dispositionsA: RecordDisposition[],
  expectedA: number,
  dispositionsB: RecordDisposition[],
  expectedB: number,
  summaryA: SideAccountingSummary,
  summaryB: SideAccountingSummary,
): void {
  const sumA =
    summaryA.matches +
    summaryA.different +
    summaryA.onlyInSide +
    summaryA.duplicates +
    summaryA.ambiguous +
    summaryA.missingKey +
    summaryA.invalidKey;

  const sumB =
    summaryB.matches +
    summaryB.different +
    summaryB.onlyInSide +
    summaryB.duplicates +
    summaryB.ambiguous +
    summaryB.missingKey +
    summaryB.invalidKey;

  if (dispositionsA.length !== expectedA || sumA !== expectedA) {
    throw new ReconciliationIntegrityError(
      `Integrity check failed for File A: expected ${expectedA} record dispositions, accounted for ${sumA} (array ${dispositionsA.length}).`,
    );
  }
  if (dispositionsB.length !== expectedB || sumB !== expectedB) {
    throw new ReconciliationIntegrityError(
      `Integrity check failed for File B: expected ${expectedB} record dispositions, accounted for ${sumB} (array ${dispositionsB.length}).`,
    );
  }
}

/**
 * Executes the exact 7-step deterministic reconciliation algorithm over two ColumnarDatasets.
 * Uses only pure transformations with explicit accounting invariants and zero arbitrary tie-breaking.
 */
export function runDeterministicReconciliation(
  options: ReconcileExecutionOptions,
): ReconciliationRun {
  const startedAt = Date.now();
  const {
    leftDataset,
    rightDataset,
    leftRowOriginIndices,
    rightRowOriginIndices,
    config,
    onProgress,
    shouldAbort,
  } = options;

  if (config.keyParts.length === 0) {
    throw new Error('Select at least one ID column pair before running comparison.');
  }

  const leftOrigin = (r: number) => (leftRowOriginIndices?.[r] ?? r) + 1;
  const rightOrigin = (r: number) => (rightRowOriginIndices?.[r] ?? r) + 1;

  const keySummaryLabel = config.keyParts
    .map((k) =>
      k.leftColumnName === k.rightColumnName
        ? k.leftColumnName
        : `${k.leftColumnName} / ${k.rightColumnName}`,
    )
    .join(' + ');

  const totalRowsBoth = Math.max(1, leftDataset.rowCount + rightDataset.rowCount);
  const progressChunk = 4000;

  // Step 1 & 2 & 3: Compute normalized key parts, exclude MISSING_KEY / INVALID_KEY, serialize collision-safely
  const mapA = new Map<string, number[]>();
  const mapB = new Map<string, number[]>();
  const displayKeyBySerialized = new Map<string, string>();
  const allSerializedKeys: string[] = [];

  const dispositionsA: RecordDisposition[] = new Array<RecordDisposition>(leftDataset.rowCount);
  const dispositionsB: RecordDisposition[] = new Array<RecordDisposition>(rightDataset.rowCount);

  const summaryA: SideAccountingSummary = {
    totalInputRows: leftDataset.rowCount,
    matches: 0,
    different: 0,
    onlyInSide: 0,
    duplicates: 0,
    ambiguous: 0,
    missingKey: 0,
    invalidKey: 0,
  };

  const summaryB: SideAccountingSummary = {
    totalInputRows: rightDataset.rowCount,
    matches: 0,
    different: 0,
    onlyInSide: 0,
    duplicates: 0,
    ambiguous: 0,
    missingKey: 0,
    invalidKey: 0,
  };

  const results: ReconciliationResultRow[] = [];
  const duplicateGroups: DuplicateGroupRecord[] = [];
  const ambiguousGroups: AmbiguousGroupRecord[] = [];
  const warnings: string[] = [];

  if (leftDataset.rowCount === 0 || rightDataset.rowCount === 0) {
    warnings.push(
      leftDataset.rowCount === 0 && rightDataset.rowCount === 0
        ? 'Both selected files contain zero rows.'
        : leftDataset.rowCount === 0
          ? 'File A contains zero rows; all valid records in File B are classified Only in file B.'
          : 'File B contains zero rows; all valid records in File A are classified Only in file A.',
    );
  }

  // Index File A
  for (let r = 0; r < leftDataset.rowCount; r += 1) {
    if (shouldAbort?.()) {
      throw new Error('Reconciliation cancelled');
    }
    const parts: string[] = new Array<string>(config.keyParts.length);
    let invalidReason: 'MISSING_KEY' | 'INVALID_KEY' | null = null;
    let invalidDetail = '';
    let failingColName = '';

    for (let k = 0; k < config.keyParts.length; k += 1) {
      const partCfg = config.keyParts[k]!;
      const col = leftDataset.columnsById[partCfg.leftColumnId];
      const cell = col?.raw[r] ?? null;
      const norm = normalizeKeyPartValue(cell, partCfg.normalisation);
      if (!norm.ok) {
        invalidReason = norm.reason ?? 'INVALID_KEY';
        invalidDetail = norm.detail ?? 'Invalid ID value.';
        failingColName = partCfg.leftColumnName;
        break;
      }
      parts[k] = norm.value;
    }

    const originRow = leftOrigin(r);

    if (invalidReason !== null) {
      if (invalidReason === 'MISSING_KEY') {
        summaryA.missingKey += 1;
      } else {
        summaryA.invalidKey += 1;
      }
      const disp: RecordDisposition = {
        side: 'A',
        rowIndex: r,
        originalRowNumber: originRow,
        disposition: invalidReason,
        displayCategory: 'missing-key',
        serializedKey: null,
        displayKey: null,
        reasonCode: invalidReason,
        reasonText: `${failingColName}: ${invalidDetail} Excluded from matching and accounted as ${invalidReason === 'MISSING_KEY' ? 'Missing ID' : 'Invalid ID'}.`,
      };
      dispositionsA[r] = disp;
      results.push({
        id: `missing-a-${r}`,
        category: 'missing-key',
        dispositionCode: invalidReason,
        serializedKey: null,
        displayKey: '(blank)',
        primaryColumnLabel: failingColName || keySummaryLabel,
        leftValuePreview: extractPrimaryDisplay(leftDataset, r, config.keyParts, 'A'),
        rightValuePreview: '—',
        leftRowNumbers: [originRow],
        rightRowNumbers: [],
        discrepancies: [],
        reasonText: disp.reasonText,
        allMatchedValues: [],
      });
    } else {
      const serialized = serializeCompositeKey(parts);
      if (!displayKeyBySerialized.has(serialized)) {
        displayKeyBySerialized.set(serialized, formatCompositeKeyForDisplay(parts));
        allSerializedKeys.push(serialized);
      }
      const list = mapA.get(serialized);
      if (list) {
        list.push(r);
      } else {
        mapA.set(serialized, [r]);
      }
    }

    if (onProgress && (r + 1) % progressChunk === 0) {
      onProgress({
        stage: 'indexing-a',
        processed: r + 1,
        total: leftDataset.rowCount,
        percent: Math.round(((r + 1) / totalRowsBoth) * 40),
      });
    }
  }

  // Index File B
  for (let r = 0; r < rightDataset.rowCount; r += 1) {
    if (shouldAbort?.()) {
      throw new Error('Reconciliation cancelled');
    }
    const parts: string[] = new Array<string>(config.keyParts.length);
    let invalidReason: 'MISSING_KEY' | 'INVALID_KEY' | null = null;
    let invalidDetail = '';
    let failingColName = '';

    for (let k = 0; k < config.keyParts.length; k += 1) {
      const partCfg = config.keyParts[k]!;
      const col = rightDataset.columnsById[partCfg.rightColumnId];
      const cell = col?.raw[r] ?? null;
      const norm = normalizeKeyPartValue(cell, partCfg.normalisation);
      if (!norm.ok) {
        invalidReason = norm.reason ?? 'INVALID_KEY';
        invalidDetail = norm.detail ?? 'Invalid ID value.';
        failingColName = partCfg.rightColumnName;
        break;
      }
      parts[k] = norm.value;
    }

    const originRow = rightOrigin(r);

    if (invalidReason !== null) {
      if (invalidReason === 'MISSING_KEY') {
        summaryB.missingKey += 1;
      } else {
        summaryB.invalidKey += 1;
      }
      const disp: RecordDisposition = {
        side: 'B',
        rowIndex: r,
        originalRowNumber: originRow,
        disposition: invalidReason,
        displayCategory: 'missing-key',
        serializedKey: null,
        displayKey: null,
        reasonCode: invalidReason,
        reasonText: `${failingColName}: ${invalidDetail} Excluded from matching and accounted as ${invalidReason === 'MISSING_KEY' ? 'Missing ID' : 'Invalid ID'}.`,
      };
      dispositionsB[r] = disp;
      results.push({
        id: `missing-b-${r}`,
        category: 'missing-key',
        dispositionCode: invalidReason,
        serializedKey: null,
        displayKey: '(blank)',
        primaryColumnLabel: failingColName || keySummaryLabel,
        leftValuePreview: '—',
        rightValuePreview: extractPrimaryDisplay(rightDataset, r, config.keyParts, 'B'),
        leftRowNumbers: [],
        rightRowNumbers: [originRow],
        discrepancies: [],
        reasonText: disp.reasonText,
        allMatchedValues: [],
      });
    } else {
      const serialized = serializeCompositeKey(parts);
      if (!displayKeyBySerialized.has(serialized)) {
        displayKeyBySerialized.set(serialized, formatCompositeKeyForDisplay(parts));
        allSerializedKeys.push(serialized);
      }
      const list = mapB.get(serialized);
      if (list) {
        list.push(r);
      } else {
        mapB.set(serialized, [r]);
      }
    }

    if (onProgress && (r + 1) % progressChunk === 0) {
      onProgress({
        stage: 'indexing-b',
        processed: r + 1,
        total: rightDataset.rowCount,
        percent: Math.round(((leftDataset.rowCount + r + 1) / totalRowsBoth) * 40),
      });
    }
  }

  let matchedPairCount = 0;
  let exactMatchCount = 0;
  let differencePairCount = 0;
  let differenceFieldCount = 0;
  let duplicateRowCount = 0;
  let ambiguousRowCount = 0;

  const firstComp = config.comparisons[0];
  const totalKeys = Math.max(1, allSerializedKeys.length);

  // Step 4: Evaluate each distinct serialized key
  for (let ki = 0; ki < allSerializedKeys.length; ki += 1) {
    if (shouldAbort?.()) {
      throw new Error('Reconciliation cancelled');
    }

    const serializedKey = allSerializedKeys[ki]!;
    const displayKey = displayKeyBySerialized.get(serializedKey) ?? '';
    const rowsA = mapA.get(serializedKey) ?? [];
    const rowsB = mapB.get(serializedKey) ?? [];
    const countA = rowsA.length;
    const countB = rowsB.length;

    // Report intra-file duplicate groups regardless of whether key appears on other side
    let sideADupGroup: DuplicateGroupRecord | undefined;
    let sideBDupGroup: DuplicateGroupRecord | undefined;

    if (countA > 1) {
      const groupRows: SideRowDetail[] = rowsA.map((idx) => ({
        side: 'A',
        rowIndex: idx,
        originalRowNumber: leftOrigin(idx),
        keyDisplay: displayKey,
        previewValues: buildRowPreview(leftDataset, idx),
      }));
      sideADupGroup = {
        id: `dup-a-${ki}`,
        side: 'A',
        serializedKey,
        displayKey,
        groupSize: countA,
        originalRowNumbers: groupRows.map((g) => g.originalRowNumber),
        rows: groupRows,
      };
      duplicateGroups.push(sideADupGroup);
      duplicateRowCount += countA;
    }

    if (countB > 1) {
      const groupRows: SideRowDetail[] = rowsB.map((idx) => ({
        side: 'B',
        rowIndex: idx,
        originalRowNumber: rightOrigin(idx),
        keyDisplay: displayKey,
        previewValues: buildRowPreview(rightDataset, idx),
      }));
      sideBDupGroup = {
        id: `dup-b-${ki}`,
        side: 'B',
        serializedKey,
        displayKey,
        groupSize: countB,
        originalRowNumbers: groupRows.map((g) => g.originalRowNumber),
        rows: groupRows,
      };
      duplicateGroups.push(sideBDupGroup);
      duplicateRowCount += countB;
    }

    // Case 4a: Unique 1:1 pair
    if (countA === 1 && countB === 1) {
      const rowA = rowsA[0]!;
      const rowB = rowsB[0]!;
      const originA = leftOrigin(rowA);
      const originB = rightOrigin(rowB);
      matchedPairCount += 1;

      const discrepancies: FieldDiscrepancy[] = [];
      const allMatchedValues: Array<{
        label: string;
        leftValue: string;
        rightValue: string;
      }> = [];

      for (const comp of config.comparisons) {
        const storA = leftDataset.columnsById[comp.leftColumnId];
        const storB = rightDataset.columnsById[comp.rightColumnId];
        const cellA = storA?.raw[rowA] ?? null;
        const cellB = storB?.raw[rowB] ?? null;
        const dispA = storA?.displayText?.[rowA];
        const dispB = storB?.displayText?.[rowB];

        const label =
          comp.leftColumnName === comp.rightColumnName
            ? comp.leftColumnName
            : `${comp.leftColumnName} / ${comp.rightColumnName}`;

        allMatchedValues.push({
          label,
          leftValue: cellToDisplayString(cellA, dispA) || '—',
          rightValue: cellToDisplayString(cellB, dispB) || '—',
        });

        const diff = evaluateColumnComparison({
          rule: comp,
          leftCell: cellA,
          rightCell: cellB,
          leftDisplayText: dispA,
          rightDisplayText: dispB,
          keySummaryLabel,
        });
        if (diff) {
          discrepancies.push(diff);
        }
      }

      if (discrepancies.length === 0) {
        exactMatchCount += 1;
        summaryA.matches += 1;
        summaryB.matches += 1;
        const reasonText =
          config.comparisons.length > 0
            ? `Matched on ${keySummaryLabel}. All ${config.comparisons.length} compared column${config.comparisons.length === 1 ? '' : 's'} agree.`
            : `Matched on ${keySummaryLabel}.`;

        dispositionsA[rowA] = {
          side: 'A',
          rowIndex: rowA,
          originalRowNumber: originA,
          disposition: 'EXACT_MATCH',
          displayCategory: 'match',
          serializedKey,
          displayKey,
          reasonCode: 'EXACT_MATCH',
          reasonText,
        };
        dispositionsB[rowB] = {
          side: 'B',
          rowIndex: rowB,
          originalRowNumber: originB,
          disposition: 'EXACT_MATCH',
          displayCategory: 'match',
          serializedKey,
          displayKey,
          reasonCode: 'EXACT_MATCH',
          reasonText,
        };

        results.push({
          id: `match-${ki}`,
          category: 'match',
          dispositionCode: 'EXACT_MATCH',
          serializedKey,
          displayKey,
          primaryColumnLabel:
            allMatchedValues[0]?.label ?? keySummaryLabel,
          leftValuePreview:
            allMatchedValues[0]?.leftValue ??
            extractPrimaryDisplay(leftDataset, rowA, config.keyParts, 'A', firstComp?.leftColumnId),
          rightValuePreview:
            allMatchedValues[0]?.rightValue ??
            extractPrimaryDisplay(rightDataset, rowB, config.keyParts, 'B', firstComp?.rightColumnId),
          leftRowNumbers: [originA],
          rightRowNumbers: [originB],
          discrepancies: [],
          reasonText,
          allMatchedValues,
        });
      } else {
        differencePairCount += 1;
        differenceFieldCount += discrepancies.length;
        summaryA.different += 1;
        summaryB.different += 1;
        const firstDiff = discrepancies[0]!;

        dispositionsA[rowA] = {
          side: 'A',
          rowIndex: rowA,
          originalRowNumber: originA,
          disposition: 'MATCHED_WITH_DIFFERENCES',
          displayCategory: 'differs',
          serializedKey,
          displayKey,
          reasonCode: 'MATCHED_WITH_DIFFERENCES',
          reasonText: firstDiff.reasonText,
        };
        dispositionsB[rowB] = {
          side: 'B',
          rowIndex: rowB,
          originalRowNumber: originB,
          disposition: 'MATCHED_WITH_DIFFERENCES',
          displayCategory: 'differs',
          serializedKey,
          displayKey,
          reasonCode: 'MATCHED_WITH_DIFFERENCES',
          reasonText: firstDiff.reasonText,
        };

        results.push({
          id: `diff-${ki}`,
          category: 'differs',
          dispositionCode: 'MATCHED_WITH_DIFFERENCES',
          serializedKey,
          displayKey,
          primaryColumnLabel:
            discrepancies.length > 1
              ? `${firstDiff.columnLabel} (+${discrepancies.length - 1})`
              : firstDiff.columnLabel,
          leftValuePreview: firstDiff.leftRawDisplay,
          rightValuePreview: firstDiff.rightRawDisplay,
          leftRowNumbers: [originA],
          rightRowNumbers: [originB],
          discrepancies,
          reasonText:
            discrepancies.length === 1
              ? firstDiff.reasonText
              : `${firstDiff.reasonText} (${discrepancies.length} fields differ total.)`,
          allMatchedValues,
        });
      }
    } else if (countA >= 1 && countB >= 1 && (countA > 1 || countB > 1)) {
      // Case 4b: AMBIGUOUS many-to-many / multi-hit group — never join arbitrarily
      const leftRowsDetail: SideRowDetail[] = rowsA.map((idx) => ({
        side: 'A',
        rowIndex: idx,
        originalRowNumber: leftOrigin(idx),
        keyDisplay: displayKey,
        previewValues: buildRowPreview(leftDataset, idx),
      }));
      const rightRowsDetail: SideRowDetail[] = rowsB.map((idx) => ({
        side: 'B',
        rowIndex: idx,
        originalRowNumber: rightOrigin(idx),
        keyDisplay: displayKey,
        previewValues: buildRowPreview(rightDataset, idx),
      }));

      const reasonText = `ID "${displayKey}" appears ${countA} time${countA === 1 ? '' : 's'} in File A and ${countB} time${countB === 1 ? '' : 's'} in File B. Automatic matching was skipped to avoid guessing or creating a many-to-many join.`;

      const ambGroup: AmbiguousGroupRecord = {
        id: `amb-${ki}`,
        serializedKey,
        displayKey,
        leftCount: countA,
        rightCount: countB,
        leftRows: leftRowsDetail,
        rightRows: rightRowsDetail,
        reasonText,
      };
      ambiguousGroups.push(ambGroup);
      ambiguousRowCount += countA + countB;

      for (const rowA of rowsA) {
        summaryA.ambiguous += 1;
        dispositionsA[rowA] = {
          side: 'A',
          rowIndex: rowA,
          originalRowNumber: leftOrigin(rowA),
          disposition: 'AMBIGUOUS',
          displayCategory: 'ambiguous',
          serializedKey,
          displayKey,
          reasonCode: 'AMBIGUOUS_MULTI_KEY',
          reasonText,
        };
      }
      for (const rowB of rowsB) {
        summaryB.ambiguous += 1;
        dispositionsB[rowB] = {
          side: 'B',
          rowIndex: rowB,
          originalRowNumber: rightOrigin(rowB),
          disposition: 'AMBIGUOUS',
          displayCategory: 'ambiguous',
          serializedKey,
          displayKey,
          reasonCode: 'AMBIGUOUS_MULTI_KEY',
          reasonText,
        };
      }

      results.push({
        id: `amb-row-${ki}`,
        category: 'ambiguous',
        dispositionCode: 'AMBIGUOUS',
        serializedKey,
        displayKey,
        primaryColumnLabel: keySummaryLabel,
        leftValuePreview: `${countA} record${countA === 1 ? '' : 's'}`,
        rightValuePreview: `${countB} record${countB === 1 ? '' : 's'}`,
        leftRowNumbers: leftRowsDetail.map((d) => d.originalRowNumber),
        rightRowNumbers: rightRowsDetail.map((d) => d.originalRowNumber),
        discrepancies: [],
        ambiguousGroup: ambGroup,
        reasonText,
        allMatchedValues: [],
      });
    } else if (countA === 1 && countB === 0) {
      // Case 4c: Unique ONLY_IN_A
      const rowA = rowsA[0]!;
      const originA = leftOrigin(rowA);
      summaryA.onlyInSide += 1;
      const reasonText = `ID "${displayKey}" appears in File A (row ${originA}) with no matching ID in File B.`;

      dispositionsA[rowA] = {
        side: 'A',
        rowIndex: rowA,
        originalRowNumber: originA,
        disposition: 'ONLY_IN_A',
        displayCategory: 'only-in-A',
        serializedKey,
        displayKey,
        reasonCode: 'ONLY_IN_A',
        reasonText,
      };

      results.push({
        id: `only-a-${ki}`,
        category: 'only-in-A',
        dispositionCode: 'ONLY_IN_A',
        serializedKey,
        displayKey,
        primaryColumnLabel:
          firstComp?.leftColumnName ?? keySummaryLabel,
        leftValuePreview: extractPrimaryDisplay(
          leftDataset,
          rowA,
          config.keyParts,
          'A',
          firstComp?.leftColumnId,
        ),
        rightValuePreview: '—',
        leftRowNumbers: [originA],
        rightRowNumbers: [],
        discrepancies: [],
        reasonText,
        allMatchedValues: [],
      });
    } else if (countB === 1 && countA === 0) {
      // Case 4d: Unique ONLY_IN_B
      const rowB = rowsB[0]!;
      const originB = rightOrigin(rowB);
      summaryB.onlyInSide += 1;
      const reasonText = `ID "${displayKey}" appears in File B (row ${originB}) with no matching ID in File A.`;

      dispositionsB[rowB] = {
        side: 'B',
        rowIndex: rowB,
        originalRowNumber: originB,
        disposition: 'ONLY_IN_B',
        displayCategory: 'only-in-B',
        serializedKey,
        displayKey,
        reasonCode: 'ONLY_IN_B',
        reasonText,
      };

      results.push({
        id: `only-b-${ki}`,
        category: 'only-in-B',
        dispositionCode: 'ONLY_IN_B',
        serializedKey,
        displayKey,
        primaryColumnLabel:
          firstComp?.rightColumnName ?? keySummaryLabel,
        leftValuePreview: '—',
        rightValuePreview: extractPrimaryDisplay(
          rightDataset,
          rowB,
          config.keyParts,
          'B',
          firstComp?.rightColumnId,
        ),
        leftRowNumbers: [],
        rightRowNumbers: [originB],
        discrepancies: [],
        reasonText,
        allMatchedValues: [],
      });
    } else if (countA > 1 && countB === 0 && sideADupGroup) {
      // Case 4e: Duplicate group only in File A
      const reasonText = `ID "${displayKey}" occurs ${countA} times inside File A (rows ${sideADupGroup.originalRowNumbers.join(', ')}) and is absent from File B.`;
      for (const rowA of rowsA) {
        summaryA.duplicates += 1;
        dispositionsA[rowA] = {
          side: 'A',
          rowIndex: rowA,
          originalRowNumber: leftOrigin(rowA),
          disposition: 'DUPLICATE',
          displayCategory: 'duplicate',
          serializedKey,
          displayKey,
          reasonCode: 'DUPLICATE_IN_A',
          reasonText,
        };
      }
      results.push({
        id: `dup-only-a-${ki}`,
        category: 'duplicate',
        dispositionCode: 'DUPLICATE',
        serializedKey,
        displayKey,
        primaryColumnLabel: keySummaryLabel,
        leftValuePreview: `${countA} records in A`,
        rightValuePreview: '—',
        leftRowNumbers: sideADupGroup.originalRowNumbers,
        rightRowNumbers: [],
        discrepancies: [],
        duplicateGroup: sideADupGroup,
        reasonText,
        allMatchedValues: [],
      });
    } else if (countB > 1 && countA === 0 && sideBDupGroup) {
      // Case 4f: Duplicate group only in File B
      const reasonText = `ID "${displayKey}" occurs ${countB} times inside File B (rows ${sideBDupGroup.originalRowNumbers.join(', ')}) and is absent from File A.`;
      for (const rowB of rowsB) {
        summaryB.duplicates += 1;
        dispositionsB[rowB] = {
          side: 'B',
          rowIndex: rowB,
          originalRowNumber: rightOrigin(rowB),
          disposition: 'DUPLICATE',
          displayCategory: 'duplicate',
          serializedKey,
          displayKey,
          reasonCode: 'DUPLICATE_IN_B',
          reasonText,
        };
      }
      results.push({
        id: `dup-only-b-${ki}`,
        category: 'duplicate',
        dispositionCode: 'DUPLICATE',
        serializedKey,
        displayKey,
        primaryColumnLabel: keySummaryLabel,
        leftValuePreview: '—',
        rightValuePreview: `${countB} records in B`,
        leftRowNumbers: [],
        rightRowNumbers: sideBDupGroup.originalRowNumbers,
        discrepancies: [],
        duplicateGroup: sideBDupGroup,
        reasonText,
        allMatchedValues: [],
      });
    }

    if (onProgress && (ki + 1) % progressChunk === 0) {
      onProgress({
        stage: 'comparing',
        processed: ki + 1,
        total: totalKeys,
        percent: 40 + Math.round(((ki + 1) / totalKeys) * 55),
      });
    }
  }

  onProgress?.({
    stage: 'finalizing',
    processed: totalKeys,
    total: totalKeys,
    percent: 98,
  });

  // Step 5: Strict accounting invariant assertion
  assertAccountingInvariant(
    dispositionsA,
    leftDataset.rowCount,
    dispositionsB,
    rightDataset.rowCount,
    summaryA,
    summaryB,
  );

  // Step 7: Denominator-explicit match rate statement
  const excludedFromUniqueA =
    summaryA.missingKey + summaryA.invalidKey + summaryA.duplicates + summaryA.ambiguous;
  const pctOfAllA =
    leftDataset.rowCount > 0
      ? ((matchedPairCount / leftDataset.rowCount) * 100).toFixed(1)
      : '0.0';
  const explicitRateStatement =
    leftDataset.rowCount > 0
      ? `${pctOfAllA}% of File A records paired uniquely (${matchedPairCount.toLocaleString()} of ${leftDataset.rowCount.toLocaleString()} total; ${excludedFromUniqueA.toLocaleString()} excluded from unique pairing due to missing/invalid IDs, duplicates, or ambiguity).`
      : 'File A has 0 records; no match rate computed.';

  const completedAt = Date.now();
  const durationMs = Math.max(1, completedAt - startedAt);

  onProgress?.({
    stage: 'finalizing',
    processed: totalKeys,
    total: totalKeys,
    percent: 100,
  });

  return {
    id: options.runId ?? `run-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
    startedAt,
    completedAt,
    durationMs,
    softwareVersion: ALVEIL_SOFTWARE_VERSION,
    config,
    summary: {
      left: summaryA,
      right: summaryB,
      matchedPairCount,
      exactMatchCount,
      differencePairCount,
      differenceFieldCount,
      onlyInACount: summaryA.onlyInSide,
      onlyInBCount: summaryB.onlyInSide,
      duplicateGroupCount: duplicateGroups.length,
      duplicateRowCount,
      ambiguousGroupCount: ambiguousGroups.length,
      ambiguousRowCount,
      missingOrInvalidCount:
        summaryA.missingKey +
        summaryA.invalidKey +
        summaryB.missingKey +
        summaryB.invalidKey,
      explicitRateStatement,
    },
    dispositionsA,
    dispositionsB,
    results,
    duplicateGroups,
    ambiguousGroups,
    warnings,
  };
}
