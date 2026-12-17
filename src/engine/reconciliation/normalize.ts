import type { Cell, Column } from '../types';
import type { DateFormatPattern } from '../cleaning/types';
import { parseStandardizedNumber, standardizeDateCell } from '../cleaning/operations';
import type {
  ComparisonColumnRule,
  FieldDiscrepancy,
  KeyPartNormalisation,
} from './types';

export interface NormalizedKeyPartResult {
  ok: boolean;
  reason?: 'MISSING_KEY' | 'INVALID_KEY';
  value: string;
  detail?: string;
}

export function cellToDisplayString(cell: Cell, displayText?: string): string {
  if (displayText !== undefined && displayText.trim().length > 0 && typeof cell === 'number') {
    return displayText;
  }
  if (cell === null || cell === undefined) {
    return '';
  }
  if (typeof cell === 'boolean') {
    return cell ? 'TRUE' : 'FALSE';
  }
  return String(cell);
}

/**
 * Collision-safe length-prefixed encoding: `<partCount>|<len1>:<part1><len2>:<part2>...`.
 * Never collides even when part values contain `|`, `:`, newlines, or digits.
 */
export function serializeCompositeKey(parts: string[]): string {
  let encoded = `${parts.length}|`;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    encoded += `${part.length}:${part}`;
  }
  return encoded;
}

export function formatCompositeKeyForDisplay(parts: string[]): string {
  return parts.join(' · ');
}

export function stripLeadingZerosFromText(value: string): string {
  if (value.length === 0) {
    return value;
  }
  // Only modify pure digits or signed digits, or numeric-only token; keep '0' if all zeros
  if (/^0+$/.test(value)) {
    return '0';
  }
  return value.replace(/^0+(?=\d)/, '');
}

export function normalizeKeyPartValue(
  cell: Cell,
  norm: KeyPartNormalisation,
): NormalizedKeyPartResult {
  if (cell === null || cell === undefined) {
    return {
      ok: false,
      reason: 'MISSING_KEY',
      value: '',
      detail: 'Empty ID cell.',
    };
  }

  let text = typeof cell === 'boolean' ? (cell ? 'TRUE' : 'FALSE') : String(cell);

  if (text.trim().length === 0) {
    return {
      ok: false,
      reason: 'MISSING_KEY',
      value: '',
      detail: 'Blank ID cell.',
    };
  }

  if (norm.trimSpaces) {
    text = text.trim();
  }
  if (norm.collapseSpaces) {
    text = text.replace(/[\s\u00A0]+/g, ' ');
    if (norm.trimSpaces) {
      text = text.trim();
    }
  }
  if (norm.ignoreCapitals) {
    text = text.toLowerCase();
  }
  if (norm.removeLeadingZeros) {
    text = stripLeadingZerosFromText(text);
  }

  if (norm.standardizeNumbers.enabled) {
    const numericInput: Cell = typeof cell === 'number' ? cell : text;
    const parsed = parseStandardizedNumber(numericInput, {
      thousandsSeparator: norm.standardizeNumbers.thousandsSeparator,
      decimalSeparator: norm.standardizeNumbers.decimalSeparator,
      stripCurrency: false,
      outputMode: 'number',
    });
    if (!parsed) {
      return {
        ok: false,
        reason: 'MISSING_KEY',
        value: '',
        detail: 'Blank ID cell.',
      };
    }
    if (!parsed.ok) {
      return {
        ok: false,
        reason: 'INVALID_KEY',
        value: text,
        detail: parsed.detail,
      };
    }
    text = String(parsed.value);
  }

  if (norm.standardizeDates.enabled) {
    const dateInput: Cell =
      typeof cell === 'number' ? cell : text;
    const parsedDate = standardizeDateCell(
      dateInput,
      norm.standardizeDates.sourceFormat,
      'YYYY-MM-DD',
    );
    if (!parsedDate) {
      return {
        ok: false,
        reason: 'MISSING_KEY',
        value: '',
        detail: 'Blank date key.',
      };
    }
    if (!parsedDate.ok) {
      return {
        ok: false,
        reason: 'INVALID_KEY',
        value: text,
        detail: parsedDate.detail,
      };
    }
    text = parsedDate.value;
  }

  return {
    ok: true,
    value: text,
  };
}

