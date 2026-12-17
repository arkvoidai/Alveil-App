import * as XLSX from 'xlsx';
import type { Cell, ImportWarning } from '../types';
import {
  AlveilImportError,
  type ParsedFileInspection,
  type SheetCandidate,
} from './types';
import { detectSuggestedHeaderRow } from './warnings';
import { inspectZipCentralDirectory } from './zipGuard';

export interface ParsedXlsxSheetGrid {
  sheetName: string;
  rawRows: Cell[][];
  displayTextRows: (string | undefined)[][];
  formulaRows: (string | undefined)[][];
  hasFormulas: boolean;
  hasMergedCells: boolean;
  formulaCount: number;
  unsupportedErrorCells: number;
}

export interface ParsedXlsxWorkbook {
  inspection: ParsedFileInspection;
  sheetsByName: Record<string, ParsedXlsxSheetGrid>;
}

function readSheetGrid(
  worksheet: XLSX.WorkSheet,
  sheetName: string,
): ParsedXlsxSheetGrid {
  const ref = worksheet['!ref'];
  if (!ref) {
    return {
      sheetName,
      rawRows: [],
      displayTextRows: [],
      formulaRows: [],
      hasFormulas: false,
      hasMergedCells: false,
      formulaCount: 0,
      unsupportedErrorCells: 0,
    };
  }

  const range = XLSX.utils.decode_range(ref);
  const colCount = Math.max(0, range.e.c - range.s.c + 1);

  const rawRows: Cell[][] = [];
  const displayTextRows: (string | undefined)[][] = [];
  const formulaRows: (string | undefined)[][] = [];
  let formulaCount = 0;
  let unsupportedErrorCells = 0;

  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const rawRow: Cell[] = new Array<Cell>(colCount).fill(null);
    const dispRow: (string | undefined)[] = new Array<string | undefined>(
      colCount,
    ).fill(undefined);
    const formRow: (string | undefined)[] = new Array<string | undefined>(
      colCount,
    ).fill(undefined);

    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = worksheet[addr] as XLSX.CellObject | undefined;
      if (!cell) {
        continue;
      }
      const localCol = c - range.s.c;

      // Preserve formula text without ever executing formulas
      if (cell.f) {
        formRow[localCol] = `=${cell.f}`;
        formulaCount += 1;
      }

      if (cell.t === 'e') {
        unsupportedErrorCells += 1;
        rawRow[localCol] = cell.w ?? '#ERROR!';
        dispRow[localCol] = cell.w ?? '#ERROR!';
        continue;
      }

      if (cell.t === 'z') {
        rawRow[localCol] = null;
        continue;
      }

      const rawVal = cell.v;
      if (rawVal === undefined || rawVal === null) {
        rawRow[localCol] = null;
      } else if (
        typeof rawVal === 'string' ||
        typeof rawVal === 'number' ||
        typeof rawVal === 'boolean'
      ) {
        rawRow[localCol] = rawVal;
      } else {
        rawRow[localCol] = String(rawVal);
      }

      if (typeof cell.w === 'string' && cell.w.length > 0) {
        dispRow[localCol] = cell.w;
      }
    }

    rawRows.push(rawRow);
    displayTextRows.push(dispRow);
    formulaRows.push(formRow);
  }

  // Trim trailing completely empty rows
  while (rawRows.length > 0) {
    const last = rawRows[rawRows.length - 1];
    if (
      last &&
      last.every((cell) => cell === null || String(cell).trim().length === 0)
    ) {
      rawRows.pop();
      displayTextRows.pop();
      formulaRows.pop();
    } else {
      break;
    }
  }

  const merges = worksheet['!merges'];
  const hasMergedCells = Array.isArray(merges) && merges.length > 0;

  return {
    sheetName,
    rawRows,
    displayTextRows,
    formulaRows,
    hasFormulas: formulaCount > 0,
    hasMergedCells,
    formulaCount,
    unsupportedErrorCells,
  };
}

/**
 * Inspects and parses an XLSX workbook safely:
 * 1. Rejects .xlsm extensions immediately.
 * 2. Inspects the ZIP central directory for zip-bombs & embedded VBA macros before decompression.
 * 3. Parses using SheetJS 0.20.3 (Apache 2.0) preserving both raw cached values, formatted displayText, and formula text.
 */
