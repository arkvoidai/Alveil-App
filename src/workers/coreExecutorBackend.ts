import {
  DirectExecutorBackend,
  type ExecutorRunnerBackend,
} from '../core/engine/Executor';
import type { CoreAbortSignal, ExecProgressEvent, OperationOutputs } from '../core/engine/Operation';
import type { OperationRegistry } from '../core/engine/OperationRegistry';
import type { DatasetVersion } from '../core/model/DatasetVersion';
import type { IdGenerator } from '../core/model/id';
import { PlatformError } from '../core/model/types';
import {
  deserializeDatasetVersion,
  serializeDatasetVersion,
  type SerializedDatasetVersion,
} from './coreSerialization';
import type { CoreWorkerRequest, CoreWorkerResponse } from './coreWorker';

export class WorkerPoolExecutorBackend implements ExecutorRunnerBackend {
  private readonly fallback: DirectExecutorBackend;
  private worker: Worker | null = null;
  private activeJob: {
    requestId: string;
    resolve: (outputs: OperationOutputs) => void;
    reject: (err: unknown) => void;
    onProgress?: (event: ExecProgressEvent) => void;
  } | null = null;

  constructor(registry: OperationRegistry) {
    this.fallback = new DirectExecutorBackend(registry);
  }

  private terminateWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./coreWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<CoreWorkerResponse>) => {
      const msg = event.data;
      const job = this.activeJob;
      if (!job || msg.requestId !== job.requestId) {
        return;
      }
      if (msg.type === 'progress') {
        job.onProgress?.(msg.event);
        return;
      }
      this.activeJob = null;
      if (msg.type === 'error') {
        job.reject(new PlatformError(msg.payload));
        return;
      }
      if (msg.type === 'complete') {
        const versions: Record<string, DatasetVersion> = {};
        for (const [slot, ser] of Object.entries(msg.versions)) {
          versions[slot] = deserializeDatasetVersion(ser);
        }
        job.resolve({
          ...msg.outputs,
          versions: Object.keys(versions).length > 0 ? versions : undefined,
        });
      }
    };

    worker.onerror = (err) => {
      const job = this.activeJob;
      this.activeJob = null;
      this.terminateWorker();
      if (job) {
        job.reject(
          new PlatformError({
            code: 'WORKER_FAILED',
            title: 'Background worker interrupted',
            whatHappened: err.message || 'The Web Worker crashed unexpectedly.',
            whatIsUntouched: 'Previous workspace versions and ledger entries are untouched.',
            nextStep: 'Retry the operation on a smaller slice or refresh the tab.',
          }),
        );
      }
    };

    this.worker = worker;
    return worker;
  }

  public execute(params: {
    operationId: string;
    inputs: Readonly<Record<string, DatasetVersion>>;
    config: unknown;
    runId: string;
    signal?: CoreAbortSignal;
    idGen: IdGenerator;
    memoryCeilingBytes: number;
    onProgress?: (event: ExecProgressEvent) => void;
  }): Promise<OperationOutputs> {
    if (typeof Worker === 'undefined') {
      return this.fallback.execute(params);
    }

    // Abort any superseded job if needed or queue cleanly
    const worker = this.ensureWorker();
    const requestId = params.idGen.next('wreq');

    const serInputs: Record<string, SerializedDatasetVersion> = {};
    for (const [slot, ver] of Object.entries(params.inputs)) {
      serInputs[slot] = serializeDatasetVersion(ver);
    }

    return new Promise<OperationOutputs>((resolve, reject) => {
      const onAbort = () => {
        if (this.activeJob?.requestId === requestId) {
          this.activeJob = null;
          this.terminateWorker();
          reject(
            new PlatformError({
              code: 'CANCELLED',
              title: 'Operation cancelled',
              whatHappened: 'The background worker was terminated cleanly.',
              whatIsUntouched: 'All prior dataset versions and ledger entries remain intact.',
              nextStep: 'Restart the operation whenever you are ready.',
            }),
          );
        }
      };

      if (params.signal?.aborted) {
        onAbort();
        return;
      }
      params.signal?.addEventListener?.('abort', onAbort, { once: true });

      this.activeJob = {
        requestId,
        resolve: (outputs) => {
          params.signal?.removeEventListener?.('abort', onAbort);
          resolve(outputs);
        },
        reject: (err) => {
          params.signal?.removeEventListener?.('abort', onAbort);
          reject(err);
        },
        onProgress: params.onProgress,
      };

      const msg: CoreWorkerRequest = {
        type: 'execute-operation',
        requestId,
        operationId: params.operationId,
        inputs: serInputs,
        config: params.config,
        runId: params.runId,
        memoryCeilingBytes: params.memoryCeilingBytes,
        nowMs: params.idGen.now(),
        seqOffset: Math.floor(Math.random() * 1000),
      };

      worker.postMessage(msg);
    });
  }
}

export function createPlatformExecutorBackend(
  registry: OperationRegistry,
): ExecutorRunnerBackend {
  if (typeof Worker !== 'undefined') {
    return new WorkerPoolExecutorBackend(registry);
  }
  return new DirectExecutorBackend(registry);
}
