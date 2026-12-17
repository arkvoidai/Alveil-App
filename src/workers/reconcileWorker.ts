import { exportReconciliationXlsxBlob } from '../engine/export/reconciliationReport';
import { runDeterministicReconciliation } from '../engine/reconciliation/reconcile';
import type {
  ReconcileWorkerRequest,
  ReconcileWorkerResponse,
} from './messages';

self.onmessage = (event: MessageEvent<ReconcileWorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === 'run-reconcile') {
      let lastReportAt = 0;
      const run = runDeterministicReconciliation({
        runId: msg.runId,
        leftDataset: msg.leftDataset,
        rightDataset: msg.rightDataset,
        leftRowOriginIndices: msg.leftRowOriginIndices,
        rightRowOriginIndices: msg.rightRowOriginIndices,
        config: msg.config,
        onProgress: (prog) => {
          const now = Date.now();
          if (now - lastReportAt < 50 && prog.percent < 100) {
            return;
          }
          lastReportAt = now;
          const resp: ReconcileWorkerResponse = {
            type: 'progress',
            requestId: msg.requestId,
            stage: prog.stage,
            percent: prog.percent,
            detail: `${prog.processed.toLocaleString()} / ${prog.total.toLocaleString()}`,
          };
          self.postMessage(resp);
        },
      });

      const resp: ReconcileWorkerResponse = {
        type: 'reconcile-complete',
        requestId: msg.requestId,
        run,
      };
      self.postMessage(resp);
      return;
    }

    if (msg.type === 'export-xlsx-report') {
      const blob = exportReconciliationXlsxBlob(
        msg.run,
        msg.annotations,
        msg.options,
        (percent, sheetName) => {
          const resp: ReconcileWorkerResponse = {
            type: 'progress',
            requestId: msg.requestId,
            stage: 'exporting',
            percent,
            detail: sheetName,
          };
          self.postMessage(resp);
        },
      );

      const resp: ReconcileWorkerResponse = {
        type: 'export-complete',
        requestId: msg.requestId,
        filename: msg.options.filename,
        blob,
      };
      self.postMessage(resp);
    }
  } catch (err) {
    const resp: ReconcileWorkerResponse = {
      type: 'error',
      requestId: msg.requestId,
      message:
        err instanceof Error
          ? err.message
          : 'Reconciliation worker encountered an unexpected error.',
    };
    self.postMessage(resp);
  }
};
