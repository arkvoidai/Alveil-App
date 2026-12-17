import {
  buildCleanedCsvBytes,
  buildCleanedXlsxBytes,
  type CsvExportOptions,
} from './pureExporters';
import type {
  CleaningTransformation,
  DerivedDatasetResult,
} from '../cleaning/types';
import type { ColumnarDataset } from '../import/types';

export * from './pureExporters';

export function exportCleanedCsvBlob(
  dataset: ColumnarDataset,
  options: CsvExportOptions,
): Blob {
  const encoded = buildCleanedCsvBytes(dataset, options);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return new Blob([copy.buffer], {
    type:
      options.encoding === 'utf-8' && options.includeUtf8Bom
        ? 'text/csv;charset=utf-8'
        : 'text/csv',
  });
}

export function exportCleanedXlsxBlob(
  derived: DerivedDatasetResult,
  appliedSteps: CleaningTransformation[],
): Blob {
  const bytes = buildCleanedXlsxBytes(derived, appliedSteps);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
