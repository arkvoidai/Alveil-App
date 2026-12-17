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
  CleaningWorkerRequest,
  CleaningWorkerResponse,
  ImportWorkerRequest,
  ImportWorkerResponse,
  ProfileWorkerRequest,
  ProfileWorkerResponse,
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

class WorkerManager {
  private importWorker: Worker | null = null;
  private profileWorker: Worker | null = null;
  private cleaningWorker: Worker | null = null;
  private importJobs = new Map<string, PendingImportJob>();
  private profileJobs = new Map<string, PendingProfileJob>();
  private cleaningJobs = new Map<string, PendingCleaningJob>();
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
}

export const workerManager = new WorkerManager();
