import type { ColumnId } from '../engine/types';
import {
  AlveilImportError,
  type ColumnarDataset,
  type ColumnProfile,
  type ColumnStorage,
  type CsvDelimiterOption,
  type EncodingOption,
  type ImportFinalizationSheetConfig,
  type ParsedFileInspection,
} from '../engine/import/types';
import type {
  CleaningOperationType,
  CleaningPreviewResult,
  CleaningTransformation,
  DerivedDatasetResult,
  SuggestedFix,
} from '../engine/cleaning/types';
import type {
  ReconciliationConfig,
  ReconciliationReportOptions,
  ReconciliationRun,
  ReviewAnnotation,
} from '../engine/reconciliation/types';
import type { AuditPackVerificationReport } from '../core/audit/auditPack';
import type { ReportWorkerRequest, ReportWorkerResponse } from './reportWorker';
import type {
  CleaningWorkerRequest,
  CleaningWorkerResponse,
  ImportWorkerRequest,
  ImportWorkerResponse,
  ProfileWorkerRequest,
  ProfileWorkerResponse,
  ReconcileWorkerRequest,
  ReconcileWorkerResponse,
} from './messages';

export interface ProgressCallback {
  (progress: { stage: 'parsing' | 'inferring'; percent: number; processedRows: number }): void;
}

interface PendingImportJob {
  resolve: (value: never) => void;
  reject: (err: unknown) => void;
  onProgress?: ProgressCallback;
}

interface PendingProfileJob {
  resolve: (profile: ColumnProfile) => void;
  reject: (err: unknown) => void;
}

interface PendingCleaningJob {
  resolve: (value: never) => void;
  reject: (err: unknown) => void;
}

export interface ReconcileProgressCallback {
  (progress: { stage: string; percent: number; detail: string }): void;
}

interface PendingReconcileJob {
  resolve: (value: never) => void;
  reject: (err: unknown) => void;
  onProgress?: ReconcileProgressCallback;
}

class WorkerManager {
  private importWorker: Worker | null = null;
  private profileWorker: Worker | null = null;
  private cleaningWorker: Worker | null = null;
  private reconcileWorker: Worker | null = null;
  private exportWorker: Worker | null = null;
  private reportWorker: Worker | null = null;
  private importJobs = new Map<string, PendingImportJob>();
  private profileJobs = new Map<string, PendingProfileJob>();
  private cleaningJobs = new Map<string, PendingCleaningJob>();
  private reconcileJobs = new Map<string, PendingReconcileJob>();
  private exportJobs = new Map<string, PendingReconcileJob>();
  private reportJobs = new Map<string, PendingReconcileJob>();
  private activePreviewRequestId: string | null = null;

