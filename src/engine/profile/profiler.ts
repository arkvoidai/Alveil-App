import type { ColumnId } from '../types';
import type { ColumnProfile, ColumnStorage } from '../import/types';
import { inferColumnTypeFromValues } from '../import/warnings';

function parseComparableNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[$€£¥₹,\s]/g, '').replace(/(?:USD|EUR|GBP|INR|JPY)$/i, '');
    if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

/**
 * Computes a complete column profile cleanly inside a Web Worker or unit test.
 */
export function profileColumnStorage(
  datasetId: string,
  columnId: ColumnId,
  storage: ColumnStorage,
  onProgress?: (percent: number, processedRows: number) => void,
): ColumnProfile {
  const { raw, displayText, formula } = storage;
  const totalRows = raw.length;
  const inferred = inferColumnTypeFromValues(raw);

  const freqMap = new Map<string, number>();
  let nullCount = 0;
  let formulaCount = 0;

  let minStr: string | null = null;
  let maxStr: string | null = null;
  let minNum: number | null = null;
  let maxNum: number | null = null;

  const isNumericColumn =
    inferred.inferredType === 'number' ||
    inferred.inferredType === 'integer' ||
    inferred.inferredType === 'currency';

  const progressInterval = Math.max(5_000, Math.floor(totalRows / 8));

  for (let i = 0; i < totalRows; i += 1) {
    if (formula?.[i]) {
      formulaCount += 1;
    }
    const cell = raw[i] ?? null;
    const isNull =
      cell === null || (typeof cell === 'string' && cell.trim().length === 0);

    if (isNull) {
      nullCount += 1;
    } else {
      const label =
        displayText?.[i] !== undefined ? String(displayText[i]) : String(cell);
      freqMap.set(label, (freqMap.get(label) ?? 0) + 1);

      if (isNumericColumn) {
        const num = parseComparableNumber(cell);
        if (num !== null) {
          if (minNum === null || num < minNum) {
            minNum = num;
            minStr = label;
          }
          if (maxNum === null || num > maxNum) {
            maxNum = num;
            maxStr = label;
          }
        }
      } else {
        if (minStr === null || label.localeCompare(minStr) < 0) {
          minStr = label;
        }
        if (maxStr === null || label.localeCompare(maxStr) > 0) {
          maxStr = label;
        }
      }
    }

    if (onProgress && totalRows > 0 && (i + 1) % progressInterval === 0) {
      onProgress(Math.min(95, Math.round(((i + 1) / totalRows) * 100)), i + 1);
    }
  }

  let duplicateCount = 0;
  const entries: Array<{ value: string; count: number }> = [];
  for (const [value, count] of freqMap.entries()) {
    if (count > 1) {
      duplicateCount += count - 1;
    }
    entries.push({ value, count });
  }

  entries.sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.value.localeCompare(b.value);
  });

  if (onProgress) {
    onProgress(100, totalRows);
  }

  return {
    datasetId,
    columnId,
    totalRows,
    nullCount,
    distinctCount: freqMap.size,
    duplicateCount,
    inferredType: inferred.inferredType,
    confidence: inferred.confidence,
    topValues: entries.slice(0, 5),
    minValue: minStr,
    maxValue: maxStr,
    mixedTypes: inferred.mixedTypes,
    detectedTypesBreakdown: inferred.breakdown,
    hasLeadingZeros: inferred.hasLeadingZeros,
    possibleDateFormats: inferred.possibleDateFormats,
    formulaCount,
  };
}
