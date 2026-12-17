import {
  buildDifferencesCsvBytes,
  buildReconciliationXlsxBytes,
  type DifferencesCsvOptions,
} from './pureReconciliationReport';
import type {
  ReconciliationReportOptions,
  ReconciliationRun,
  ReviewAnnotation,
} from '../reconciliation/types';

export * from './pureReconciliationReport';

export function exportReconciliationXlsxBlob(
  run: ReconciliationRun,
  annotations: Record<string, ReviewAnnotation>,
  options: ReconciliationReportOptions,
  onProgress?: (percent: number, sheetName: string) => void,
  shouldAbort?: () => boolean,
): Blob {
  const bytes = buildReconciliationXlsxBytes(
    run,
    annotations,
    options,
    onProgress,
    shouldAbort,
  );
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function exportDifferencesCsvBlob(
  run: ReconciliationRun,
  options: DifferencesCsvOptions,
): Blob {
  const encoded = buildDifferencesCsvBytes(run, options);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return new Blob([copy.buffer], {
    type:
      options.encoding === 'utf-8' && options.includeUtf8Bom
        ? 'text/csv;charset=utf-8'
        : 'text/csv',
  });
}
