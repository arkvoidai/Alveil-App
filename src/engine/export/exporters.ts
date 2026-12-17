import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { Cell } from '../types';
import type {
  CleaningTransformation,
  DerivedDatasetResult,
} from '../cleaning/types';
import type { ColumnarDataset, CsvDelimiterOption, EncodingOption } from '../import/types';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection on string cells:
 * any STRING beginning with =, +, -, @, tab, or carriage return gets prefixed with a leading `'`.
 * Numbers, booleans, and null remain untouched so true numeric cells remain numeric.
 */
export function neutralizeFormulaInjection(value: string): string {
  if (value.length === 0) {
    return value;
  }
  return FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
}

export function sanitizeCsvCellForExport(cell: Cell): string {
  if (cell === null || cell === undefined) {
    return '';
  }
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? String(cell) : '';
  }
  if (typeof cell === 'boolean') {
    return cell ? 'TRUE' : 'FALSE';
  }
  return neutralizeFormulaInjection(String(cell));
}

export function encodeTextToBytes(
  text: string,
  encoding: Exclude<EncodingOption, 'auto'>,
): Uint8Array {
  if (encoding === 'utf-8') {
    return new TextEncoder().encode(text);
  }
  if (encoding === 'utf-16le') {
    const out = new Uint8Array(2 + text.length * 2);
    out[0] = 0xff;
    out[1] = 0xfe;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      out[2 + i * 2] = code & 0xff;
      out[2 + i * 2 + 1] = (code >> 8) & 0xff;
    }
    return out;
  }
  if (encoding === 'utf-16be') {
    const out = new Uint8Array(2 + text.length * 2);
    out[0] = 0xfe;
    out[1] = 0xff;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      out[2 + i * 2] = (code >> 8) & 0xff;
      out[2 + i * 2 + 1] = code & 0xff;
    }
    return out;
  }

  // windows-1252 single-byte mapping with '?' fallback for out-of-range code points
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const cp = text.charCodeAt(i);
    out[i] = cp <= 0xff ? cp : 0x3f;
  }
  return out;
}

export interface CsvExportOptions {
  delimiter: Exclude<CsvDelimiterOption, 'auto'>;
  encoding: Exclude<EncodingOption, 'auto'>;
  includeUtf8Bom?: boolean;
}

export function buildCleanedCsvString(
  dataset: ColumnarDataset,
  delimiter: Exclude<CsvDelimiterOption, 'auto'> = ',',
): string {
  const headers = dataset.meta.columns.map((c) => neutralizeFormulaInjection(c.displayName));
  const rows: string[][] = [headers];

  for (let r = 0; r < dataset.rowCount; r += 1) {
    const row: string[] = new Array<string>(dataset.meta.columns.length);
    for (let c = 0; c < dataset.meta.columns.length; c += 1) {
      const colId = dataset.meta.columns[c]!.id;
      const cell = dataset.columnsById[colId]?.raw[r] ?? null;
      row[c] = sanitizeCsvCellForExport(cell);
    }
    rows.push(row);
  }

  return Papa.unparse(rows, { delimiter });
}

export function exportCleanedCsvBlob(
  dataset: ColumnarDataset,
  options: CsvExportOptions,
): Blob {
  const csv = buildCleanedCsvString(dataset, options.delimiter);
  if (options.encoding === 'utf-8' && options.includeUtf8Bom) {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const body = new TextEncoder().encode(csv);
    const combined = new Uint8Array(bom.length + body.length);
    combined.set(bom, 0);
    combined.set(body, bom.length);
    return new Blob([combined], { type: 'text/csv;charset=utf-8' });
  }
  const encoded = encodeTextToBytes(csv, options.encoding);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return new Blob([copy.buffer], { type: 'text/csv' });
}

/**
 * Builds a multi-sheet XLSX workbook:
 * 1. "Cleaned Data" — formula-injection protected strings, true numbers kept numeric
 * 2. "Transformation History" — full applied step audit trail
 * 3. "Rows Requiring Review" — unparseable/ambiguous rows + removed duplicate/blank rows
 */
