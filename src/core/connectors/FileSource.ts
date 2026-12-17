import { z } from 'zod';
import {
  buildColumnarDatasetFromGrid,
  inspectCsvBuffer,
} from '../../engine/import/csvParser';
import { AlveilImportError } from '../../engine/import/types';
import { resolveHeaderRow } from '../../engine/import/warnings';
import { parseXlsxWorkbookBuffer } from '../../engine/import/xlsxParser';
import type { DatasetId } from '../../engine/types';
import type { DatasetVersion } from '../model/DatasetVersion';
import { PlatformError } from '../model/types';
import type { ExecContext } from '../engine/Operation';
import { columnarDatasetToDatasetVersion } from '../engine/VersionBridge';
import type { SourceConnector } from './Connector';

export const FileSourceSheetSelectionSchema = z.object({
  sheetName: z.string().optional(),
  headerRowIndex: z.number().int().min(0).optional(),
  columnNames: z.array(z.string()).optional(),
});

export const FileSourceConfigSchema = z.object({
  filename: z.string().min(1),
  bytes: z.custom<Uint8Array>((v) => v instanceof Uint8Array, {
    message: 'Expected Uint8Array file contents.',
  }),
  lastModifiedAt: z.number().optional(),
  importedVia: z.enum(['file-picker', 'dropzone', 'sample']).default('file-picker'),
  delimiter: z.enum(['auto', ',', ';', '\t', '|']).default('auto'),
  encoding: z
    .enum(['auto', 'utf-8', 'utf-16le', 'utf-16be', 'windows-1252'])
    .default('auto'),
  sheetSelection: FileSourceSheetSelectionSchema.optional(),
  versionIdOverride: z.string().optional(),
});

export type FileSourceConfig = z.infer<typeof FileSourceConfigSchema>;

function detectFormat(filename: string): 'csv' | 'tsv' | 'xlsx' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return 'xlsx';
  }
  if (lower.endsWith('.xlsm')) {
    throw new PlatformError({
      code: 'MACRO_REJECTED',
      title: 'Macro-enabled workbook rejected',
      whatHappened: `"${filename}" uses .xlsm macro format and cannot be imported safely.`,
      whatIsUntouched: 'Your workspace datasets and source file remain untouched.',
      nextStep: 'Save the workbook as .xlsx (without macros) or .csv and retry.',
    });
  }
  if (lower.endsWith('.tsv')) {
    return 'tsv';
  }
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    return 'csv';
  }
  throw new PlatformError({
    code: 'UNSUPPORTED_FORMAT',
    title: 'Unsupported file type',
    whatHappened: `"${filename}" is not a supported CSV, TSV, or XLSX file.`,
    whatIsUntouched: 'No file data was modified or added to the workspace.',
    nextStep: 'Choose a .csv, .tsv, or .xlsx spreadsheet.',
  });
}

function wrapImportError(err: unknown, filename: string): PlatformError {
  if (err instanceof PlatformError) {
    return err;
  }
  if (err instanceof AlveilImportError) {
    return new PlatformError({
      code: err.payload.code,
      title: 'File import failed',
      whatHappened: err.payload.whatHappened,
      whatIsUntouched: err.payload.sourceUnchangedNote,
      nextStep: err.payload.nextStep,
    });
  }
  return new PlatformError({
    code: 'PARSE_FAILED',
    title: 'File import failed',
    whatHappened:
      err instanceof Error ? err.message : `Could not read "${filename}".`,
    whatIsUntouched: 'Your workspace versions and source file remain untouched.',
    nextStep: 'Verify the file is valid CSV, TSV, or XLSX and try again.',
  });
}

export class FileSourceConnector implements SourceConnector<FileSourceConfig> {
  public readonly id = 'connector.file';
  public readonly title = 'CSV, TSV & Excel Workbook Source';
  public readonly status = 'ready' as const;