export function parseXlsxWorkbookBuffer(
  fileId: string,
  filename: string,
  bytes: Uint8Array,
  lastModifiedAt: number,
  onProgress?: (percent: number, processedRows: number) => void,
): ParsedXlsxWorkbook {
  const lowerName = filename.toLowerCase();
  if (lowerName.endsWith('.xlsm')) {
    throw new AlveilImportError({
      code: 'MACRO_REJECTED',
      filename,
      whatHappened: `Macro-enabled workbook "${filename}" (.xlsm) was rejected.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Save a copy as a standard .xlsx workbook without macros or export sheets to CSV.',
    });
  }

  if (bytes.byteLength === 0) {
    throw new AlveilImportError({
      code: 'EMPTY_FILE',
      filename,
      whatHappened: `"${filename}" is empty (0 bytes).`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Select a non-empty .xlsx workbook.',
    });
  }

  const zipSummary = inspectZipCentralDirectory(bytes, filename);
  if (zipSummary.hasVbaMacroProject) {
    throw new AlveilImportError({
      code: 'MACRO_REJECTED',
      filename,
      whatHappened: `"${filename}" contains an embedded VBA macro project (xl/vbaProject.bin) and was rejected.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Remove macros and save as a clean .xlsx file before importing.',
    });
  }

  if (onProgress) {
    onProgress(20, 0);
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: 'array',
      cellFormula: true,
      cellNF: true,
      cellText: true,
      cellDates: false,
      cellStyles: false,
    });
  } catch (err) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename,
      whatHappened: `Failed to read "${filename}": ${err instanceof Error ? err.message : 'invalid workbook structure'}.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Verify the workbook is not password-protected or corrupted and try again.',
    });
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new AlveilImportError({
      code: 'EMPTY_FILE',
      filename,
      whatHappened: `"${filename}" contains no worksheets.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Verify the workbook contains at least one worksheet.',
    });
  }

  const sheets: SheetCandidate[] = [];
  const sheetsByName: Record<string, ParsedXlsxSheetGrid> = {};
  const warnings: ImportWarning[] = [];
  let totalProcessedRows = 0;

  workbook.SheetNames.forEach((sheetName, idx) => {
    const ws = workbook.Sheets[sheetName];
    if (!ws) {
      return;
    }
    const grid = readSheetGrid(ws, sheetName);
    sheetsByName[sheetName] = grid;
    totalProcessedRows += grid.rawRows.length;

    const isBlank =
      grid.rawRows.length === 0 ||
      grid.rawRows.every((row) =>
        row.every((c) => c === null || String(c).trim().length === 0),
      );

    const maxCols = grid.rawRows.reduce((m, r) => Math.max(m, r.length), 0);
    const suggestedHeaderRow = detectSuggestedHeaderRow(grid.rawRows);

    if (grid.hasFormulas) {
      warnings.push({
        id: `warn-formula-${idx}`,
        code: 'FORMULA_CACHED_VALUE',
        message: `Sheet "${sheetName}" contains ${grid.formulaCount} formula cell(s). Cached values and formula expressions are preserved without executing formulas.`,
      });
    }
    if (grid.hasMergedCells) {
      warnings.push({
        id: `warn-merges-${idx}`,
        code: 'MERGED_CELLS_FLATTENED',
        message: `Sheet "${sheetName}" includes merged cell ranges; merged cells flatten to their top-left cell value.`,
      });
    }
    if (grid.unsupportedErrorCells > 0) {
      warnings.push({
        id: `warn-errors-${idx}`,
        code: 'FORMULA_CACHED_VALUE',
        message: `Sheet "${sheetName}" contains ${grid.unsupportedErrorCells} Excel error cell(s) (e.g. #N/A or #REF!), preserved as text.`,
      });
    }

    sheets.push({
      sheetName,
      estimatedRows: grid.rawRows.length,
      estimatedCols: maxCols,
      previewRows: grid.rawRows.slice(0, 25),
      previewDisplayText: grid.displayTextRows.slice(0, 25),
      previewFormulas: grid.formulaRows.slice(0, 25),
      suggestedHeaderRow,
      hasFormulas: grid.hasFormulas,
      hasMergedCells: grid.hasMergedCells,
      isBlank,
    });

    if (onProgress) {
      const pct = Math.min(
        98,
        25 + Math.round(((idx + 1) / workbook.SheetNames.length) * 73),
      );
      onProgress(pct, totalProcessedRows);
    }
  });

  if (onProgress) {
    onProgress(100, totalProcessedRows);
  }

  return {
    inspection: {
      fileId,
      filename,
      format: 'xlsx',
      byteSize: bytes.byteLength,
      lastModifiedAt,
      sheets,
      warnings,
    },
    sheetsByName,
  };
}
