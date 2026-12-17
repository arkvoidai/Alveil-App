import type { Cell, ColumnType, ImportWarning } from '../types';
import type { HeaderEditItem } from './types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/;
const SLASH_DATE_RE = /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/;
const MONTH_TEXT_DATE_RE = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LEADING_ZERO_RE = /^0\d+$/;
const INT_RE = /^-?\d+$/;
const FLOAT_RE = /^-?\d+(?:\.\d+)?$/;
const CURRENCY_RE = /^[$€£¥₹]\s*-?[\d,]+(?:\.\d+)?$|^-?[\d,]+(?:\.\d+)?\s*(?:USD|EUR|GBP|INR|JPY)$/i;

export function classifyScalar(value: Cell): ColumnType {
  if (value === null) {
    return 'unknown';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return 'unknown';
    }
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return 'unknown';
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'true' || lower === 'false') {
    return 'boolean';
  }
  if (LEADING_ZERO_RE.test(trimmed)) {
    return 'identifier';
  }
  if (EMAIL_RE.test(trimmed)) {
    return 'email';
  }
  if (ISO_DATE_RE.test(trimmed) || SLASH_DATE_RE.test(trimmed) || MONTH_TEXT_DATE_RE.test(trimmed)) {
    return 'date';
  }
  if (CURRENCY_RE.test(trimmed)) {
    return 'currency';
  }
  if (INT_RE.test(trimmed)) {
    return 'integer';
  }
  if (FLOAT_RE.test(trimmed)) {
    return 'number';
  }
  return 'string';
}

export function inferColumnTypeFromValues(values: Cell[]): {
  inferredType: ColumnType;
  confidence: number;
  mixedTypes: boolean;
  hasLeadingZeros: boolean;
  possibleDateFormats: string[];
  breakdown: Partial<Record<ColumnType, number>>;
} {
  const breakdown: Partial<Record<ColumnType, number>> = {};
  let nonNull = 0;
  let hasLeadingZeros = false;
  const dateFormats = new Set<string>();

  for (const val of values) {
    if (val === null || (typeof val === 'string' && val.trim().length === 0)) {
      continue;
    }
    nonNull += 1;

    if (typeof val === 'string') {
      const t = val.trim();
      if (LEADING_ZERO_RE.test(t)) {
        hasLeadingZeros = true;
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
        dateFormats.add('YYYY-MM-DD');
      } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(t)) {
        const [a, b] = t.split('/').map(Number);
        if ((a ?? 0) > 12) {
          dateFormats.add('DD/MM/YYYY');
        } else if ((b ?? 0) > 12) {
          dateFormats.add('MM/DD/YYYY');
        } else {
          dateFormats.add('DD/MM/YYYY or MM/DD/YYYY (ambiguous)');
        }
      } else if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(t)) {
        dateFormats.add('DD-MM-YYYY or MM-DD-YYYY');
      } else if (MONTH_TEXT_DATE_RE.test(t)) {
        dateFormats.add('MMM DD, YYYY');
      }
    }

    const kind = classifyScalar(val);
    breakdown[kind] = (breakdown[kind] ?? 0) + 1;
  }

  if (nonNull === 0) {
    return {
      inferredType: 'unknown',
      confidence: 0,
      mixedTypes: false,
      hasLeadingZeros: false,
      possibleDateFormats: [],
      breakdown,
    };
  }

  // Fold integer into number if mixed integer+number
  const distinctKinds = Object.keys(breakdown) as ColumnType[];
  const nonNumericOverlap = distinctKinds.filter(
    (k) => k !== 'unknown',
  );
  const isPureNumericMix =
    nonNumericOverlap.length === 2 &&
    nonNumericOverlap.includes('integer') &&
    nonNumericOverlap.includes('number');

  const mixedTypes = nonNumericOverlap.length > 1 && !isPureNumericMix;

  if (hasLeadingZeros) {
    const idCount = (breakdown.identifier ?? 0) + (breakdown.integer ?? 0);
    return {
      inferredType: 'identifier',
      confidence: Math.min(1, idCount / nonNull),
      mixedTypes,
      hasLeadingZeros: true,
      possibleDateFormats: Array.from(dateFormats),
      breakdown,
    };
  }

  if (isPureNumericMix) {
    const numCount = (breakdown.integer ?? 0) + (breakdown.number ?? 0);
    return {
      inferredType: 'number',
      confidence: numCount / nonNull,
      mixedTypes: false,
      hasLeadingZeros: false,
      possibleDateFormats: Array.from(dateFormats),
      breakdown,
    };
  }

  let bestType: ColumnType = 'string';
  let bestCount = 0;
  for (const kind of distinctKinds) {
    const count = breakdown[kind] ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestType = kind;
    }
  }

  return {
    inferredType: bestType,
    confidence: bestCount / nonNull,
    mixedTypes,
    hasLeadingZeros,
    possibleDateFormats: Array.from(dateFormats),
    breakdown,
  };
}

