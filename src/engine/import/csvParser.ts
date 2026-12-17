import Papa from 'papaparse';
import {
  decodeUtf16,
  decodeUtf8Strict,
  decodeWindows1252,
} from '../../core/model/encoding';
import type { Cell, Column, ColumnId, Dataset, DatasetId, ImportWarning } from '../types';
import {
  AlveilImportError,
  createColumnarDataset,
  type ColumnarDataset,
  type ColumnStorage,
  type CsvDelimiterOption,
  type EncodingOption,
  type ParsedFileInspection,
  type SheetCandidate,
} from './types';
import {
  buildSheetQualityWarnings,
  detectSuggestedHeaderRow,
  inferColumnTypeFromValues,
  resolveHeaderRow,
} from './warnings';

export interface DecodedTextResult {
  text: string;
  encoding: string;
  fallbackUsed: boolean;
}

export function decodeBytesWithEncoding(
  bytes: Uint8Array,
  override: EncodingOption = 'auto',
): DecodedTextResult {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: decodeUtf8Strict(bytes.subarray(3), false) ?? '',
      encoding: 'UTF-8 (BOM)',
      fallbackUsed: false,
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: decodeUtf16(bytes.subarray(2), true),
      encoding: 'UTF-16LE',
      fallbackUsed: false,
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: decodeUtf16(bytes.subarray(2), false),
      encoding: 'UTF-16BE',
      fallbackUsed: false,
    };
  }

  if (override !== 'auto') {
    if (override === 'utf-16le') {
      return { text: decodeUtf16(bytes, true), encoding: 'UTF-16LE', fallbackUsed: false };
    }
    if (override === 'utf-16be') {
      return { text: decodeUtf16(bytes, false), encoding: 'UTF-16BE', fallbackUsed: false };
    }
    if (override === 'windows-1252') {
      return { text: decodeWindows1252(bytes), encoding: 'WINDOWS-1252', fallbackUsed: false };
    }
    return {
      text: decodeUtf8Strict(bytes, false) ?? '',
      encoding: 'UTF-8',
      fallbackUsed: false,
    };
  }

  const strictText = decodeUtf8Strict(bytes, true);
  if (strictText !== null) {
    return {
      text: strictText,
      encoding: 'UTF-8',
      fallbackUsed: false,
    };
  }

  return {
    text: decodeWindows1252(bytes),
    encoding: 'Windows-1252',
    fallbackUsed: true,
  };
}

export function detectCsvDelimiter(sampleText: string): string {
  const candidates = [',', ';', '\t', '|'];
  const lines = sampleText
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim().length > 0)
    .slice(0, 12);

  if (lines.length === 0) {
    return ',';
  }

  let bestDelimiter = ',';
  let bestScore = -1;

  for (const delimiter of candidates) {
    const counts = lines.map((line) => {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            i += 1;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          count += 1;
        }
      }
      return count;
    });

    const first = counts[0] ?? 0;
    if (first === 0) {
      continue;
    }
    const consistent = counts.filter((c) => c === first).length;
    const score = consistent * 10 + first;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delimiter;
    }
  }

  return bestDelimiter;
}

function normalizeCsvCell(raw: unknown): Cell {
  if (raw === null || raw === undefined) {
    return null;
  }
  const str = String(raw);
  if (str.length === 0) {
    return null;
  }
  // Keep raw string intact (preserves leading zeros like "00417")
  return str;
}