  private createImportWorker(): Worker {
    const worker = new Worker(new URL('./importWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<ImportWorkerResponse>) => {
      const msg = event.data;
      const pending = this.importJobs.get(msg.requestId);
      if (!pending) {
        return;
      }
      if (msg.type === 'progress') {
        pending.onProgress?.({
          stage: msg.stage,
          percent: msg.percent,
          processedRows: msg.processedRows,
        });
        return;
      }

      this.importJobs.delete(msg.requestId);
      if (msg.type === 'error') {
        pending.reject(new AlveilImportError(msg.error));
        return;
      }
      if (msg.type === 'inspect-complete') {
        pending.resolve(msg.inspection as never);
        return;
      }
      if (msg.type === 'finalize-complete') {
        pending.resolve(msg.datasets as never);
        return;
      }
      if (msg.type === 'released') {
        pending.resolve(undefined as never);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Import worker encountered an error.');
      for (const [, job] of this.importJobs) {
        job.reject(error);
      }
      this.importJobs.clear();
      this.terminateImportWorker();
    };

    this.importWorker = worker;
    return worker;
  }

  private getImportWorker(): Worker {
    return this.importWorker ?? this.createImportWorker();
  }

  private terminateImportWorker(): void {
    if (this.importWorker) {
      this.importWorker.terminate();
      this.importWorker = null;
    }
  }

  private createProfileWorker(): Worker {
    const worker = new Worker(new URL('./profileWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<ProfileWorkerResponse>) => {
      const msg = event.data;
      const pending = this.profileJobs.get(msg.requestId);
      if (!pending) {
        return;
      }
      if (msg.type === 'progress') {
        return;
      }
      this.profileJobs.delete(msg.requestId);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message));
        return;
      }
      if (msg.type === 'profile-complete') {
        pending.resolve(msg.profile);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Profile worker failed.');
      for (const [, job] of this.profileJobs) {
        job.reject(error);
      }
      this.profileJobs.clear();
      if (this.profileWorker) {
        this.profileWorker.terminate();
        this.profileWorker = null;
      }
    };

    this.profileWorker = worker;
    return worker;
  }

  private getProfileWorker(): Worker {
    return this.profileWorker ?? this.createProfileWorker();
  }

  public nextRequestId(prefix = 'req'): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  public inspectFile(
    params: {
      requestId: string;
      fileId: string;
      filename: string;
      buffer: ArrayBuffer;
      lastModifiedAt: number;
      delimiterOverride?: CsvDelimiterOption;
      encodingOverride?: EncodingOption;
    },
    onProgress?: ProgressCallback,
  ): Promise<ParsedFileInspection> {
    const worker = this.getImportWorker();
    return new Promise<ParsedFileInspection>((resolve, reject) => {
      this.importJobs.set(params.requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });

      const req: ImportWorkerRequest = {
        type: 'inspect-file',
        requestId: params.requestId,
        fileId: params.fileId,
        filename: params.filename,
        buffer: params.buffer,
        lastModifiedAt: params.lastModifiedAt,
        delimiterOverride: params.delimiterOverride,
        encodingOverride: params.encodingOverride,
      };
      worker.postMessage(req, [params.buffer]);
    });
  }

