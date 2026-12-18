import { InMemoryVersionStore, type DatasetVersion } from '../model/DatasetVersion';
import { defaultIdGenerator, type IdGenerator } from '../model/id';
import { PlatformError } from '../model/types';
import { Ledger, type OperationRun } from './Ledger';
import {
  CoreAbortController,
  createExecContext,
  DEFAULT_MEMORY_CEILING_BYTES,
  type Artifact,
  type CoreAbortSignal,
  type CoreEntitlementLimits,
  type ExecProgressEvent,
  type OperationOutputs,
} from './Operation';
import { OperationRegistry } from './OperationRegistry';

export interface RunCommand {
  readonly operationId: string;
  readonly inputs: Readonly<Record<string, string>>; // inputSlot -> datasetVersionId
  readonly config: unknown;
  readonly configSummary?: Readonly<Record<string, unknown>>;
  readonly parentRunId?: string | null;
}

export interface RunCommitResult {
  readonly run: OperationRun;
  readonly outputs: OperationOutputs;
}

export interface ExecutorRunnerBackend {
  execute(params: {
    operationId: string;
    inputs: Readonly<Record<string, DatasetVersion>>;
    config: unknown;
    runId: string;
    signal?: CoreAbortSignal;
    idGen: IdGenerator;
    memoryCeilingBytes: number;
    entitlements?: CoreEntitlementLimits;
    onProgress?: (event: ExecProgressEvent) => void;
  }): Promise<OperationOutputs>;
}

export class DirectExecutorBackend implements ExecutorRunnerBackend {
  private readonly registry: OperationRegistry;

  constructor(registry: OperationRegistry) {
    this.registry = registry;
  }

  public async execute(params: {
    operationId: string;
    inputs: Readonly<Record<string, DatasetVersion>>;
    config: unknown;
    runId: string;
    signal?: CoreAbortSignal;
    idGen: IdGenerator;
    memoryCeilingBytes: number;
    entitlements?: CoreEntitlementLimits;
    onProgress?: (event: ExecProgressEvent) => void;
  }): Promise<OperationOutputs> {
    const ctx = createExecContext({
      runId: params.runId,
      idGen: params.idGen,
      signal: params.signal,
      memoryCeilingBytes: params.memoryCeilingBytes,
      entitlements: params.entitlements,
      onProgress: params.onProgress,
    });
    return this.registry.execute(params.operationId, params.inputs, params.config, ctx);
  }
}

export class CoreExecutor {
  public readonly registry: OperationRegistry;
  public readonly versions: InMemoryVersionStore;
  public readonly ledger: Ledger;
  public readonly artifacts = new Map<string, Artifact>();

  private readonly idGen: IdGenerator;
  private readonly memoryCeilingBytes: number;
  private readonly backend: ExecutorRunnerBackend;
  private readonly inFlightControllers = new Map<string, CoreAbortController>();
  private entitlements: CoreEntitlementLimits | undefined;

  constructor(options: {
    registry: OperationRegistry;
    versions?: InMemoryVersionStore;
    ledger?: Ledger;
    idGen?: IdGenerator;
    memoryCeilingBytes?: number;
    entitlements?: CoreEntitlementLimits;
    backend?: ExecutorRunnerBackend;
  }) {
    this.registry = options.registry;
    this.versions = options.versions ?? new InMemoryVersionStore();
    this.ledger = options.ledger ?? new Ledger();
    this.idGen = options.idGen ?? defaultIdGenerator;
    this.memoryCeilingBytes =
      options.memoryCeilingBytes ?? DEFAULT_MEMORY_CEILING_BYTES;
    this.entitlements = options.entitlements;
    this.backend = options.backend ?? new DirectExecutorBackend(this.registry);
  }

  public setEntitlements(entitlements?: CoreEntitlementLimits): void {
    this.entitlements = entitlements;
  }

  public getEntitlements(): CoreEntitlementLimits | undefined {
    return this.entitlements;
  }

