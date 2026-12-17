/// <reference lib="webworker" />

import type { Cell, DatasetId } from '../engine/types';
import {
  AlveilImportError,
  type ColumnarDataset,
  type CsvDelimiterOption,
  type EncodingOption,
  type ImportErrorPayload,
  type ParsedFileInspection,
} from '../engine/import/types';
import {
  buildColumnarDatasetFromGrid,
  inspectCsvBuffer,
} from '../engine/import/csvParser';
import {
  parseXlsxWorkbookBuffer,
  type ParsedXlsxSheetGrid,
} from '../engine/import/xlsxParser';
import type { ImportWorkerRequest, ImportWorkerResponse } from './messages';

interface CachedFileSession {
  fileId: string;
  filename: string;
  format: 'csv' | 'tsv' | 'xlsx';
  bytes: Uint8Array;
  lastModifiedAt: number;
  inspection: ParsedFileInspection;
  csvRawRows?: Cell[][];
  xlsxSheets?: Record<string, ParsedXlsxSheetGrid>;
}

const sessionCache = new Map<string, CachedFileSession>();

function post(msg: ImportWorkerResponse): void {
  self.postMessage(msg);
}

function toImportErrorPayload(err: unknown, filename: string): ImportErrorPayload {
  if (err instanceof AlveilImportError) {
    return err.payload;
  }
  const detail = err instanceof Error ? err.message : 'Unexpected parsing error.';
  return {
    code: 'PARSE_FAILED',
    filename,
    whatHappened: `Failed to parse "${filename}": ${detail}`,
    sourceUnchangedNote: 'Your source file on disk was not modified.',
    nextStep: 'Verify the file is a valid UTF-8/Windows-1252 CSV/TSV or unencrypted .xlsx workbook and retry.',
  };
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function handleInspectFile(req: Extract<ImportWorkerRequest, { type: 'inspect-file' }>): void {
  const ext = getFileExtension(req.filename);
  const bytes = new Uint8Array(req.buffer);

  post({
    type: 'progress',
    requestId: req.requestId,
    stage: 'parsing',
    percent: 10,
    processedRows: 0,
  });

  if (ext === '.xlsm') {
    throw new AlveilImportError({
      code: 'MACRO_REJECTED',
      filename: req.filename,
      whatHappened: `Macro-enabled workbook "${req.filename}" (.xlsm) cannot be imported for safety.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Save a macro-free copy as .xlsx or export worksheets to .csv before importing.',
    });
  }

  if (ext === '.csv' || ext === '.tsv') {
    const delimiterOpt: CsvDelimiterOption = req.delimiterOverride ?? 'auto';
    const encodingOpt: EncodingOption = req.encodingOverride ?? 'auto';

    const { inspection, rawRows } = inspectCsvBuffer(
      req.fileId,
      req.filename,
      bytes,
      req.lastModifiedAt,
      delimiterOpt,
      encodingOpt,
    );

    sessionCache.set(req.fileId, {
      fileId: req.fileId,
      filename: req.filename,
      format: ext === '.tsv' ? 'tsv' : 'csv',
      bytes,
      lastModifiedAt: req.lastModifiedAt,
      inspection,
      csvRawRows: rawRows,
    });

    post({
      type: 'progress',
      requestId: req.requestId,
      stage: 'inferring',
      percent: 100,
      processedRows: rawRows.length,
    });

    post({
      type: 'inspect-complete',
      requestId: req.requestId,
      inspection,
    });
    return;
  }

  if (ext === '.xlsx') {
    const parsed = parseXlsxWorkbookBuffer(
      req.fileId,
      req.filename,
      bytes,
      req.lastModifiedAt,
      (percent, processedRows) => {
        post({
          type: 'progress',
          requestId: req.requestId,
          stage: 'parsing',
          percent,
          processedRows,
        });
      },
    );

    sessionCache.set(req.fileId, {
      fileId: req.fileId,
      filename: req.filename,
      format: 'xlsx',
      bytes,
      lastModifiedAt: req.lastModifiedAt,
      inspection: parsed.inspection,
      xlsxSheets: parsed.sheetsByName,
    });

    post({
      type: 'inspect-complete',
      requestId: req.requestId,
      inspection: parsed.inspection,
    });
    return;
  }

  throw new AlveilImportError({
    code: 'UNSUPPORTED_FORMAT',
    filename: req.filename,
    whatHappened: `Unsupported file extension "${ext || '(none)'}" for "${req.filename}".`,
    sourceUnchangedNote: 'Your source file on disk was not modified.',
    nextStep: 'Export or save the file as .csv, .tsv, or .xlsx and try again.',
  });
}

function handleReparseCsv(req: Extract<ImportWorkerRequest, { type: 'reparse-csv' }>): void {
  const cached = sessionCache.get(req.fileId);
  if (!cached) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename: 'unknown',
      whatHappened: 'The temporary file buffer expired or was cleared.',
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Select the CSV/TSV file again to inspect it.',
    });
  }

  const { inspection, rawRows } = inspectCsvBuffer(
    cached.fileId,
    cached.filename,
    cached.bytes,
    cached.lastModifiedAt,
    req.delimiterOverride,
    req.encodingOverride,
  );

  cached.inspection = inspection;
  cached.csvRawRows = rawRows;

  post({
    type: 'inspect-complete',
    requestId: req.requestId,
    inspection,
  });
}

function handleFinalizeImport(req: Extract<ImportWorkerRequest, { type: 'finalize-import' }>): void {
  const cached = sessionCache.get(req.fileId);
  if (!cached) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename: 'unknown',
      whatHappened: 'Cannot finalize import because the inspected file session is no longer in worker memory.',
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Re-select the file to restart import.',
    });
  }

  const builtDatasets: ColumnarDataset[] = [];
  const totalSheets = Math.max(1, req.sheets.length);

  req.sheets.forEach((sheetCfg, idx) => {
    post({
      type: 'progress',
      requestId: req.requestId,
      stage: 'inferring',
      percent: Math.round(((idx + 0.5) / totalSheets) * 90),
      processedRows: 0,
    });

    const datasetId = `ds-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${idx}` as DatasetId;

    if (cached.format === 'csv' || cached.format === 'tsv') {
      const rawRows = cached.csvRawRows ?? [];
      const ds = buildColumnarDatasetFromGrid({
        datasetId,
        filename: cached.filename,
        format: cached.format,
        sheetName: null,
        byteSize: cached.bytes.byteLength,
        lastModifiedAt: cached.lastModifiedAt,
        delimiter: cached.inspection.detectedDelimiter,
        encoding: cached.inspection.detectedEncoding,
        importedVia: req.importedVia,
        rawRows,
        headerRowIndex: sheetCfg.headerRowIndex,
        columnNames: sheetCfg.columnNames,
        extraWarnings: cached.inspection.warnings,
      });
      builtDatasets.push(ds);
    } else {
      const grid = cached.xlsxSheets?.[sheetCfg.sheetName];
      if (!grid) {
        throw new AlveilImportError({
          code: 'PARSE_FAILED',
          filename: cached.filename,
          sheetName: sheetCfg.sheetName,
          whatHappened: `Worksheet "${sheetCfg.sheetName}" was not found inside "${cached.filename}".`,
          sourceUnchangedNote: 'Your source file on disk was not modified.',
          nextStep: 'Re-open the file and choose an existing worksheet.',
        });
      }

      const sheetWarnings = cached.inspection.warnings.filter(
        (w) => !w.message.includes('Sheet "') || w.message.includes(`Sheet "${sheetCfg.sheetName}"`),
      );

      const ds = buildColumnarDatasetFromGrid({
        datasetId,
        filename: cached.filename,
        format: 'xlsx',
        sheetName: sheetCfg.sheetName,
        byteSize: cached.bytes.byteLength,
        lastModifiedAt: cached.lastModifiedAt,
        importedVia: req.importedVia,
        rawRows: grid.rawRows,
        displayTextRows: grid.displayTextRows,
        formulaRows: grid.formulaRows,
        headerRowIndex: sheetCfg.headerRowIndex,
        columnNames: sheetCfg.columnNames,
        extraWarnings: sheetWarnings,
      });
      builtDatasets.push(ds);
    }
  });

  sessionCache.delete(req.fileId);

  post({
    type: 'progress',
    requestId: req.requestId,
    stage: 'inferring',
    percent: 100,
    processedRows: builtDatasets.reduce((sum, d) => sum + d.rowCount, 0),
  });

  post({
    type: 'finalize-complete',
    requestId: req.requestId,
    datasets: builtDatasets,
  });
}

self.onmessage = (event: MessageEvent<ImportWorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'inspect-file':
        handleInspectFile(req);
        break;
      case 'reparse-csv':
        handleReparseCsv(req);
        break;
      case 'finalize-import':
        handleFinalizeImport(req);
        break;
      case 'release-file':
        sessionCache.delete(req.fileId);
        post({ type: 'released', requestId: req.requestId, fileId: req.fileId });
        break;
    }
  } catch (err) {
    const fallbackName = req.type === 'inspect-file' ? req.filename : 'spreadsheet';
    post({
      type: 'error',
      requestId: req.requestId,
      error: toImportErrorPayload(err, fallbackName),
    });
  }
};