  public reparseCsv(params: {
    requestId: string;
    fileId: string;
    delimiterOverride: CsvDelimiterOption;
    encodingOverride: EncodingOption;
  }): Promise<ParsedFileInspection> {
    const worker = this.getImportWorker();
    return new Promise<ParsedFileInspection>((resolve, reject) => {
      this.importJobs.set(params.requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const req: ImportWorkerRequest = {
        type: 'reparse-csv',
        ...params,
      };
      worker.postMessage(req);
    });
  }

  public finalizeImport(
    params: {
      requestId: string;
      fileId: string;
      importedVia: 'file-picker' | 'dropzone';
      sheets: ImportFinalizationSheetConfig[];
    },
    onProgress?: ProgressCallback,
  ): Promise<ColumnarDataset[]> {
    const worker = this.getImportWorker();
    return new Promise<ColumnarDataset[]>((resolve, reject) => {
      this.importJobs.set(params.requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      const req: ImportWorkerRequest = {
        type: 'finalize-import',
        ...params,
      };
      worker.postMessage(req);
    });
  }

  public releaseFile(fileId: string): void {
    if (!this.importWorker) {
      return;
    }
    const requestId = this.nextRequestId('release');
    this.importJobs.set(requestId, {
      resolve: () => undefined,
      reject: () => undefined,
    });
    const req: ImportWorkerRequest = {
      type: 'release-file',
      requestId,
      fileId,
    };
    this.importWorker.postMessage(req);
  }

  /**
   * Immediately terminates the active import worker so in-progress heavy files
   * abort cleanly and leave the workspace untouched.
   */
  public cancelImport(requestId?: string, filename = 'spreadsheet'): void {
    if (requestId) {
      const job = this.importJobs.get(requestId);
      if (job) {
        this.importJobs.delete(requestId);
        job.reject(
          new AlveilImportError({
            code: 'CANCELLED',
            filename,
            whatHappened: `Import of "${filename}" was cancelled.`,
            sourceUnchangedNote: 'Your source file on disk was not modified.',
            nextStep: 'Select or drop another file whenever you are ready.',
          }),
        );
      }
    } else {
      for (const [, job] of this.importJobs) {
        job.reject(
          new AlveilImportError({
            code: 'CANCELLED',
            filename,
            whatHappened: 'Import was cancelled.',
            sourceUnchangedNote: 'Your source file on disk was not modified.',
            nextStep: 'Select or drop another file whenever you are ready.',
          }),
        );
      }
      this.importJobs.clear();
    }

    this.terminateImportWorker();
  }

  public profileColumn(
    datasetId: string,
    columnId: ColumnId,
    storage: ColumnStorage,
  ): Promise<ColumnProfile> {
    const worker = this.getProfileWorker();
    const requestId = this.nextRequestId('profile');
    return new Promise<ColumnProfile>((resolve, reject) => {
      this.profileJobs.set(requestId, { resolve, reject });
      const req: ProfileWorkerRequest = {
        type: 'profile-column',
        requestId,
        datasetId,
        columnId,
        storage,
      };
      worker.postMessage(req);
    });
  }

  private createCleaningWorker(): Worker {
    const worker = new Worker(new URL('./cleaningWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<CleaningWorkerResponse>) => {
      const msg = event.data;
      const pending = this.cleaningJobs.get(msg.requestId);
      if (!pending) {
        return;
      }
      this.cleaningJobs.delete(msg.requestId);
      if (this.activePreviewRequestId === msg.requestId) {
        this.activePreviewRequestId = null;
      }
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message));
        return;
      }
      if (msg.type === 'preview-complete') {
        pending.resolve(msg.preview as never);
        return;
      }
      if (msg.type === 'pipeline-complete') {
        pending.resolve(msg.result as never);
        return;
      }
      if (msg.type === 'suggestions-complete') {
        pending.resolve(msg.suggestions as never);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Cleaning worker failed.');
      for (const [, job] of this.cleaningJobs) {
        job.reject(error);
      }
      this.cleaningJobs.clear();
      this.activePreviewRequestId = null;
      if (this.cleaningWorker) {
        this.cleaningWorker.terminate();
        this.cleaningWorker = null;
      }
    };

    this.cleaningWorker = worker;
    return worker;
  }

  private getCleaningWorker(): Worker {
    return this.cleaningWorker ?? this.createCleaningWorker();
  }

  public cancelCleaningPreview(): void {
    if (this.activePreviewRequestId) {
      const job = this.cleaningJobs.get(this.activePreviewRequestId);
      if (job) {
        this.cleaningJobs.delete(this.activePreviewRequestId);
        job.reject(new Error('Preview cancelled'));
      }
      this.activePreviewRequestId = null;
      if (this.cleaningWorker) {
        this.cleaningWorker.terminate();
        this.cleaningWorker = null;
      }
    }
  }

  public previewCleaningOperation(params: {
    dataset: ColumnarDataset;
    rowOriginIndices: number[];
    operationType: CleaningOperationType;
    targetColumnIds: ColumnId[];
    config: Record<string, unknown>;
  }): Promise<CleaningPreviewResult> {
    this.cancelCleaningPreview();
    const worker = this.getCleaningWorker();
    const requestId = this.nextRequestId('clean-preview');
    this.activePreviewRequestId = requestId;

    return new Promise<CleaningPreviewResult>((resolve, reject) => {
      this.cleaningJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const req: CleaningWorkerRequest = {
        type: 'preview-clean',
        requestId,
        ...params,
      };
      worker.postMessage(req);
    });
  }

  public runCleaningPipeline(params: {
    originalDataset: ColumnarDataset;
    steps: CleaningTransformation[];
    pointer: number;
  }): Promise<DerivedDatasetResult> {
    const worker = this.getCleaningWorker();
    const requestId = this.nextRequestId('clean-pipeline');
    return new Promise<DerivedDatasetResult>((resolve, reject) => {
      this.cleaningJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const req: CleaningWorkerRequest = {
        type: 'run-pipeline',
        requestId,
        ...params,
      };
      worker.postMessage(req);
    });
  }

  public suggestCleaningFixes(dataset: ColumnarDataset): Promise<SuggestedFix[]> {
    const worker = this.getCleaningWorker();
    const requestId = this.nextRequestId('clean-suggest');
    return new Promise<SuggestedFix[]>((resolve, reject) => {
      this.cleaningJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
      });
      const req: CleaningWorkerRequest = {
        type: 'suggest-fixes',
        requestId,
        dataset,
      };
      worker.postMessage(req);
    });
  }

  private createReconcileWorker(): Worker {
    const worker = new Worker(new URL('./reconcileWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<ReconcileWorkerResponse>) => {
      const msg = event.data;
      const pending = this.reconcileJobs.get(msg.requestId);
      if (!pending) {
        return;
      }
      if (msg.type === 'progress') {
        pending.onProgress?.({
          stage: msg.stage,
          percent: msg.percent,
          detail: msg.detail,
        });
        return;
      }
      this.reconcileJobs.delete(msg.requestId);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message));
        return;
      }
      if (msg.type === 'reconcile-complete') {
        pending.resolve(msg.run as never);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Comparison worker failed.');
      for (const [, job] of this.reconcileJobs) {
        job.reject(error);
      }
      this.reconcileJobs.clear();
      this.terminateReconcileWorker();
    };

    this.reconcileWorker = worker;
    return worker;
  }

  private terminateReconcileWorker(): void {
    if (this.reconcileWorker) {
      this.reconcileWorker.terminate();
      this.reconcileWorker = null;
    }
  }

  public runReconciliation(
    params: {
      runId: string;
      leftDataset: ColumnarDataset;
      rightDataset: ColumnarDataset;
      leftRowOriginIndices?: number[];
      rightRowOriginIndices?: number[];
      config: ReconciliationConfig;
    },
    onProgress?: ReconcileProgressCallback,
  ): { requestId: string; promise: Promise<ReconciliationRun> } {
    const worker = this.reconcileWorker ?? this.createReconcileWorker();
    const requestId = this.nextRequestId('reconcile');
    const promise = new Promise<ReconciliationRun>((resolve, reject) => {
      this.reconcileJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      const req: ReconcileWorkerRequest = {
        type: 'run-reconcile',
        requestId,
        ...params,
      };
      worker.postMessage(req);
    });
    return { requestId, promise };
  }

  /**
   * Immediately terminates the comparison worker and leaves previous runs intact.
   */
  public cancelReconciliation(): void {
    for (const [, job] of this.reconcileJobs) {
      job.reject(new Error('Comparison cancelled'));
    }
    this.reconcileJobs.clear();
    this.terminateReconcileWorker();
    // Pre-spawn clean worker ready for next run
    this.createReconcileWorker();
  }

  private createExportWorker(): Worker {
    const worker = new Worker(new URL('./reconcileWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<ReconcileWorkerResponse>) => {
      const msg = event.data;
      const pending = this.exportJobs.get(msg.requestId);
      if (!pending) {
        return;
      }
      if (msg.type === 'progress') {
        pending.onProgress?.({
          stage: msg.stage,
          percent: msg.percent,
          detail: msg.detail,
        });
        return;
      }
      this.exportJobs.delete(msg.requestId);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message));
        return;
      }
      if (msg.type === 'export-complete') {
        pending.resolve({ filename: msg.filename, blob: msg.blob } as never);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Excel export worker failed.');
      for (const [, job] of this.exportJobs) {
        job.reject(error);
      }
      this.exportJobs.clear();
      if (this.exportWorker) {
        this.exportWorker.terminate();
        this.exportWorker = null;
      }
    };

    this.exportWorker = worker;
    return worker;
  }

  public exportReconciliationReport(
    params: {
      run: ReconciliationRun;
      annotations: Record<string, ReviewAnnotation>;
      options: ReconciliationReportOptions;
    },
    onProgress?: ReconcileProgressCallback,
  ): Promise<{ filename: string; blob: Blob }> {
    const worker = this.exportWorker ?? this.createExportWorker();
    const requestId = this.nextRequestId('export-report');
    return new Promise<{ filename: string; blob: Blob }>((resolve, reject) => {
      this.exportJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      const req: ReconcileWorkerRequest = {
        type: 'export-xlsx-report',
        requestId,
        ...params,
      };
      worker.postMessage(req);
    });
  }

  public cancelReportExport(): void {
    for (const [, job] of this.exportJobs) {
      job.reject(new Error('Report generation cancelled'));
    }
    this.exportJobs.clear();
    if (this.exportWorker) {
      this.exportWorker.terminate();
      this.exportWorker = null;
    }
  }

  private createReportWorker(): Worker {
    const worker = new Worker(new URL('./reportWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<ReportWorkerResponse>) => {
      const msg = event.data;
      const pending = this.reportJobs.get(msg.requestId);
      if (!pending) return;

      if (msg.type === 'progress') {
        pending.onProgress?.({
          stage: 'report',
          percent: msg.percent,
          detail: msg.detail,
        });
        return;
      }

      this.reportJobs.delete(msg.requestId);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message));
        return;
      }
      if (msg.type === 'binary-complete') {
        pending.resolve({
          filename: msg.filename,
          mimeType: msg.mimeType,
          bytes: msg.bytes,
        } as never);
        return;
      }
      if (msg.type === 'verify-complete') {
        pending.resolve(msg.report as never);
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err.message || 'Report worker failed.');
      for (const [, job] of this.reportJobs) {
        job.reject(error);
      }
      this.reportJobs.clear();
      if (this.reportWorker) {
        this.reportWorker.terminate();
        this.reportWorker = null;
      }
    };

    this.reportWorker = worker;
    return worker;
  }

  public runReportXlsxExport(
    params: Omit<Extract<ReportWorkerRequest, { type: 'export-xlsx' }>, 'type' | 'requestId'>,
    onProgress?: ReconcileProgressCallback,
  ): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }> {
    const worker = this.reportWorker ?? this.createReportWorker();
    const requestId = this.nextRequestId('rep-xlsx');
    return new Promise((resolve, reject) => {
      this.reportJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ type: 'export-xlsx', requestId, ...params } satisfies ReportWorkerRequest);
    });
  }

  public runReportPdfExport(
    params: Omit<Extract<ReportWorkerRequest, { type: 'export-pdf' }>, 'type' | 'requestId'>,
    onProgress?: ReconcileProgressCallback,
  ): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }> {
    const worker = this.reportWorker ?? this.createReportWorker();
    const requestId = this.nextRequestId('rep-pdf');
    return new Promise((resolve, reject) => {
      this.reportJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ type: 'export-pdf', requestId, ...params } satisfies ReportWorkerRequest);
    });
  }

  public runAuditPackExport(
    params: Omit<Extract<ReportWorkerRequest, { type: 'export-audit-pack' }>, 'type' | 'requestId'>,
    onProgress?: ReconcileProgressCallback,
  ): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }> {
    const worker = this.reportWorker ?? this.createReportWorker();
    const requestId = this.nextRequestId('rep-pack');
    return new Promise((resolve, reject) => {
      this.reportJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ type: 'export-audit-pack', requestId, ...params } satisfies ReportWorkerRequest);
    });
  }

  public runAuditPackVerify(
    params: Omit<Extract<ReportWorkerRequest, { type: 'verify-audit-pack' }>, 'type' | 'requestId'>,
    onProgress?: ReconcileProgressCallback,
  ): Promise<AuditPackVerificationReport> {
    const worker = this.reportWorker ?? this.createReportWorker();
    const requestId = this.nextRequestId('rep-verify');
    return new Promise((resolve, reject) => {
      this.reportJobs.set(requestId, {
        resolve: resolve as (v: never) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ type: 'verify-audit-pack', requestId, ...params } satisfies ReportWorkerRequest);
    });
  }

  public cancelReportWorkerJob(): void {
    for (const [, job] of this.reportJobs) {
      job.reject(new Error('Report generation cancelled'));
    }
    this.reportJobs.clear();
    if (this.reportWorker) {
      this.reportWorker.terminate();
      this.reportWorker = null;
    }
  }
}

export const workerManager = new WorkerManager();