export function parseCsvRowsChunked(
  text: string,
  delimiterOverride: CsvDelimiterOption,
  onProgress?: (percent: number, processedRows: number) => void,
): { rows: Cell[][]; delimiter: string; errors: string[] } {
  const delimiter =
    delimiterOverride === 'auto'
      ? detectCsvDelimiter(text.slice(0, 32_768))
      : delimiterOverride;

  const rows: Cell[][] = [];
  const errors: string[] = [];
  const totalBytes = Math.max(1, text.length);

  const config = {
    delimiter,
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    chunkSize: 256 * 1024,
    chunk: (results: Papa.ParseResult<string[]>) => {
      for (const rawRow of results.data) {
        if (!Array.isArray(rawRow)) {
          continue;
        }
        // Skip single trailing blank line caused by final newline
        if (
          rawRow.length === 1 &&
          rawRow[0] === '' &&
          results.meta.cursor >= text.length
        ) {
          continue;
        }
        rows.push(rawRow.map(normalizeCsvCell));
      }
      for (const err of results.errors) {
        errors.push(`Row ${err.row ?? '?'}: ${err.message}`);
      }
      if (onProgress) {
        const pct = Math.min(98, Math.round((results.meta.cursor / totalBytes) * 100));
        onProgress(pct, rows.length);
      }
    },
  } as unknown as Papa.ParseConfig<string[]>;

  Papa.parse<string[]>(text, config);

  if (onProgress) {
    onProgress(100, rows.length);
  }

  return { rows, delimiter, errors };
}

