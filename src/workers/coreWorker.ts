import {
  createDatasetVersion,
  type DatasetVersion,
} from '../core/model/DatasetVersion';
import type { IdGenerator } from '../core/model/id';
import { PlatformError } from '../core/model/types';
import {
  createExecContext,
  type ExecProgressEvent,
  type OperationOutputs,
} from '../core/engine/Operation';
import { defaultRegistry } from '../core/operations/registry';
import type { SerializedDatasetVersion } from './coreSerialization';
import {
  deserializeDatasetVersion,
  serializeDatasetVersion,
} from './coreSerialization';

export type CoreWorkerRequest = {
  type: 'execute-operation';
  requestId: string;
  operationId: string;
  inputs: Record<string, SerializedDatasetVersion>;
  config: unknown;
  runId: string;
  memoryCeilingBytes: number;
  nowMs: number;
  seqOffset: number;
};

export type CoreWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      event: ExecProgressEvent;
    }
  | {
      type: 'complete';
      requestId: string;
      versions: Record<string, SerializedDatasetVersion>;
      outputs: Omit<OperationOutputs, 'versions'>;
    }
  | {
      type: 'error';
      requestId: string;
      payload: {
        code: string;
        title: string;
        whatHappened: string;
        whatIsUntouched: string;
        nextStep: string;
      };
    };

function makeWorkerIdGen(baseTimeMs: number, startSeq: number): IdGenerator {
  let seq = startSeq;
  return {
    now: () => baseTimeMs + seq,
    next: (prefix?: string) => {
      seq += 1;
      const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
      const body = `${baseTimeMs.toString(36).toUpperCase()}${seq.toString(36).toUpperCase().padStart(4, '0')}${rand}`;
      return prefix ? `${prefix}_${body}` : body;
    },
  };
}

self.onmessage = async (event: MessageEvent<CoreWorkerRequest>) => {
  const req = event.data;
  if (req.type !== 'execute-operation') {
    return;
  }

  try {
    const inputs: Record<string, DatasetVersion> = {};
    for (const [slot, ser] of Object.entries(req.inputs)) {
      inputs[slot] = deserializeDatasetVersion(ser);
    }

    const ctx = createExecContext({
      runId: req.runId,
      idGen: makeWorkerIdGen(req.nowMs, req.seqOffset),
      memoryCeilingBytes: req.memoryCeilingBytes,
      onProgress: (ev) => {
        const msg: CoreWorkerResponse = {
          type: 'progress',
          requestId: req.requestId,
          event: ev,
        };
        self.postMessage(msg);
      },
    });

    const result = await defaultRegistry.execute(
      req.operationId,
      inputs,
      req.config,
      ctx,
    );

    const serializedVersions: Record<string, SerializedDatasetVersion> = {};
    if (result.versions) {
      for (const [slot, ver] of Object.entries(result.versions)) {
        serializedVersions[slot] = serializeDatasetVersion(ver);
      }
    }

    const { versions: _discarded, ...restOutputs } = result;
    const done: CoreWorkerResponse = {
      type: 'complete',
      requestId: req.requestId,
      versions: serializedVersions,
      outputs: restOutputs,
    };
    self.postMessage(done);
  } catch (err) {
    const payload =
      err instanceof PlatformError
        ? err.payload
        : {
            code: 'EXECUTION_FAILED',
            title: 'Operation failed inside worker',
            whatHappened:
              err instanceof Error ? err.message : 'Unexpected worker error.',
            whatIsUntouched:
              'Your previous workspace versions and ledger remain untouched.',
            nextStep: 'Inspect the configuration or input dataset and try again.',
          };
    const msg: CoreWorkerResponse = {
      type: 'error',
      requestId: req.requestId,
      payload,
    };
    self.postMessage(msg);
  }
};

export { createDatasetVersion };
