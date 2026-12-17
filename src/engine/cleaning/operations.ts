import type { Cell, ColumnId } from '../types';
import type { ColumnarDataset } from '../import/types';
import { createRegexExecutionGuard, compileSafeRegex, type RegexExecutionGuard } from './safeRegex';
import type {
  CandidateDateFormatStat,
  ChangeCaseConfig,
  CollapseWhitespaceConfig,
  DateFormatPattern,
  DerivedRule,
  FindReplaceConfig,
  NormalizePlaceholdersConfig,
  RemoveCharactersConfig,
  StandardizeNumberConfig,
  TrimConfig,
  UnicodeNormalizeConfig,
} from './types';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Computes character index ranges `[start, end)` inside `after` that differ from `before`
 * for rendering the citron underline preview marker.
 */
export function computeChangedRanges(before: string, after: string): Array<[number, number]> {
  if (before === after || after.length === 0) {
    return [];
  }
  let prefix = 0;
  const minLen = Math.min(before.length, after.length);
  while (prefix < minLen && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const end = after.length - suffix;
  if (end > prefix) {
    return [[prefix, end]];
  }
  // Insertion/deletion collapsed exact span — highlight surrounding anchor if possible
  if (after.length > 0) {
    const start = Math.min(prefix, after.length - 1);
    return [[start, Math.min(after.length, start + 1)]];
  }
  return [];
}

export function applyTrimCell(cell: Cell, config: TrimConfig): Cell {
  if (typeof cell !== 'string') {
    return cell;
  }
  if (config.mode === 'leading') {
    return cell.replace(/^[\s\u00A0]+/, '');
  }
  if (config.mode === 'trailing') {
    return cell.replace(/[\s\u00A0]+$/, '');
  }
  return cell.trim();
}

export function applyCollapseWhitespaceCell(
  cell: Cell,
  config: CollapseWhitespaceConfig,
): Cell {
  if (typeof cell !== 'string') {
    return cell;
  }
  if (config.collapseNewlines) {
    return cell.replace(/[\s\u00A0]+/g, ' ').trim();
  }
  return cell
    .split(/\r\n|\n|\r/)
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .join('\n');
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/(^|[\s\-/])(\p{L})/gu, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function toSentenceCase(input: string): string {
  const lower = input.toLowerCase();
  return lower.replace(
    /(^\s*|([.!?]\s+))(\p{L})/gu,
    (_m, lead: string, _punct: string, ch: string) => `${lead}${ch.toUpperCase()}`,
  );
}

export function applyChangeCaseCell(cell: Cell, config: ChangeCaseConfig): Cell {
  if (typeof cell !== 'string' || cell.length === 0) {
    return cell;
  }
  switch (config.mode) {
    case 'lower':
      return cell.toLowerCase();
    case 'upper':
      return cell.toUpperCase();
    case 'title':
      return toTitleCase(cell);
    case 'sentence':
      return toSentenceCase(cell);
  }
}

export function applyUnicodeNormalizeCell(
  cell: Cell,
  config: UnicodeNormalizeConfig,
): Cell {
  if (typeof cell !== 'string') {
    return cell;
  }
  return cell.normalize(config.form);
}

export function buildRemoveCharMatcher(config: RemoveCharactersConfig): {
  ok: true;
  transform: (text: string, guard: RegexExecutionGuard) => string;
} | {
  ok: false;
  error: string;
} {
  if (config.mode === 'preset') {
    switch (config.preset) {
      case 'digits':
        return { ok: true, transform: (s) => s.replace(/\d/g, '') };
      case 'punctuation':
        return { ok: true, transform: (s) => s.replace(/[^\p{L}\p{N}\s]/gu, '') };
      case 'non-ascii':
        return { ok: true, transform: (s) => s.replace(/[^\x20-\x7E\r\n\t]/g, '') };
      case 'control':
      default:
        return { ok: true, transform: (s) => s.replace(/[\x00-\x1F\x7F]/g, '') };
    }
  }

  if (config.mode === 'custom-chars') {
    const chars = config.customChars ?? '';
    if (chars.length === 0) {
      return { ok: false, error: 'Enter at least one character to remove.' };
    }
    const charSet = new Set(Array.from(chars));
    return {
      ok: true,
      transform: (s) =>
        Array.from(s)
          .filter((ch) => !charSet.has(ch))
          .join(''),
    };
  }

  const pattern = config.regexPattern ?? '';
  const compiled = compileSafeRegex(pattern, config.regexFlags ?? 'g');
  if (!compiled.ok) {
    return { ok: false, error: compiled.reason };
  }
  return {
    ok: true,
    transform: (s, guard) => {
      guard.checkBudget(s);
      compiled.regex.lastIndex = 0;
      return s.replace(compiled.regex, '');
    },
  };
}

export function buildFindReplaceMatcher(config: FindReplaceConfig): {
  ok: true;
  transform: (text: string, guard: RegexExecutionGuard) => string;
} | {
  ok: false;
  error: string;
} {
  if (config.find.length === 0) {
    return { ok: false, error: 'Search text or pattern cannot be empty.' };
  }

  if (config.useRegex) {
    const flags = `${config.replaceAll ? 'g' : ''}${config.caseSensitive ? '' : 'i'}`;
    const compiled = compileSafeRegex(config.find, flags);
    if (!compiled.ok) {
      return { ok: false, error: compiled.reason };
    }
    return {
      ok: true,
      transform: (s, guard) => {
        guard.checkBudget(s);
        compiled.regex.lastIndex = 0;
        return s.replace(compiled.regex, config.replace);
      },
    };
  }

  const escaped = config.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flags = `${config.replaceAll ? 'g' : ''}${config.caseSensitive ? '' : 'i'}`;
  const literalRegex = new RegExp(escaped, flags);
  return {
    ok: true,
    transform: (s) => {
      literalRegex.lastIndex = 0;
      return s.replace(literalRegex, () => config.replace);
    },
  };
}

export function applyPlaceholderCell(
  cell: Cell,
  config: NormalizePlaceholdersConfig,
): Cell {
  if (config.action === 'keep' || cell === null) {
    return cell;
  }
  if (typeof cell !== 'string') {
    return cell;
  }
  const trimmed = cell.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const candidate = config.caseSensitive ? trimmed : trimmed.toLowerCase();
  const matches = config.tokens.some((tok) => {
    const normalizedTok = config.caseSensitive ? tok.trim() : tok.trim().toLowerCase();
    return normalizedTok.length > 0 && normalizedTok === candidate;
  });
  return matches ? null : cell;
}

export interface NumberParseOutcome {
  ok: true;
  value: number | string;
}

export interface NumberParseFailure {
  ok: false;
  category: 'unparseable' | 'ambiguous';
  detail: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Standardizes numeric strings with explicit thousands & decimal separators.
 * Preserves original text whenever ambiguous or unparseable.
 */
export function parseStandardizedNumber(
  cell: Cell,
  config: StandardizeNumberConfig,
): NumberParseOutcome | NumberParseFailure | null {
  if (cell === null || (typeof cell === 'string' && cell.trim().length === 0)) {
    return null;
  }

  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) {
      return {
        ok: false,
        category: 'unparseable',
        detail: 'Non-finite number cannot be standardized.',
      };
    }
    return {
      ok: true,
      value: config.outputMode === 'fixed-2' ? cell.toFixed(2) : cell,
    };
  }

  if (typeof cell === 'boolean') {
    return {
      ok: false,
      category: 'unparseable',
      detail: 'Boolean value is not numeric.',
    };
  }

  let raw = cell.trim();

  // Leading-zero numeric IDs (e.g. "00417") are ambiguous if converted to raw float
  if (/^0\d+$/.test(raw)) {
    return {
      ok: false,
      category: 'ambiguous',
      detail: `"${raw}" has leading zeros (likely an identifier); original text preserved.`,
    };
  }

  // Parentheses accounting notation e.g. "(1,240.50)", "($95.25)", or "$(95.25)"
  let negativeFromParens = false;
  if (/^\(.+\)$/.test(raw)) {
    negativeFromParens = true;
    raw = raw.slice(1, -1).trim();
  }

  if (config.stripCurrency) {
    raw = raw
      .replace(/^[$€£¥₹]\s*/, '')
      .replace(/\s*(?:USD|EUR|GBP|INR|JPY|CAD|AUD)$/i, '')
      .trim();
    if (!negativeFromParens && /^\(.+\)$/.test(raw)) {
      negativeFromParens = true;
      raw = raw.slice(1, -1).trim();
    }
  }

  let sign = negativeFromParens ? -1 : 1;
  if (raw.startsWith('-')) {
    sign *= -1;
    raw = raw.slice(1).trim();
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1).trim();
  }

  const thousands = config.thousandsSeparator;
  const decimal = config.decimalSeparator;

  if (thousands === decimal) {
    return {
      ok: false,
      category: 'ambiguous',
      detail: 'Thousands and decimal separators cannot be identical.',
    };
  }

  // Detect ambiguous single-separator pattern like "1.234" when decimal is "," and thousands is "none" or mismatch
  const commaCount = (raw.match(/,/g) ?? []).length;
  const dotCount = (raw.match(/\./g) ?? []).length;

  if (decimal === '.' && commaCount === 1 && dotCount === 0 && /^\d{1,3},\d{3}$/.test(raw) && thousands === 'none') {
    return {
      ok: false,
      category: 'ambiguous',
      detail: `"${cell}" uses a single comma with 3 trailing digits (could be European decimal or thousands separator).`,
    };
  }

  if (decimal === ',' && dotCount === 1 && commaCount === 0 && /^\d{1,3}\.\d{3}$/.test(raw) && thousands === 'none') {
    return {
      ok: false,
      category: 'ambiguous',
      detail: `"${cell}" uses a single period with 3 trailing digits (could be US decimal or EU thousands separator).`,
    };
  }

  // Reject mixed unexpected separators
  if (thousands !== 'none') {
    const otherExpected = decimal === '.' ? ',' : '.';
    if (thousands !== otherExpected && raw.includes(otherExpected)) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `Unexpected separator "${otherExpected}" does not match configured separators.`,
      };
    }
  }

  let normalized = raw;
  if (thousands !== 'none') {
    // Validate proper grouping when thousands separator is present
    if (normalized.includes(thousands)) {
      const decParts = normalized.split(decimal);
      if (decParts.length > 2) {
        return {
          ok: false,
          category: 'unparseable',
          detail: 'Multiple decimal separators detected.',
        };
      }
      const intPart = decParts[0] ?? '';
      const groups = intPart.split(thousands);
      const validGroups =
        groups[0] !== undefined &&
        /^\d{1,3}$/.test(groups[0]) &&
        groups.slice(1).every((g) => /^\d{3}$/.test(g));
      if (!validGroups) {
        return {
          ok: false,
          category: 'ambiguous',
          detail: `Irregular thousands grouping in "${cell}".`,
        };
      }
    }
    normalized = normalized.replace(new RegExp(escapeRegExp(thousands), 'g'), '');
  }

  if (decimal === ',') {
    if ((normalized.match(/,/g) ?? []).length > 1 || normalized.includes('.')) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `Cannot parse "${cell}" cleanly using comma decimal separator.`,
      };
    }
    normalized = normalized.replace(',', '.');
  } else {
    if ((normalized.match(/\./g) ?? []).length > 1 || normalized.includes(',')) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `Cannot parse "${cell}" cleanly using period decimal separator.`,
      };
    }
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return {
      ok: false,
      category: 'unparseable',
      detail: `"${cell}" contains non-numeric characters.`,
    };
  }

  const num = sign * Number(normalized);
  if (!Number.isFinite(num)) {
    return {
      ok: false,
      category: 'unparseable',
      detail: `Numeric overflow parsing "${cell}".`,
    };
  }

  return {
    ok: true,
    value: config.outputMode === 'fixed-2' ? num.toFixed(2) : num,
  };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatDateOutput(
  year: number,
  month: number,
  day: number,
  target: Exclude<DateFormatPattern, 'auto-strict' | 'EXCEL_SERIAL'>,
): string {
  const yyyy = String(year);
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  switch (target) {
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`;
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'DD-MM-YYYY':
      return `${dd}-${mm}-${yyyy}`;
    case 'MM-DD-YYYY':
      return `${mm}-${dd}-${yyyy}`;
    case 'MMM DD, YYYY':
      return `${MONTHS_SHORT[month - 1] ?? 'Jan'} ${dd}, ${yyyy}`;
  }
}

export function scanCandidateDateFormats(values: Cell[]): CandidateDateFormatStat[] {
  const stats = new Map<Exclude<DateFormatPattern, 'auto-strict'>, { count: number; example: string }>();

  const bump = (fmt: Exclude<DateFormatPattern, 'auto-strict'>, ex: string) => {
    const cur = stats.get(fmt);
    if (cur) {
      cur.count += 1;
    } else {
      stats.set(fmt, { count: 1, example: ex });
    }
  };

  for (const cell of values) {
    if (cell === null) {
      continue;
    }
    if (typeof cell === 'number' && Number.isFinite(cell) && cell >= 20000 && cell <= 70000) {
      bump('EXCEL_SERIAL', String(cell));
      continue;
    }
    const raw = String(cell).trim();
    if (!raw) {
      continue;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      bump('YYYY-MM-DD', raw);
    } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw)) {
      const [a, b] = raw.split('/').map(Number);
      if ((a ?? 0) > 12) {
        bump('DD/MM/YYYY', raw);
      } else if ((b ?? 0) > 12) {
        bump('MM/DD/YYYY', raw);
      } else {
        // Counts under both plausible slash orders without silently committing
        bump('MM/DD/YYYY', raw);
        bump('DD/MM/YYYY', raw);
      }
    } else if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(raw)) {
      const [a, b] = raw.split('-').map(Number);
      if ((a ?? 0) > 12) {
        bump('DD-MM-YYYY', raw);
      } else if ((b ?? 0) > 12) {
        bump('MM-DD-YYYY', raw);
      } else {
        bump('DD-MM-YYYY', raw);
        bump('MM-DD-YYYY', raw);
      }
    } else if (/^[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}$/.test(raw)) {
      bump('MMM DD, YYYY', raw);
    }
  }

  return Array.from(stats.entries())
    .map(([format, info]) => ({
      format,
      count: info.count,
      example: info.example,
    }))
    .sort((a, b) => b.count - a.count);
}

export type DateParseOutcome =
  | { ok: true; value: string }
  | { ok: false; category: 'unparseable' | 'ambiguous'; detail: string };

/**
 * Parses and formats a date cell using an explicit source format.
 * Under `auto-strict`, dates like 03/04/2025 (where both parts <= 12) are ALWAYS flagged as ambiguous
 * and preserved untouched rather than silently guessed.
 */
export function standardizeDateCell(
  cell: Cell,
  sourceFormat: DateFormatPattern,
  targetFormat: Exclude<DateFormatPattern, 'auto-strict' | 'EXCEL_SERIAL'>,
): DateParseOutcome | null {
  if (cell === null || (typeof cell === 'string' && cell.trim().length === 0)) {
    return null;
  }

  if (sourceFormat === 'EXCEL_SERIAL' || (sourceFormat === 'auto-strict' && typeof cell === 'number')) {
    if (typeof cell !== 'number' || !Number.isFinite(cell) || cell < 1 || cell > 100000) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `"${String(cell)}" is not a valid Excel serial date.`,
      };
    }
    const utcMs = Math.round((cell - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (!isValidCalendarDate(y, m, d)) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `Excel serial ${cell} produced an out-of-range calendar date.`,
      };
    }
    return { ok: true, value: formatDateOutput(y, m, d, targetFormat) };
  }

  const raw = String(cell).trim();

  const tryIso = (): DateParseOutcome | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.exec(raw);
    if (!match) {
      return null;
    }
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, category: 'unparseable', detail: `"${raw}" is an invalid calendar date.` };
    }
    return { ok: true, value: formatDateOutput(y, m, d, targetFormat) };
  };

  const tryMonthText = (): DateParseOutcome | null => {
    const match = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(raw);
    if (!match) {
      return null;
    }
    const m = MONTH_INDEX_MAP[(match[1] ?? '').toLowerCase()];
    const d = Number(match[2]);
    const y = Number(match[3]);
    if (!m || !isValidCalendarDate(y, m, d)) {
      return { ok: false, category: 'unparseable', detail: `"${raw}" has an invalid month or calendar day.` };
    }
    return { ok: true, value: formatDateOutput(y, m, d, targetFormat) };
  };

  if (sourceFormat === 'YYYY-MM-DD') {
    return (
      tryIso() ?? {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" does not match expected YYYY-MM-DD format.`,
      }
    );
  }

  if (sourceFormat === 'MMM DD, YYYY') {
    return (
      tryMonthText() ?? {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" does not match expected MMM DD, YYYY format.`,
      }
    );
  }

  if (sourceFormat === 'MM/DD/YYYY' || sourceFormat === 'DD/MM/YYYY') {
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
    if (!match) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" does not match ${sourceFormat}.`,
      };
    }
    const p1 = Number(match[1]);
    const p2 = Number(match[2]);
    const y = Number(match[3]);
    const m = sourceFormat === 'MM/DD/YYYY' ? p1 : p2;
    const d = sourceFormat === 'MM/DD/YYYY' ? p2 : p1;
    if (!isValidCalendarDate(y, m, d)) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" is invalid as ${sourceFormat}.`,
      };
    }
    return { ok: true, value: formatDateOutput(y, m, d, targetFormat) };
  }

  if (sourceFormat === 'DD-MM-YYYY' || sourceFormat === 'MM-DD-YYYY') {
    const match = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(raw);
    if (!match) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" does not match ${sourceFormat}.`,
      };
    }
    const p1 = Number(match[1]);
    const p2 = Number(match[2]);
    const y = Number(match[3]);
    const m = sourceFormat === 'MM-DD-YYYY' ? p1 : p2;
    const d = sourceFormat === 'MM-DD-YYYY' ? p2 : p1;
    if (!isValidCalendarDate(y, m, d)) {
      return {
        ok: false,
        category: 'unparseable',
        detail: `"${raw}" is invalid as ${sourceFormat}.`,
      };
    }
    return { ok: true, value: formatDateOutput(y, m, d, targetFormat) };
  }

  // auto-strict: accept unambiguous ISO or MMM DD, YYYY, or slash/dash dates where one side > 12; flag ambiguous ones!
  const iso = tryIso();
  if (iso) {
    return iso;
  }
  const mon = tryMonthText();
  if (mon) {
    return mon;
  }

  const slashOrDash = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(raw);
  if (slashOrDash) {
    const p1 = Number(slashOrDash[1]);
    const p2 = Number(slashOrDash[3]);
    const y = Number(slashOrDash[4]);
    if (p1 <= 12 && p2 <= 12 && p1 !== p2) {
      return {
        ok: false,
        category: 'ambiguous',
        detail: `Ambiguous date "${raw}" could be MM/DD or DD/MM; select explicit source format to convert.`,
      };
    }
    if (p1 > 12) {
      if (!isValidCalendarDate(y, p2, p1)) {
        return { ok: false, category: 'unparseable', detail: `"${raw}" is an invalid DD/MM/YYYY date.` };
      }
      return { ok: true, value: formatDateOutput(y, p2, p1, targetFormat) };
    }
    if (p2 > 12) {
      if (!isValidCalendarDate(y, p1, p2)) {
        return { ok: false, category: 'unparseable', detail: `"${raw}" is an invalid MM/DD/YYYY date.` };
      }
      return { ok: true, value: formatDateOutput(y, p1, p2, targetFormat) };
    }
    // Equal month & day (e.g. 05/05/2025) is unambiguous
    if (!isValidCalendarDate(y, p1, p2)) {
      return { ok: false, category: 'unparseable', detail: `"${raw}" is invalid.` };
    }
    return { ok: true, value: formatDateOutput(y, p1, p2, targetFormat) };
  }

  return {
    ok: false,
    category: 'unparseable',
    detail: `Unrecognized date format in "${raw}".`,
  };
}

