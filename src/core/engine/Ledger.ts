import { sha256String } from '../model/hash';
import { PlatformError } from '../model/types';

export const GENESIS_PREV_HASH = '0'.repeat(64);

export interface OperationRun {
  readonly id: string;
  readonly seq: number;
  readonly parentRunId: string | null;
  readonly operationId: string;
  readonly operationVersion: string;
  readonly timestamp: number;
  readonly durationMs: number;
  readonly status: 'committed';
  readonly inputVersionIds: Readonly<Record<string, string>>;
  readonly outputVersionIds: Readonly<Record<string, string>>;
  readonly artifactIds: readonly string[];
  readonly configHash: string;
  readonly configSummary: Readonly<Record<string, unknown>>;
  readonly summary: string;
  readonly stats: Readonly<Record<string, number>>;
  readonly prevHash: string;
  readonly hash: string;
}

export interface AppendRunInput {
  readonly id: string;
  readonly parentRunId?: string | null;
  readonly operationId: string;
  readonly operationVersion: string;
  readonly timestamp: number;
  readonly durationMs: number;
  readonly inputVersionIds: Readonly<Record<string, string>>;
  readonly outputVersionIds: Readonly<Record<string, string>>;
  readonly artifactIds?: readonly string[];
  readonly config: unknown;
  readonly configSummary?: Readonly<Record<string, unknown>>;
  readonly summary: string;
  readonly stats?: Readonly<Record<string, number>>;
}

export interface LedgerVerificationResult {
  readonly valid: boolean;
  readonly totalEntries: number;
  readonly brokenAtSeq?: number;
  readonly reason?: string;
}

/**
 * Deterministic canonical JSON serializer with sorted object keys so hashes match identically across runs.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return 'null';
    }
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJsonStringify(v)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const parts: string[] = [];
    for (const k of keys) {
      if (obj[k] !== undefined) {
        parts.push(`${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
      }
    }
    return `{${parts.join(',')}}`;
  }
  return 'null';
}

export function computeOperationRunHash(run: Omit<OperationRun, 'hash'>): string {
  return sha256String(canonicalJsonStringify(run));
}

export interface SerializedLedger {
  readonly version: 1;
  readonly headRunId: string | null;
  readonly entries: readonly OperationRun[];
  readonly configsByRunId?: Readonly<Record<string, unknown>>;
}

/**
 * Append-only, SHA-256 hash-chained Operation Ledger with branching checkout, undo, and redo.
 * Committed entries are never mutated or deleted; undoing moves the active head pointer
 * backward along `parentRunId`, and appending from an earlier head opens a new branch.
 */
export class Ledger {
  private readonly entries: OperationRun[] = [];
  private readonly byId = new Map<string, OperationRun>();
  private readonly configsByRunId = new Map<string, unknown>();
  private readonly forwardRedoByRunId = new Map<string, string>();
  private headRunId: string | null = null;

  public append(input: AppendRunInput): OperationRun {
    if (this.byId.has(input.id)) {
      throw new Error(`Duplicate run id "${input.id}" in Ledger.`);
    }

    const parentRunId =
      input.parentRunId !== undefined ? input.parentRunId : this.headRunId;
    if (parentRunId !== null && !this.byId.has(parentRunId)) {
      throw new Error(`Parent run "${parentRunId}" does not exist in Ledger.`);
    }

    const seq = this.entries.length;
    const prevHash =
      seq === 0 ? GENESIS_PREV_HASH : this.entries[seq - 1]!.hash;
    const configHash = sha256String(canonicalJsonStringify(input.config ?? {}));

    const unsigned: Omit<OperationRun, 'hash'> = {
      id: input.id,
      seq,
      parentRunId,
      operationId: input.operationId,
      operationVersion: input.operationVersion,
      timestamp: input.timestamp,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      status: 'committed',
      inputVersionIds: { ...input.inputVersionIds },
      outputVersionIds: { ...input.outputVersionIds },
      artifactIds: [...(input.artifactIds ?? [])],
      configHash,
      configSummary: { ...(input.configSummary ?? {}) },
      summary: input.summary,
      stats: { ...(input.stats ?? {}) },
      prevHash,
    };

    const run: OperationRun = {
      ...unsigned,
      hash: computeOperationRunHash(unsigned),
    };

    this.entries.push(run);
    this.byId.set(run.id, run);
    this.configsByRunId.set(run.id, input.config ?? {});
    if (parentRunId !== null) {
      this.forwardRedoByRunId.set(parentRunId, run.id);
    } else {
      this.forwardRedoByRunId.set('__ROOT__', run.id);
    }
    this.headRunId = run.id;
    return run;
  }

  public getHead(): OperationRun | null {
    return this.headRunId ? (this.byId.get(this.headRunId) ?? null) : null;
  }

  public getHeadRunId(): string | null {
    return this.headRunId;
  }

  public getChainHead(): string {
    return this.getHead()?.hash ?? GENESIS_PREV_HASH;
  }

  public getRun(runId: string): OperationRun | undefined {
    return this.byId.get(runId);
  }

  public getRunConfig(runId: string): unknown {
    return this.configsByRunId.get(runId);
  }

  public getTimeline(): readonly OperationRun[] {
    return [...this.entries];
  }