export function looksLikeMoneyColumn(column: Column): boolean {
  if (column.inferredType === 'currency' || column.confirmedType === 'currency') {
    return true;
  }
  const name = column.displayName.toLowerCase();
  if (
    /(amount|total|price|cost|net|tax|fee|balance|paid|settled|payment|revenue|salary|wage|subtotal|margin)/.test(
      name,
    )
  ) {
    return true;
  }
  return column.sampleValues.some((sv) => {
    const rawStr = sv.displayText ?? (sv.raw !== null ? String(sv.raw) : '');
    return /[$€£¥₹]|USD|EUR|GBP/i.test(rawStr);
  });
}

function parseNumericForComparison(
  cell: Cell,
  rule: ComparisonColumnRule,
): { ok: true; value: number } | { ok: false; detail: string } | { empty: true } {
  if (cell === null || cell === undefined) {
    return { empty: true };
  }
  if (typeof cell === 'string' && cell.trim().length === 0) {
    return { empty: true };
  }
  const parsed = parseStandardizedNumber(cell, {
    thousandsSeparator: rule.thousandsSeparator,
    decimalSeparator: rule.decimalSeparator,
    stripCurrency: rule.stripCurrency,
    outputMode: 'number',
  });
  if (!parsed) {
    return { empty: true };
  }
  if (!parsed.ok) {
    return { ok: false, detail: parsed.detail };
  }
  return { ok: true, value: Number(parsed.value) };
}

function parseDateForComparison(
  cell: Cell,
  sourceFormat: DateFormatPattern,
): { ok: true; iso: string } | { ok: false; detail: string } | { empty: true } {
  if (cell === null || cell === undefined) {
    return { empty: true };
  }
  if (typeof cell === 'string' && cell.trim().length === 0) {
    return { empty: true };
  }
  const parsed = standardizeDateCell(cell, sourceFormat, 'YYYY-MM-DD');
  if (!parsed) {
    return { empty: true };
  }
  if (!parsed.ok) {
    return { ok: false, detail: parsed.detail };
  }
  return {
    ok: true,
    iso: parsed.value,
  };
}

