import type { z } from 'zod';
import type { DatasetVersion } from '../model/DatasetVersion';
import { sha256Bytes } from '../model/hash';
import type { IdGenerator } from '../model/id';
import { PlatformError } from '../model/types';

export type OperationCategory =
  | 'ingest'
  | 'prepare'
  | 'reconcile'
  | 'combine'
  | 'check'
  | 'export'
  | 'profile';

/**
 * Pure ES2022 cancellation signal structurally compatible with standard AbortSignal.
 */
export interface CoreAbortSignal {
  readonly aborted: boolean;
  addEventListener?(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

export class CoreAbortController {
  private _aborted = false;
  private readonly listeners = new Set<() => void>();

  public readonly signal: CoreAbortSignal;

  constructor() {
    const controller = this;
    this.signal = {
      get aborted(): boolean {
        return controller._aborted;
      },
      addEventListener(type: 'abort', listener: () => void): void {
        if (type !== 'abort') return;
        if (controller._aborted) {
          listener();
          return;
        }
        controller.listeners.add(listener);
      },
      removeEventListener(type: 'abort', listener: () => void): void {
        if (type !== 'abort') return;
        controller.listeners.delete(listener);
      },
    };
  }

  public abort(): void {
    if (this._aborted) return;
    this._aborted = true;
    for (const listener of Array.from(this.listeners)) {
      this.listeners.delete(listener);
      listener();
    }
  }
}

export interface ExecProgressEvent {
  readonly stage: string;
  readonly processed: number;
  readonly total: number | null;
  readonly percent: number;
  readonly detail?: string;
}

export interface ExecContext {
  readonly runId: string;
  readonly signal?: CoreAbortSignal;
  readonly idGen: IdGenerator;
  readonly memoryCeilingBytes: number;
  emitProgress(event: ExecProgressEvent): void;
  assertNotAborted(): void;
  assertMemoryBudget(estimatedBytes: number, subject?: string): void;
}

export interface Artifact {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly byteSize: number;
  readonly sha256: string;
  readonly createdAt: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export function createArtifact(params: {
  id: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  createdAt: number;
  metadata?: Readonly<Record<string, unknown>>;
}): Artifact {
  return {
    id: params.id,
    name: params.name,
    mimeType: params.mimeType,
    bytes: params.bytes,
    byteSize: params.bytes.byteLength,
    sha256: sha256Bytes(params.bytes),
    createdAt: params.createdAt,
    metadata: params.metadata,
  };
}

export interface OperationOutputs {
  readonly versions?: Readonly<Record<string, DatasetVersion>>;
  readonly artifacts?: readonly Artifact[];
  readonly report?: unknown;
  readonly stats?: Readonly<Record<string, number>>;
  readonly summary?: string;
}

export interface OperationDefinition<
  C = unknown,
  O extends OperationOutputs = OperationOutputs,
> {
  readonly id: string;
  readonly version: string;
  readonly category: OperationCategory;
  readonly title: string;
  readonly description: string;
  readonly configSchema: z.ZodType<C>;
  execute(
    inputs: Readonly<Record<string, DatasetVersion>>,
    config: C,
    ctx: ExecContext,
  ): O | Promise<O>;
}

export const DEFAULT_MEMORY_CEILING_BYTES = 512 * 1024 * 1024; // 512 MB safe browser budget

export function createExecContext(params: {
  runId: string;
  idGen: IdGenerator;
  signal?: CoreAbortSignal;
  memoryCeilingBytes?: number;
  onProgress?: (event: ExecProgressEvent) => void;
}): ExecContext {
  const ceiling = params.memoryCeilingBytes ?? DEFAULT_MEMORY_CEILING_BYTES;

  return {
    runId: params.runId,
    signal: params.signal,
    idGen: params.idGen,
    memoryCeilingBytes: ceiling,
    emitProgress(event: ExecProgressEvent): void {
      params.onProgress?.(event);
    },
    assertNotAborted(): void {
      if (params.signal?.aborted) {
        throw new PlatformError({
          code: 'CANCELLED',
          title: 'Operation cancelled',
          whatHappened: 'The running operation was cancelled before completion.',
          whatIsUntouched: 'All previously saved versions and ledger entries remain intact.',
          nextStep: 'Adjust settings if needed and run again whenever ready.',
        });
      }
    },
    assertMemoryBudget(estimatedBytes: number, subject = 'dataset'): void {
      if (estimatedBytes > ceiling) {
        const estMb = (estimatedBytes / (1024 * 1024)).toFixed(1);
        const capMb = (ceiling / (1024 * 1024)).toFixed(1);
        throw new PlatformError({
          code: 'MEMORY_CEILING_EXCEEDED',
          title: 'Browser memory ceiling exceeded',
          whatHappened: `The requested ${subject} would require approximately ${estMb} MB, exceeding the configured ${capMb} MB safe limit.`,
          whatIsUntouched: 'No new dataset version or ledger entry was written.',
          nextStep: 'Split large workbooks into smaller ranges or export filtered subsets first.',
        });
      }
    },
  };
}