  public async read(
    config: FileSourceConfig,
    ctx: ExecContext,
  ): Promise<DatasetVersion> {
    ctx.assertNotAborted();
    const versionId = config.versionIdOverride ?? ctx.idGen.next('ver');
    const format = detectFormat(config.filename);

    try {
      if (format === 'xlsx') {
        const parsed = parseXlsxWorkbookBuffer(
          versionId,
          config.filename,
          config.bytes,
          config.lastModifiedAt ?? ctx.idGen.now(),
          (percent, processedRows) => {
            ctx.assertNotAborted();
            ctx.emitProgress({
              stage: 'parsing-xlsx',
              processed: processedRows,
              total: null,
              percent,
              detail: config.filename,
            });
          },
        );

        const targetSheetName =
          config.sheetSelection?.sheetName &&
          parsed.sheetsByName[config.sheetSelection.sheetName]
            ? config.sheetSelection.sheetName
            : parsed.inspection.sheets.find((s) => !s.isBlank)?.sheetName ??
              parsed.inspection.sheets[0]?.sheetName;

        if (!targetSheetName) {
          throw new PlatformError({
            code: 'EMPTY_FILE',
            title: 'Empty workbook',
            whatHappened: `"${config.filename}" has no readable worksheets.`,
            whatIsUntouched: 'Workspace remains unchanged.',
            nextStep: 'Ensure the workbook contains at least one sheet with data.',
          });
        }

        const sheetGrid = parsed.sheetsByName[targetSheetName]!;
        const sheetCandidate = parsed.inspection.sheets.find(
          (s) => s.sheetName === targetSheetName,
        );
        const headerRowIdx =
          config.sheetSelection?.headerRowIndex ??
          sheetCandidate?.suggestedHeaderRow ??
          0;
        const headerRow = sheetGrid.rawRows[headerRowIdx] ?? [];
        const maxCols = sheetGrid.rawRows.reduce(
          (m, r) => Math.max(m, r.length),
          headerRow.length,
        );
        const resolvedNames = resolveHeaderRow(headerRow, maxCols).map(
          (h, idx) => config.sheetSelection?.columnNames?.[idx] ?? h.resolvedName,
        );

        const ds = buildColumnarDatasetFromGrid({
          datasetId: versionId as DatasetId,
          filename: config.filename,
          format: 'xlsx',
          sheetName: targetSheetName,
          byteSize: config.bytes.byteLength,
          lastModifiedAt: config.lastModifiedAt ?? ctx.idGen.now(),
          importedVia: config.importedVia,
          rawRows: sheetGrid.rawRows,
          displayTextRows: sheetGrid.displayTextRows,
          formulaRows: sheetGrid.formulaRows,
          headerRowIndex: headerRowIdx,
          columnNames: resolvedNames,
          extraWarnings: parsed.inspection.warnings,
        });

        const version = columnarDatasetToDatasetVersion({
          dataset: ds,
          versionId,
          label: `${config.filename} (${targetSheetName})`,
          parentIds: [],
          rootVersionId: versionId,
          operationRunId: ctx.runId,
          headerRowIndex: headerRowIdx,
          lineage: {
            kind: 'root',
            origin: {
              filename: config.filename,
              sheetName: targetSheetName,
              format: 'xlsx',
              headerRowIndex: headerRowIdx,
              byteSize: config.bytes.byteLength,
              lastModifiedAt: config.lastModifiedAt,
              importedVia: config.importedVia,
            },
          },
          createdAt: ctx.idGen.now(),
        });

        ctx.assertMemoryBudget(version.estimateMemoryBytes(), config.filename);
        return version;
      }

      // CSV / TSV
      const { inspection, rawRows } = inspectCsvBuffer(
        versionId,
        config.filename,
        config.bytes,
        config.lastModifiedAt ?? ctx.idGen.now(),
        config.delimiter,
        config.encoding,
      );

      ctx.assertNotAborted();
      const candidate = inspection.sheets[0]!;
      const headerRowIdx =
        config.sheetSelection?.headerRowIndex ?? candidate.suggestedHeaderRow;
      const headerRow = rawRows[headerRowIdx] ?? [];
      const maxCols = rawRows.reduce(
        (m, r) => Math.max(m, r.length),
        headerRow.length,
      );
      const resolvedNames = resolveHeaderRow(headerRow, maxCols).map(
        (h, idx) => config.sheetSelection?.columnNames?.[idx] ?? h.resolvedName,
      );

      const ds = buildColumnarDatasetFromGrid({
        datasetId: versionId as DatasetId,
        filename: config.filename,
        format,
        sheetName: null,
        byteSize: config.bytes.byteLength,
        lastModifiedAt: config.lastModifiedAt ?? ctx.idGen.now(),
        delimiter: inspection.detectedDelimiter,
        encoding: inspection.detectedEncoding,
        importedVia: config.importedVia,
        rawRows,
        headerRowIndex: headerRowIdx,
        columnNames: resolvedNames,
        extraWarnings: inspection.warnings,
      });

      const version = columnarDatasetToDatasetVersion({
        dataset: ds,
        versionId,
        label: config.filename,
        parentIds: [],
        rootVersionId: versionId,
        operationRunId: ctx.runId,
        headerRowIndex: headerRowIdx,
        lineage: {
          kind: 'root',
          origin: {
            filename: config.filename,
            sheetName: null,
            format,
            headerRowIndex: headerRowIdx,
            byteSize: config.bytes.byteLength,
            lastModifiedAt: config.lastModifiedAt,
            delimiter: inspection.detectedDelimiter,
            encoding: inspection.detectedEncoding,
            importedVia: config.importedVia,
          },
        },
        createdAt: ctx.idGen.now(),
      });

      ctx.assertMemoryBudget(version.estimateMemoryBytes(), config.filename);
      return version;
    } catch (err) {
      throw wrapImportError(err, config.filename);
    }
  }
}

export const defaultFileSource = new FileSourceConnector();