  /**
   * Returns committed runs from genesis root along `parentRunId` up to current `headRunId`.
   */
  public getActiveBranchRuns(): OperationRun[] {
    const chain: OperationRun[] = [];
    let cursor = this.headRunId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const entry = this.byId.get(cursor);
      if (!entry) {
        break;
      }
      chain.push(entry);
      cursor = entry.parentRunId;
    }
    return chain.reverse();
  }

  public canUndo(): boolean {
    return this.headRunId !== null;
  }

  public canRedo(): boolean {
    const key = this.headRunId ?? '__ROOT__';
    const nextId = this.forwardRedoByRunId.get(key);
    return nextId !== undefined && this.byId.has(nextId);
  }

  public undo(): OperationRun | null {
    const head = this.getHead();
    if (!head) {
      return null;
    }
    const redoTargetKey = head.parentRunId ?? '__ROOT__';
    this.forwardRedoByRunId.set(redoTargetKey, head.id);
    this.headRunId = head.parentRunId;
    return this.getHead();
  }

  public redo(): OperationRun | null {
    const key = this.headRunId ?? '__ROOT__';
    const nextId = this.forwardRedoByRunId.get(key);
    if (!nextId) {
      return null;
    }
    const target = this.byId.get(nextId);
    if (!target) {
      return null;
    }
    this.headRunId = target.id;
    return target;
  }

  public checkout(runId: string | null): OperationRun | null {
    if (runId === null) {
      this.headRunId = null;
      return null;
    }
    const target = this.byId.get(runId);
    if (!target) {
      throw new PlatformError({
        code: 'RUN_NOT_FOUND',
        title: 'Ledger entry not found',
        whatHappened: `Cannot checkout unknown ledger run "${runId}".`,
        whatIsUntouched: 'The active branch head and history are unchanged.',
        nextStep: 'Select a committed run from the ledger timeline.',
      });
    }
    // Re-point redo links along path back from root -> target so redo reflects this branch
    const branchChain: OperationRun[] = [];
    let cur: OperationRun | undefined = target;
    while (cur) {
      branchChain.push(cur);
      cur = cur.parentRunId ? this.byId.get(cur.parentRunId) : undefined;
    }
    branchChain.reverse();
    for (let i = 0; i < branchChain.length; i += 1) {
      const node = branchChain[i]!;
      const parentKey = node.parentRunId ?? '__ROOT__';
      this.forwardRedoByRunId.set(parentKey, node.id);
    }
    this.headRunId = target.id;
    return target;
  }

  public verifyChain(): LedgerVerificationResult {
    let expectedPrevHash = GENESIS_PREV_HASH;
    for (let i = 0; i < this.entries.length; i += 1) {
      const entry = this.entries[i]!;
      if (entry.seq !== i) {
        return {
          valid: false,
          totalEntries: this.entries.length,
          brokenAtSeq: i,
          reason: `Sequence mismatch at index ${i}: found seq=${entry.seq}.`,
        };
      }
      if (entry.prevHash !== expectedPrevHash) {
        return {
          valid: false,
          totalEntries: this.entries.length,
          brokenAtSeq: i,
          reason: `Broken prevHash link at seq ${i}.`,
        };
      }
      const { hash, ...unsigned } = entry;
      const recomputed = computeOperationRunHash(unsigned);
      if (recomputed !== hash) {
        return {
          valid: false,
          totalEntries: this.entries.length,
          brokenAtSeq: i,
          reason: `Content hash tampered at seq ${i} (${entry.operationId}).`,
        };
      }
      expectedPrevHash = hash;
    }
    return { valid: true, totalEntries: this.entries.length };
  }

  public exportJson(): SerializedLedger {
    const configsByRunId: Record<string, unknown> = {};
    for (const [k, v] of this.configsByRunId.entries()) {
      configsByRunId[k] = v;
    }
    return {
      version: 1,
      headRunId: this.headRunId,
      entries: this.entries.map((e) => ({ ...e })),
      configsByRunId,
    };
  }

  public static fromJson(snapshot: SerializedLedger): Ledger {
    const ledger = new Ledger();
    for (const entry of snapshot.entries) {
      ledger.entries.push(entry);
      ledger.byId.set(entry.id, entry);
      if (snapshot.configsByRunId && snapshot.configsByRunId[entry.id] !== undefined) {
        ledger.configsByRunId.set(entry.id, snapshot.configsByRunId[entry.id]);
      }
      const key = entry.parentRunId ?? '__ROOT__';
      ledger.forwardRedoByRunId.set(key, entry.id);
    }
    const check = ledger.verifyChain();
    if (!check.valid) {
      throw new PlatformError({
        code: 'LEDGER_TAMPERED',
        title: 'Operation ledger verification failed',
        whatHappened: check.reason ?? 'Hash chain verification failed on loaded ledger.',
        whatIsUntouched: 'Corrupted ledger was rejected before applying state.',
        nextStep: 'Start a fresh workspace or restore an uncorrupted workspace snapshot.',
      });
    }
    if (snapshot.headRunId !== null && ledger.byId.has(snapshot.headRunId)) {
      ledger.checkout(snapshot.headRunId);
    } else if (ledger.entries.length > 0) {
      ledger.headRunId = ledger.entries[ledger.entries.length - 1]!.id;
    }
    return ledger;
  }
}
