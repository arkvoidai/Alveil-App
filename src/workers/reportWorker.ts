/// <reference lib="webworker" />

import {
  createAuditPackArchive,
  verifyAuditPackArchive,
  type AuditPackExecutionMode,
  type AuditPackInputFileSpec,
  type AuditPackVerificationReport,
} from '../core/audit/auditPack';
import { Ledger, type SerializedLedger } from '../core/engine/Ledger';
import { defaultRegistry } from '../core/operations/registry';
import type { Issue } from '../core/issues/types';
import type { WorkflowDefinition } from '../core/workflows/types';
import { buildOnePagePdfSummary, type PdfFontBytes, type PdfSummaryPayload } from '../engine/export/pdfSummary';
import { parseOriginalInputFileForAudit } from '../engine/export/auditPackRunner';
import { buildStyledXlsxFromSpecs, type ReconciliationSheetSpec } from '../engine/export/pureReconciliationReport';
import { deserializeDatasetVersion, type SerializedDatasetVersion } from './coreSerialization';

export type ReportWorkerRequest =
  | {
      type: 'export-xlsx';
      requestId: string;
      filename: string;
      specs: ReconciliationSheetSpec[];
    }
  | {
      type: 'export-pdf';
      requestId: string;
      filename: string;
      payload: PdfSummaryPayload;
      fonts?: PdfFontBytes;
    }
  | {
      type: 'export-audit-pack';
      requestId: string;
      filename: string;
      specs: ReconciliationSheetSpec[];
      pdfPayload: PdfSummaryPayload;
      fonts?: PdfFontBytes;
      workspaceName: string;
      executionMode: AuditPackExecutionMode;
      workflowDefinition: WorkflowDefinition | null;
      validationConfig: Record<string, unknown> | null;
      reconciliationConfig: Record<string, unknown> | null;
      inputFiles: AuditPackInputFileSpec[];
      outputVersions: { slot: string; version: SerializedDatasetVersion }[];
      ledger: SerializedLedger;
      issues: Issue[];
    }
  | {
      type: 'verify-audit-pack';
      requestId: string;
      packZipBytes: Uint8Array;
      suppliedFiles: { filename: string; bytes: Uint8Array }[];
    };

export type ReportWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      percent: number;
      detail: string;
    }
  | {
      type: 'binary-complete';
      requestId: string;
      filename: string;
      mimeType: string;
      bytes: Uint8Array;
    }
  | {
      type: 'verify-complete';
      requestId: string;
      report: AuditPackVerificationReport;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

function post(msg: ReportWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, transfer);
  } else {
    self.postMessage(msg);
  }
}

self.onmessage = async (event: MessageEvent<ReportWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'export-xlsx') {
      const bytes = buildStyledXlsxFromSpecs(req.specs, (percent, detail) => {
        post({ type: 'progress', requestId: req.requestId, percent, detail });
      });
      post(
        {
          type: 'binary-complete',
          requestId: req.requestId,
          filename: req.filename,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          bytes,
        },
        [bytes.buffer],
      );
      return;
    }

    if (req.type === 'export-pdf') {
      post({ type: 'progress', requestId: req.requestId, percent: 25, detail: 'Embedding Unicode font & rendering PDF' });
      const bytes = await buildOnePagePdfSummary(req.payload, req.fonts ?? null);
      post({ type: 'progress', requestId: req.requestId, percent: 100, detail: 'Done' });
      post(
        {
          type: 'binary-complete',
          requestId: req.requestId,
          filename: req.filename,
          mimeType: 'application/pdf',
          bytes,
        },
        [bytes.buffer],
      );
      return;
    }

    if (req.type === 'export-audit-pack') {
      post({ type: 'progress', requestId: req.requestId, percent: 20, detail: 'Building Excel workbook' });
      const xlsxBytes = buildStyledXlsxFromSpecs(req.specs);

      post({ type: 'progress', requestId: req.requestId, percent: 55, detail: 'Rendering one-page PDF summary' });
      const pdfBytes = await buildOnePagePdfSummary(req.pdfPayload, req.fonts ?? null);

      post({ type: 'progress', requestId: req.requestId, percent: 80, detail: 'Computing SHA-256 checksums & zipping pack' });
      const restoredVersions = req.outputVersions.map((o) => ({
        slot: o.slot,
        version: deserializeDatasetVersion(o.version),
      }));
      const ledger = Ledger.fromJson(req.ledger);
      const { zipBytes } = createAuditPackArchive({
        workspaceName: req.workspaceName,
        executionMode: req.executionMode,
        workflowDefinition: req.workflowDefinition,
        validationConfig: req.validationConfig,
        reconciliationConfig: req.reconciliationConfig,
        inputFiles: req.inputFiles,
        outputVersions: restoredVersions,
        ledger,
        issues: req.issues,
        reportXlsxBytes: xlsxBytes,
        summaryPdfBytes: pdfBytes,
      });

      post({ type: 'progress', requestId: req.requestId, percent: 100, detail: 'Audit pack ready' });
      post(
        {
          type: 'binary-complete',
          requestId: req.requestId,
          filename: req.filename,
          mimeType: 'application/zip',
          bytes: zipBytes,
        },
        [zipBytes.buffer],
      );
      return;
    }

    if (req.type === 'verify-audit-pack') {
      post({ type: 'progress', requestId: req.requestId, percent: 25, detail: 'Verifying checksums & re-running workflow locally' });
      const report = await verifyAuditPackArchive({
        packZipBytes: req.packZipBytes,
        suppliedFiles: req.suppliedFiles,
        registry: defaultRegistry,
        parseInputFile: parseOriginalInputFileForAudit,
      });
      post({ type: 'progress', requestId: req.requestId, percent: 100, detail: 'Verification complete' });
      post({ type: 'verify-complete', requestId: req.requestId, report });
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Report worker failed.',
    });
  }
};