export function inspectCsvBuffer(
  fileId: string,
  filename: string,
  bytes: Uint8Array,
  lastModifiedAt: number,
  delimiterOverride: CsvDelimiterOption = 'auto',
  encodingOverride: EncodingOption = 'auto',
): { inspection: ParsedFileInspection; rawRows: Cell[][] } {
  if (bytes.byteLength === 0) {
    throw new AlveilImportError({
      code: 'EMPTY_FILE',
      filename,
      whatHappened: `"${filename}" is empty (0 bytes).`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Select a CSV or TSV file containing header and data rows.',
    });
  }

  const decoded = decodeBytesWithEncoding(bytes, encodingOverride);
  const format = filename.toLowerCase().endsWith('.tsv') ? 'tsv' : 'csv';
  const effectiveDelimiter: CsvDelimiterOption =
    delimiterOverride === 'auto' && format === 'tsv' ? '\t' : delimiterOverride;

  const { rows, delimiter, errors } = parseCsvRowsChunked(
    decoded.text,
    effectiveDelimiter,
  );

  const nonEmptyRows = rows.filter((r) =>
    r.some((c) => c !== null && String(c).trim().length > 0),
  );

  if (nonEmptyRows.length === 0) {
    throw new AlveilImportError({
      code: 'EMPTY_FILE',
      filename,
      whatHappened: `"${filename}" contains no readable rows.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Check that the file has at least one row of values.',
    });
  }

  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const suggestedHeaderRow = detectSuggestedHeaderRow(rows);
  const sheetCandidate: SheetCandidate = {
    sheetName: 'CSV Data',
    estimatedRows: rows.length,
    estimatedCols: maxCols,
    previewRows: rows.slice(0, 25),
    suggestedHeaderRow,
    hasFormulas: false,
    hasMergedCells: false,
    isBlank: nonEmptyRows.length === 0,
  };

  const warnings: ImportWarning[] = [];
  if (decoded.fallbackUsed) {
    warnings.push({
      id: 'warn-encoding-fallback',
      code: 'ENCODING_FALLBACK',
      message:
        'Non-UTF-8 byte sequence detected; decoded automatically using Windows-1252. You can override encoding if characters look wrong.',
    });
  }
  if (errors.length > 0) {
    warnings.push({
      id: 'warn-csv-quotes',
      code: 'JAGGED_ROWS',
      message: `${errors.length} CSV formatting notice(s): ${errors[0]}`,
    });
  }

  return {
    inspection: {
      fileId,
      filename,
      format,
      byteSize: bytes.byteLength,
      lastModifiedAt,
      detectedDelimiter: delimiter,
      detectedEncoding: decoded.encoding,
      sheets: [sheetCandidate],
      warnings,
    },
    rawRows: rows,
  };
}

export function buildColumnarDatasetFromGrid(params: {
  datasetId: DatasetId;
  filename: string;
  format: 'csv' | 'tsv' | 'xlsx';
  sheetName: string | null;
  byteSize: number;
  lastModifiedAt?: number;
  delimiter?: string;
  encoding?: string;
  importedVia: 'file-picker' | 'dropzone' | 'sample';
  rawRows: Cell[][];
  displayTextRows?: (string | undefined)[][];
  formulaRows?: (string | undefined)[][];
  headerRowIndex: number;
  columnNames: string[];
  extraWarnings?: ImportWarning[];
}): ColumnarDataset {
  const {
    datasetId,
    filename,
    format,
    sheetName,
    byteSize,
    lastModifiedAt,
    delimiter,
    encoding,
    importedVia,
    rawRows,
    displayTextRows,
    formulaRows,
    headerRowIndex,
    columnNames,
    extraWarnings = [],
  } = params;

  const headerRow = rawRows[headerRowIndex] ?? [];
  const dataRowCount = Math.max(0, rawRows.length - headerRowIndex - 1);
  const colCount = Math.max(
    columnNames.length,
    rawRows.reduce((m, r) => Math.max(m, r.length), 0),
  );

  const resolvedHeaders = resolveHeaderRow(headerRow, colCount);
  const finalNames = resolvedHeaders.map((item, idx) => {
    const custom = columnNames[idx]?.trim();
    return custom && custom.length > 0 ? custom : item.resolvedName;
  });

  const columns: Column[] = [];
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<
    ColumnId,
    ColumnStorage
  >;

  for (let c = 0; c < colCount; c += 1) {
    const colId = `${datasetId}-col-${c}` as ColumnId;
    const rawCol: Cell[] = new Array<Cell>(dataRowCount);
    let hasDisplay = false;
    let hasFormula = false;

    for (let r = 0; r < dataRowCount; r += 1) {
      const sourceRowIdx = headerRowIndex + 1 + r;
      const cell = rawRows[sourceRowIdx]?.[c] ?? null;
      rawCol[r] = cell;
      if (displayTextRows?.[sourceRowIdx]?.[c] !== undefined) {
        hasDisplay = true;
      }
      if (formulaRows?.[sourceRowIdx]?.[c] !== undefined) {
        hasFormula = true;
      }
    }

    const displayCol = hasDisplay
      ? new Array<string | undefined>(dataRowCount)
      : undefined;
    const formulaCol = hasFormula
      ? new Array<string | undefined>(dataRowCount)
      : undefined;

    if (displayCol || formulaCol) {
      for (let r = 0; r < dataRowCount; r += 1) {
        const sourceRowIdx = headerRowIndex + 1 + r;
        if (displayCol) {
          displayCol[r] = displayTextRows?.[sourceRowIdx]?.[c];
        }
        if (formulaCol) {
          formulaCol[r] = formulaRows?.[sourceRowIdx]?.[c];
        }
      }
    }

    storage[colId] = {
      columnId: colId,
      raw: rawCol,
      displayText: displayCol,
      formula: formulaCol,
    };

    const inferred = inferColumnTypeFromValues(rawCol);
    const nullCount = rawCol.reduce<number>(
      (acc, val) =>
        val === null || (typeof val === 'string' && val.trim().length === 0)
          ? acc + 1
          : acc,
      0,
    );

    const sampleValues = rawCol
      .filter((v) => v !== null)
      .slice(0, 5)
      .map((v) => ({ raw: v }));

    columns.push({
      id: colId,
      originalName: resolvedHeaders[c]?.originalName ?? finalNames[c] ?? `Column_${c + 1}`,
      displayName: finalNames[c] ?? `Column_${c + 1}`,
      position: c,
      inferredType: inferred.inferredType,
      confirmedType: null,
      nullCount,
      sampleValues,
    });
  }

  const qualityWarnings = buildSheetQualityWarnings(
    rawRows,
    headerRowIndex,
    resolvedHeaders,
  );

  const meta: Dataset = {
    id: datasetId,
    sourceFilename: filename,
    format,
    sheetName,
    columns,
    rowCount: dataRowCount,
    createdAt: Date.now(),
    warnings: [...extraWarnings, ...qualityWarnings],
    provenance: {
      byteSize,
      lastModifiedAt,
      delimiter,
      encoding,
      importedVia,
    },
  };

  return createColumnarDataset(meta, columns, storage);
}
