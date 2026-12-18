import {
  buildColumnarDatasetFromGrid,
  inspectCsvBuffer,
} from '../import/csvParser';
import { parseXlsxWorkbookBuffer } from '../import/xlsxParser';
import type { EncodingOption, CsvDelimiterOption } from '../import/types';
import { columnarDatasetToDatasetVersion } from '../../core/engine/VersionBridge';
import type { DatasetVersion } from '../../core/model/DatasetVersion';
import type { DatasetId } from '../types';
import type { AuditPackInputFileSpec, AuditPackInputParser } from '../../core/audit/auditPack';

export const parseOriginalInputFileForAudit: AuditPackInputParser = (
  spec: AuditPackInputFileSpec,
  rawBytes: Uint8Array,
): DatasetVersion => {
  const { parseConfig } = spec;

  let columnar;
  if (spec.format === 'xlsx') {
    const parsed = parseXlsxWorkbookBuffer(spec.datasetId, spec.filename, rawBytes, 0);
    const targetSheetName =
      (parseConfig.sheetName && parsed.sheetsByName[parseConfig.sheetName]
        ? parseConfig.sheetName
        : Object.keys(parsed.sheetsByName)[0]) ?? '';
    const sheet = parsed.sheetsByName[targetSheetName];
    if (!sheet) {
      throw new Error(`Worksheet "${parseConfig.sheetName ?? 'first'}" not found inside "${spec.filename}".`);
    }
    columnar = buildColumnarDatasetFromGrid({
      datasetId: spec.datasetId as DatasetId,
      filename: spec.filename,
      format: 'xlsx',
      sheetName: targetSheetName,
      byteSize: rawBytes.byteLength,
      delimiter: parseConfig.delimiter,
      encoding: parseConfig.encoding,
      importedVia: 'file-picker',
      rawRows: sheet.rawRows,
      displayTextRows: sheet.displayTextRows,
      formulaRows: sheet.formulaRows,
      headerRowIndex: parseConfig.headerRowIndex,
      columnNames: [...parseConfig.columnNames],
    });
  } else {
    const delim = (parseConfig.delimiter as CsvDelimiterOption | undefined) ?? 'auto';
    const encRaw = parseConfig.encoding?.toLowerCase();
    const encOpt: EncodingOption =
      encRaw === 'utf-16le'
        ? 'utf-16le'
        : encRaw === 'utf-16be'
          ? 'utf-16be'
          : encRaw === 'windows-1252'
            ? 'windows-1252'
            : encRaw === 'utf-8' || encRaw === 'utf-8 (bom)'
              ? 'utf-8'
              : 'auto';

    const inspected = inspectCsvBuffer(
      spec.datasetId,
      spec.filename,
      rawBytes,
      0,
      delim,
      encOpt,
    );
    columnar = buildColumnarDatasetFromGrid({
      datasetId: spec.datasetId as DatasetId,
      filename: spec.filename,
      format: spec.format,
      sheetName: null,
      byteSize: rawBytes.byteLength,
      delimiter: parseConfig.delimiter ?? inspected.inspection.detectedDelimiter,
      encoding: parseConfig.encoding ?? inspected.inspection.detectedEncoding,
      importedVia: 'file-picker',
      rawRows: inspected.rawRows,
      headerRowIndex: parseConfig.headerRowIndex,
      columnNames: [...parseConfig.columnNames],
    });
  }

  return columnarDatasetToDatasetVersion({
    dataset: columnar,
    versionId: `ver_reverify_${spec.datasetId}`,
    label: columnar.meta.sheetName
      ? `${spec.filename} (${columnar.meta.sheetName})`
      : spec.filename,
    parentIds: [],
    lineage: {
      kind: 'root',
      origin: {
        filename: spec.filename,
        format: spec.format,
        sheetName: parseConfig.sheetName,
        headerRowIndex: parseConfig.headerRowIndex,
        byteSize: rawBytes.byteLength,
        delimiter: parseConfig.delimiter,
        encoding: parseConfig.encoding,
        importedVia: 'file-picker',
      },
    },
    createdAt: 0,
  });
};