  public async run(
    cmd: RunCommand,
    options?: {
      signal?: CoreAbortSignal;
      entitlements?: CoreEntitlementLimits;
      onProgress?: (event: ExecProgressEvent) => void;
    },
  ): Promise<RunCommitResult> {
    const op = this.registry.require(cmd.operationId);
    const validConfig = this.registry.validateConfig(cmd.operationId, cmd.config);

    // Resolve all input DatasetVersions before invoking backend
    const resolvedInputs: Record<string, DatasetVersion> = {};
    let totalInputRows = 0;
    for (const [slot, versionId] of Object.entries(cmd.inputs)) {
      const ver = this.versions.get(versionId);
      if (!ver) {
        throw new PlatformError({
          code: 'MISSING_INPUT_VERSION',
          title: 'Source dataset version not found',
          whatHappened: `Input slot "${slot}" references missing dataset version "${versionId}".`,
          whatIsUntouched: 'No operation ran and the ledger was not modified.',
          nextStep: 'Reload or select an active dataset version before running again.',
        });
      }
      resolvedInputs[slot] = ver;
      totalInputRows += ver.rowCount;
    }

    const activeEntitlements = options?.entitlements ?? this.entitlements;
    if (activeEntitlements) {
      const checkCtx = createExecContext({
        runId: 'precheck',
        idGen: this.idGen,
        memoryCeilingBytes: this.memoryCeilingBytes,
        entitlements: activeEntitlements,
      });
      checkCtx.assertEntitlements({
        operationId: op.id,
        totalInputRows,
        inputFileCount: Object.keys(resolvedInputs).length,
      });
    }

    const runId = this.idGen.next('run');
    const internalController = new CoreAbortController();
    this.inFlightControllers.set(runId, internalController);

    const onExternalAbort = () => internalController.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        this.inFlightControllers.delete(runId);
        throw new PlatformError({
          code: 'CANCELLED',
          title: 'Operation cancelled',
          whatHappened: `${op.title} was cancelled before starting.`,
          whatIsUntouched: 'Workspace versions and ledger remain unchanged.',
          nextStep: 'Run again whenever you are ready.',
        });
      }
      options.signal.addEventListener?.('abort', onExternalAbort, { once: true });
    }

    const startedAt = this.idGen.now();

    try {
      const outputs = await this.backend.execute({
        operationId: op.id,
        inputs: resolvedInputs,
        config: validConfig,
        runId,
        signal: internalController.signal,
        idGen: this.idGen,
        memoryCeilingBytes: this.memoryCeilingBytes,
        entitlements: activeEntitlements,
        onProgress: options?.onProgress,
      });

      if (internalController.signal.aborted) {
        throw new PlatformError({
          code: 'CANCELLED',
          title: 'Operation cancelled',
          whatHappened: `${op.title} was stopped mid-run.`,
          whatIsUntouched: 'Partial outputs were discarded; versions and ledger remain untouched.',
          nextStep: 'Restart the operation when ready.',
        });
      }

      // Check memory budget for newly emitted versions
      if (outputs.versions) {
        let totalNewBytes = 0;
        for (const ver of Object.values(outputs.versions)) {
          totalNewBytes += ver.estimateMemoryBytes();
        }
        if (totalNewBytes > this.memoryCeilingBytes) {
          throw new PlatformError({
            code: 'MEMORY_CEILING_EXCEEDED',
            title: 'Browser memory ceiling exceeded',
            whatHappened: `Operation outputs (${(totalNewBytes / (1024 * 1024)).toFixed(1)} MB) exceed the ${(this.memoryCeilingBytes / (1024 * 1024)).toFixed(1)} MB ceiling.`,
            whatIsUntouched: 'Outputs were rejected and not committed to the ledger.',
            nextStep: 'Filter or partition the input dataset and run again.',
          });
        }
      }

      // Atomic commit into VersionStore + Artifacts + Ledger
      const outputVersionIds: Record<string, string> = {};
      if (outputs.versions) {
        for (const [slot, ver] of Object.entries(outputs.versions)) {
          this.versions.put(ver);
          outputVersionIds[slot] = ver.id;
        }
      }

      const artifactIds: string[] = [];
      if (outputs.artifacts) {
        for (const art of outputs.artifacts) {
          this.artifacts.set(art.id, art);
          artifactIds.push(art.id);
        }
      }

      const completedAt = this.idGen.now();
      const run = this.ledger.append({
        id: runId,
        parentRunId: cmd.parentRunId,
        operationId: op.id,
        operationVersion: op.version,
        timestamp: completedAt,
        durationMs: Math.max(1, completedAt - startedAt),
        inputVersionIds: cmd.inputs,
        outputVersionIds,
        artifactIds,
        config: validConfig,
        configSummary: cmd.configSummary ?? {},
        summary: outputs.summary ?? op.title,
        stats: outputs.stats ?? {},
      });

      return { run, outputs };
    } catch (err) {
      if (err instanceof PlatformError) {
        throw err;
      }
      throw new PlatformError({
        code: 'EXECUTION_FAILED',
        title: `${op.title} failed`,
        whatHappened: err instanceof Error ? err.message : 'Unexpected operation failure.',
        whatIsUntouched: 'Workspace versions and ledger entries prior to this run remain intact.',
        nextStep: 'Inspect the configuration or source columns and retry.',
      });
    } finally {
      this.inFlightControllers.delete(runId);
      options?.signal?.removeEventListener?.('abort', onExternalAbort);
    }
  }

  public cancelAll(): void {
    for (const ctrl of this.inFlightControllers.values()) {
      ctrl.abort();
    }
  }
}