/**
 * Suggests the most likely header row index in the top 20 rows.
 */
export function detectSuggestedHeaderRow(rows: Cell[][]): number {
  const limit = Math.min(20, rows.length);
  let bestIndex = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < limit; i += 1) {
    const row = rows[i] ?? [];
    let nonEmpty = 0;
    let stringLike = 0;
    const seen = new Set<string>();
    let duplicates = 0;

    for (const cell of row) {
      if (cell === null) {
        continue;
      }
      const str = String(cell).trim();
      if (str.length === 0) {
        continue;
      }
      nonEmpty += 1;
      if (typeof cell === 'string' && !FLOAT_RE.test(str) && !ISO_DATE_RE.test(str)) {
        stringLike += 1;
      }
      const key = str.toLowerCase();
      if (seen.has(key)) {
        duplicates += 1;
      } else {
        seen.add(key);
      }
    }

    if (nonEmpty === 0) {
      continue;
    }

    const score = nonEmpty * 2 + stringLike * 2.5 - duplicates * 3 - i * 0.15;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Builds deterministic unique header resolution items so duplicate or empty headers
 * are never silently overwritten and can be edited before finalizing import.
 */
export function resolveHeaderRow(
  rawRow: Cell[],
  columnCount: number,
): HeaderEditItem[] {
  const counts = new Map<string, number>();
  const usedNames = new Set<string>();
  const items: HeaderEditItem[] = [];

  for (let col = 0; col < columnCount; col += 1) {
    const rawCell = rawRow[col] ?? null;
    const rawStr = rawCell === null ? '' : String(rawCell).trim();

    if (rawStr.length === 0) {
      let candidate = `Column_${col + 1}`;
      let suffix = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        candidate = `Column_${col + 1}_${suffix}`;
        suffix += 1;
      }
      usedNames.add(candidate.toLowerCase());
      items.push({
        position: col,
        originalName: '',
        resolvedName: candidate,
        issue: 'empty',
      });
      continue;
    }

    const key = rawStr.toLowerCase();
    const seenCount = (counts.get(key) ?? 0) + 1;
    counts.set(key, seenCount);

    if (seenCount === 1 && !usedNames.has(key)) {
      usedNames.add(key);
      items.push({
        position: col,
        originalName: rawStr,
        resolvedName: rawStr,
        issue: 'ok',
      });
    } else {
      let suffix = seenCount;
      let candidate = `${rawStr} (${suffix})`;
      while (usedNames.has(candidate.toLowerCase())) {
        suffix += 1;
        candidate = `${rawStr} (${suffix})`;
      }
      usedNames.add(candidate.toLowerCase());
      items.push({
        position: col,
        originalName: rawStr,
        resolvedName: candidate,
        issue: 'duplicate',
      });
    }
  }

  return items;
}

export function buildSheetQualityWarnings(
  rows: Cell[][],
  headerRowIndex: number,
  headers: HeaderEditItem[],
): ImportWarning[] {
  const warnings: ImportWarning[] = [];
  const dataRows = rows.slice(headerRowIndex + 1);

  let emptyRowCount = 0;
  let jaggedRowCount = 0;
  const targetWidth = headers.length;

  for (const row of dataRows) {
    const nonEmptyCount = row.filter(
      (c) => c !== null && !(typeof c === 'string' && c.trim().length === 0),
    ).length;
    if (nonEmptyCount === 0) {
      emptyRowCount += 1;
    }
    if (row.length !== targetWidth && nonEmptyCount > 0) {
      jaggedRowCount += 1;
    }
  }

  if (emptyRowCount > 0) {
    warnings.push({
      id: `warn-empty-rows`,
      code: 'JAGGED_ROWS',
      message: `${emptyRowCount} completely empty row(s) detected below the header.`,
    });
  }

  if (jaggedRowCount > 0) {
    warnings.push({
      id: `warn-jagged`,
      code: 'JAGGED_ROWS',
      message: `${jaggedRowCount} row(s) had a different column count than the header row.`,
    });
  }

  const emptyHeaders = headers.filter((h) => h.issue === 'empty').length;
  if (emptyHeaders > 0) {
    warnings.push({
      id: 'warn-empty-headers',
      code: 'EMPTY_HEADER_RENAMED',
      message: `${emptyHeaders} blank column header(s) were assigned editable placeholder names.`,
    });
  }

  const duplicateHeaders = headers.filter((h) => h.issue === 'duplicate').length;
  if (duplicateHeaders > 0) {
    warnings.push({
      id: 'warn-dup-headers',
      code: 'EMPTY_HEADER_RENAMED',
      message: `${duplicateHeaders} duplicate column header(s) were disambiguated with unique suffixes.`,
    });
  }

  return warnings;
}