export function evaluateColumnComparison(params: {
  rule: ComparisonColumnRule;
  leftCell: Cell;
  rightCell: Cell;
  leftDisplayText?: string;
  rightDisplayText?: string;
  keySummaryLabel: string;
}): FieldDiscrepancy | null {
  const {
    rule,
    leftCell,
    rightCell,
    leftDisplayText,
    rightDisplayText,
    keySummaryLabel,
  } = params;

  const leftRawDisplay = cellToDisplayString(leftCell, leftDisplayText);
  const rightRawDisplay = cellToDisplayString(rightCell, rightDisplayText);
  const columnLabel =
    rule.leftColumnName === rule.rightColumnName
      ? rule.leftColumnName
      : `${rule.leftColumnName} / ${rule.rightColumnName}`;

  if (rule.rule === 'number-tolerance') {
    const leftNum = parseNumericForComparison(leftCell, rule);
    const rightNum = parseNumericForComparison(rightCell, rule);

    if ('empty' in leftNum && 'empty' in rightNum) {
      return null;
    }
    if ('empty' in leftNum || 'empty' in rightNum) {
      return {
        comparisonId: rule.id,
        leftColumnId: rule.leftColumnId,
        rightColumnId: rule.rightColumnId,
        columnLabel,
        leftColumnName: rule.leftColumnName,
        rightColumnName: rule.rightColumnName,
        leftRawDisplay: leftRawDisplay || '(empty)',
        rightRawDisplay: rightRawDisplay || '(empty)',
        leftNormalizedDisplay: leftRawDisplay || '(empty)',
        rightNormalizedDisplay: rightRawDisplay || '(empty)',
        ruleApplied: rule.rule,
        reasonText: `Matched on ${keySummaryLabel}. One side is missing ${columnLabel}.`,
      };
    }
    if (!leftNum.ok || !rightNum.ok) {
      if (leftRawDisplay === rightRawDisplay) {
        return null;
      }
      const errDetail = !leftNum.ok
        ? leftNum.detail
        : !rightNum.ok
          ? rightNum.detail
          : 'Unparseable number';
      return {
        comparisonId: rule.id,
        leftColumnId: rule.leftColumnId,
        rightColumnId: rule.rightColumnId,
        columnLabel,
        leftColumnName: rule.leftColumnName,
        rightColumnName: rule.rightColumnName,
        leftRawDisplay,
        rightRawDisplay,
        leftNormalizedDisplay: leftRawDisplay,
        rightNormalizedDisplay: rightRawDisplay,
        ruleApplied: rule.rule,
        reasonText: `Matched on ${keySummaryLabel}. Could not compare ${columnLabel} numerically (${errDetail}).`,
      };
    }

    const delta = Math.abs(leftNum.value - rightNum.value);
    const roundedDelta = Math.round(delta * 1e6) / 1e6;
    if (rule.toleranceKind === 'absolute') {
      const tol = Math.max(0, rule.toleranceValue);
      if (roundedDelta <= tol + 1e-9) {
        return null;
      }
      return {
        comparisonId: rule.id,
        leftColumnId: rule.leftColumnId,
        rightColumnId: rule.rightColumnId,
        columnLabel,
        leftColumnName: rule.leftColumnName,
        rightColumnName: rule.rightColumnName,
        leftRawDisplay,
        rightRawDisplay,
        leftNormalizedDisplay: String(leftNum.value),
        rightNormalizedDisplay: String(rightNum.value),
        ruleApplied: rule.rule,
        numericDelta: Math.round((leftNum.value - rightNum.value) * 1e6) / 1e6,
        toleranceUsed: `±${tol}`,
        reasonText: `Matched on ${keySummaryLabel}. ${columnLabel} differs by ${roundedDelta.toFixed(2)}, which is more than the ${tol} tolerance.`,
      };
    }

    // Relative tolerance (e.g. 0.01 = 1%)
    const relTol = Math.max(0, rule.toleranceValue);
    const denom = Math.max(Math.abs(leftNum.value), Math.abs(rightNum.value));
    const relDiff = denom === 0 ? 0 : roundedDelta / denom;
    if (relDiff <= relTol + 1e-9) {
      return null;
    }
    const pctDiff = (relDiff * 100).toFixed(2);
    const pctTol = (relTol * 100).toFixed(2);
    return {
      comparisonId: rule.id,
      leftColumnId: rule.leftColumnId,
      rightColumnId: rule.rightColumnId,
      columnLabel,
      leftColumnName: rule.leftColumnName,
      rightColumnName: rule.rightColumnName,
      leftRawDisplay,
      rightRawDisplay,
      leftNormalizedDisplay: String(leftNum.value),
      rightNormalizedDisplay: String(rightNum.value),
      ruleApplied: rule.rule,
      numericDelta: Math.round((leftNum.value - rightNum.value) * 1e6) / 1e6,
      relativeDelta: relDiff,
      toleranceUsed: `±${pctTol}%`,
      reasonText: `Matched on ${keySummaryLabel}. ${columnLabel} differs by ${pctDiff}%, which is more than the ${pctTol}% relative tolerance.`,
    };
  }

  if (rule.rule === 'date-format') {
    const leftDate = parseDateForComparison(leftCell, rule.dateSourceFormat);
    const rightDate = parseDateForComparison(rightCell, rule.dateSourceFormat);

    if ('empty' in leftDate && 'empty' in rightDate) {
      return null;
    }
    if ('empty' in leftDate || 'empty' in rightDate) {
      return {
        comparisonId: rule.id,
        leftColumnId: rule.leftColumnId,
        rightColumnId: rule.rightColumnId,
        columnLabel,
        leftColumnName: rule.leftColumnName,
        rightColumnName: rule.rightColumnName,
        leftRawDisplay: leftRawDisplay || '(empty)',
        rightRawDisplay: rightRawDisplay || '(empty)',
        leftNormalizedDisplay: leftRawDisplay || '(empty)',
        rightNormalizedDisplay: rightRawDisplay || '(empty)',
        ruleApplied: rule.rule,
        reasonText: `Matched on ${keySummaryLabel}. One side is missing ${columnLabel}.`,
      };
    }
    if (!leftDate.ok || !rightDate.ok) {
      if (leftRawDisplay === rightRawDisplay) {
        return null;
      }
      const errDetail = !leftDate.ok
        ? leftDate.detail
        : !rightDate.ok
          ? rightDate.detail
          : 'Unparseable date';
      return {
        comparisonId: rule.id,
        leftColumnId: rule.leftColumnId,
        rightColumnId: rule.rightColumnId,
        columnLabel,
        leftColumnName: rule.leftColumnName,
        rightColumnName: rule.rightColumnName,
        leftRawDisplay,
        rightRawDisplay,
        leftNormalizedDisplay: leftRawDisplay,
        rightNormalizedDisplay: rightRawDisplay,
        ruleApplied: rule.rule,
        reasonText: `Matched on ${keySummaryLabel}. Could not parse ${columnLabel} using ${rule.dateSourceFormat} (${errDetail}).`,
      };
    }
    if (leftDate.iso === rightDate.iso) {
      return null;
    }
    return {
      comparisonId: rule.id,
      leftColumnId: rule.leftColumnId,
      rightColumnId: rule.rightColumnId,
      columnLabel,
      leftColumnName: rule.leftColumnName,
      rightColumnName: rule.rightColumnName,
      leftRawDisplay,
      rightRawDisplay,
      leftNormalizedDisplay: leftDate.iso,
      rightNormalizedDisplay: rightDate.iso,
      ruleApplied: rule.rule,
      reasonText: `Matched on ${keySummaryLabel}. ${columnLabel} differs (${leftDate.iso} vs ${rightDate.iso}).`,
    };
  }

  let normA = leftCell === null || leftCell === undefined ? '' : String(leftCell);
  let normB = rightCell === null || rightCell === undefined ? '' : String(rightCell);

  if (rule.rule === 'ignore-spaces') {
    normA = normA.trim().replace(/[\s\u00A0]+/g, ' ');
    normB = normB.trim().replace(/[\s\u00A0]+/g, ' ');
  } else if (rule.rule === 'ignore-capitals') {
    normA = normA.toLowerCase();
    normB = normB.toLowerCase();
  }

  if (normA === normB) {
    return null;
  }

  return {
    comparisonId: rule.id,
    leftColumnId: rule.leftColumnId,
    rightColumnId: rule.rightColumnId,
    columnLabel,
    leftColumnName: rule.leftColumnName,
    rightColumnName: rule.rightColumnName,
    leftRawDisplay: leftRawDisplay || '(empty)',
    rightRawDisplay: rightRawDisplay || '(empty)',
    leftNormalizedDisplay: normA || '(empty)',
    rightNormalizedDisplay: normB || '(empty)',
    ruleApplied: rule.rule,
    reasonText: `Matched on ${keySummaryLabel}. ${columnLabel} differs ("${leftRawDisplay || '(empty)'}" vs "${rightRawDisplay || '(empty)'}").`,
  };
}