export function buildCleanedXlsxWorkbook(
  derived: DerivedDatasetResult,
  appliedSteps: CleaningTransformation[],
): XLSX.WorkBook {
  const { dataset, rowsRequiringReview, removedRows } = derived;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Cleaned Data (construct cells explicitly so string injection is neutralized & numbers stay numeric)
  const dataSheet: XLSX.WorkSheet = {};
  const colCount = dataset.meta.columns.length;
  const totalRows = dataset.rowCount + 1;

  for (let c = 0; c < colCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    const headerVal = neutralizeFormulaInjection(dataset.meta.columns[c]!.displayName);
    dataSheet[addr] = { t: 's', v: headerVal };
  }

  for (let r = 0; r < dataset.rowCount; r += 1) {
    for (let c = 0; c < colCount; c += 1) {
      const colId = dataset.meta.columns[c]!.id;
      const cell = dataset.columnsById[colId]?.raw[r] ?? null;
      if (cell === null || cell === undefined) {
        continue;
      }
      const addr = XLSX.utils.encode_cell({ r: r + 1, c });
      if (typeof cell === 'number' && Number.isFinite(cell)) {
        dataSheet[addr] = { t: 'n', v: cell };
      } else if (typeof cell === 'boolean') {
        dataSheet[addr] = { t: 'b', v: cell };
      } else {
        const safeStr = neutralizeFormulaInjection(String(cell));
        dataSheet[addr] = { t: 's', v: safeStr };
      }
    }
  }

  dataSheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(0, totalRows - 1), c: Math.max(0, colCount - 1) },
  });
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Cleaned Data');

  // Sheet 2: Transformation History
  const historyRows: Array<Array<string | number>> = [
    [
      'Step #',
      'Operation',
      'Target Columns',
      'Summary',
      'Values Affected',
      'Unparseable',
      'Ambiguous',
      'Removed Rows',
      'Timestamp',
    ],
  ];

  appliedSteps.forEach((step, idx) => {
    const stats = derived.stepStatsByStepId[step.id] ?? step.stats;
    historyRows.push([
      idx + 1,
      step.operationType,
      step.targetColumnIds.join(', ') || 'Dataset',
      neutralizeFormulaInjection(step.summary),
      stats.affectedCount,
      stats.unparseableCount,
      stats.ambiguousCount,
      stats.removedRowCount,
      new Date(step.createdAt).toISOString(),
    ]);
  });

  const historySheet = XLSX.utils.aoa_to_sheet(historyRows);
  XLSX.utils.book_append_sheet(wb, historySheet, 'Transformation History');

  // Sheet 3: Rows Requiring Review
  const reviewRows: Array<Array<string | number>> = [
    ['Source Row #', 'Column / Scope', 'Category', 'Raw Value', 'Detail'],
  ];

  for (const issue of rowsRequiringReview) {
    reviewRows.push([
      issue.originalRowIndex + 1,
      neutralizeFormulaInjection(issue.columnName),
      issue.category,
      neutralizeFormulaInjection(issue.rawValue),
      neutralizeFormulaInjection(issue.detail),
    ]);
  }

  for (const removed of removedRows) {
    const preview = Object.values(removed.values)
      .filter((v) => v !== null && String(v).trim().length > 0)
      .slice(0, 3)
      .map((v) => String(v))
      .join(' | ');
    reviewRows.push([
      removed.originalRowIndex + 1,
      'Row removed',
      removed.reason,
      neutralizeFormulaInjection(preview),
      neutralizeFormulaInjection(removed.stepSummary),
    ]);
  }

  const reviewSheet = XLSX.utils.aoa_to_sheet(reviewRows);
  XLSX.utils.book_append_sheet(wb, reviewSheet, 'Rows Requiring Review');

  return wb;
}

export function exportCleanedXlsxBlob(
  derived: DerivedDatasetResult,
  appliedSteps: CleaningTransformation[],
): Blob {
  const wb = buildCleanedXlsxWorkbook(derived, appliedSteps);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