/**
 * Pure declarative derived-column evaluator. Zero eval, zero Function constructor.
 */
export function evaluateDerivedRuleCell(
  dataset: ColumnarDataset,
  rowIndex: number,
  rule: DerivedRule,
): Cell {
  const getStr = (colId: ColumnId): string => {
    const cell = dataset.columnsById[colId]?.raw[rowIndex] ?? null;
    if (cell === null || cell === undefined) {
      return '';
    }
    return String(cell);
  };

  switch (rule.kind) {
    case 'constant':
      return rule.value;

    case 'concatenate': {
      const parts = rule.sourceColumnIds.map(getStr).filter((p) => p.length > 0);
      return parts.length === 0 ? null : parts.join(rule.separator);
    }

    case 'extract-left': {
      const s = getStr(rule.sourceColumnId);
      if (s.length === 0) {
        return null;
      }
      return s.slice(0, Math.max(0, rule.count));
    }

    case 'extract-right': {
      const s = getStr(rule.sourceColumnId);
      if (s.length === 0) {
        return null;
      }
      const n = Math.max(0, rule.count);
      return n === 0 ? '' : s.slice(-n);
    }

    case 'split-delimiter': {
      const s = getStr(rule.sourceColumnId);
      if (s.length === 0) {
        return null;
      }
      const delimiter = rule.delimiter || ' ';
      const parts = s.split(delimiter);
      const val = parts[rule.partIndex];
      return val !== undefined && val.length > 0 ? val : null;
    }

    case 'coalesce': {
      for (const colId of rule.sourceColumnIds) {
        const raw = dataset.columnsById[colId]?.raw[rowIndex] ?? null;
        if (raw !== null && !(typeof raw === 'string' && raw.trim().length === 0)) {
          return raw;
        }
      }
      return rule.fallback.length > 0 ? rule.fallback : null;
    }
  }
}

export function createGuard(): RegexExecutionGuard {
  return createRegexExecutionGuard();
}
