import type { z } from 'zod';
import type { DatasetVersion } from '../model/DatasetVersion';
import { sha256Bytes } from '../model/hash';
import type { IdGenerator } from '../model/id';
import { PlatformError } from '../model/types';

export type OperationCategory =
  | 'ingest'
  | 'prepare'
  | 'transform'
  | 'combine'
  | 'reconcile'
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

export interface CoreEntitlementLimits {
  readonly planId: 'free' | 'pro' | 'team';
  readonly maxRowsPerOperation: number | null;
  readonly maxFilesPerRun: number | null;
  readonly features?: Readonly<Record<string, boolean>>;
}

export interface ExecContext {
  readonly runId: string;
  readonly signal?: CoreAbortSignal;
  readonly idGen: IdGenerator;
  readonly memoryCeilingBytes: number;
  readonly entitlements?: CoreEntitlementLimits;
  emitProgress(event: ExecProgressEvent): void;
  assertNotAborted(): void;
  assertMemoryBudget(estimatedBytes: number, subject?: string): void;
  assertEntitlements(params: {
    operationId: string;
    totalInputRows: number;
    inputFileCount: number;
    requiredFeature?: string;
  }): void;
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

export interface OperationPlanWarning {
  readonly code: string;
  readonly severity: 'info' | 'warning' | 'danger';
  readonly message: string;
  readonly requiresConfirmation?: boolean;
}

export interface OperationPlan {
  readonly estimatedOutputRows: number;
  readonly estimatedMemoryBytes: number;
  readonly warnings: readonly OperationPlanWarning[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface OperationPreview {
  readonly previewDataset?: DatasetVersion;
  readonly totalOutputRows: number;
  readonly warnings: readonly OperationPlanWarning[];
  readonly summary: string;
  readonly report?: unknown;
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
  plan?(
    inputs: Readonly<Record<string, DatasetVersion>>,
    config: C,
    ctx: ExecContext,
  ): OperationPlan | Promise<OperationPlan>;
  preview?(
    inputs: Readonly<Record<string, DatasetVersion>>,
    config: C,
    ctx: ExecContext,
  ): OperationPreview | Promise<OperationPreview>;
  explain?(config: C, summary?: string): string;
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
  entitlements?: CoreEntitlementLimits;
  onProgress?: (event: ExecProgressEvent) => void;
}): ExecContext {
  const ceiling = params.memoryCeilingBytes ?? DEFAULT_MEMORY_CEILING_BYTES;

  return {
    runId: params.runId,
    signal: params.signal,
    idGen: params.idGen,
    memoryCeilingBytes: ceiling,
    entitlements: params.entitlements,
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
    assertEntitlements(check): void {
      const limits = params.entitlements;
      if (!limits) return;

      if (
        limits.maxRowsPerOperation !== null &&
        check.totalInputRows > limits.maxRowsPerOperation
      ) {
        throw new PlatformError({
          code: 'ENTITLEMENT_LIMIT_EXCEEDED',
          title: 'Row limit reached for your current plan',
          whatHappened: `This run uses ${check.totalInputRows.toLocaleString()} rows across inputs, which exceeds the ${limits.maxRowsPerOperation.toLocaleString()}-row per-operation limit on the ${limits.planId.toUpperCase()} plan.`,
          whatIsUntouched: 'Your loaded tables and ledger remain untouched.',
          nextStep:
            'Filter the dataset down or upgrade to Pro (up to 250,000 rows per operation) at /pricing.',
          details: {
            limitKey: 'maxRowsPerOperation',
            actual: check.totalInputRows,
            limit: limits.maxRowsPerOperation,
            requiredPlan: 'pro',
            upgradeUrl: '/pricing',
          },
        });
      }

      if (
        limits.maxFilesPerRun !== null &&
        check.inputFileCount > limits.maxFilesPerRun
      ) {
        throw new PlatformError({
          code: 'ENTITLEMENT_LIMIT_EXCEEDED',
          title: 'File count limit reached for your current plan',
          whatHappened: `This run combines ${check.inputFileCount} inputs, which exceeds the ${limits.maxFilesPerRun}-file limit on the ${limits.planId.toUpperCase()} plan.`,
          whatIsUntouched: 'Your loaded tables and ledger remain untouched.',
          nextStep:
            'Upgrade to Pro (up to 10 files per run) or Team at /pricing.',
          details: {
            limitKey: 'maxFilesPerRun',
            actual: check.inputFileCount,
            limit: limits.maxFilesPerRun,
            requiredPlan: 'pro',
            upgradeUrl: '/pricing',
          },
        });
      }

      if (
        check.requiredFeature &&
        limits.features &&
        limits.features[check.requiredFeature] === false
      ) {
        throw new PlatformError({
          code: 'ENTITLEMENT_LIMIT_EXCEEDED',
          title: 'Feature requires an upgraded plan',
          whatHappened: `"${check.operationId}" uses the ${check.requiredFeature} capability, which is not enabled on the ${limits.planId.toUpperCase()} plan.`,
          whatIsUntouched: 'Nothing was modified.',
          nextStep: 'Start a 14-day Pro trial (no card required) or upgrade at /pricing.',
          details: {
            featureKey: check.requiredFeature,
            requiredPlan: check.requiredFeature === 'sharedLibrary' ? 'team' : 'pro',
            upgradeUrl: '/pricing',
          },
        });
      }
    },
  };
}