export interface DiffSegment {
  text: string;
  changed: boolean;
}

/**
 * Computes prefix/middle/suffix character-level diff spans for side-by-side highlights.
 */
export function computeSideBySideDiffSegments(
  leftText: string,
  rightText: string,
): { leftSegments: DiffSegment[]; rightSegments: DiffSegment[] } {
  if (leftText === rightText) {
    return {
      leftSegments: [{ text: leftText, changed: false }],
      rightSegments: [{ text: rightText, changed: false }],
    };
  }

  let prefix = 0;
  const minLen = Math.min(leftText.length, rightText.length);
  while (prefix < minLen && leftText[prefix] === rightText[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    leftText[leftText.length - 1 - suffix] ===
      rightText[rightText.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const build = (str: string): DiffSegment[] => {
    const out: DiffSegment[] = [];
    const midEnd = str.length - suffix;
    if (prefix > 0) {
      out.push({ text: str.slice(0, prefix), changed: false });
    }
    if (midEnd > prefix) {
      out.push({ text: str.slice(prefix, midEnd), changed: true });
    }
    if (suffix > 0) {
      out.push({ text: str.slice(midEnd), changed: false });
    }
    if (out.length === 0) {
      out.push({ text: str, changed: true });
    }
    return out;
  };

  return {
    leftSegments: build(leftText),
    rightSegments: build(rightText),
  };
}
