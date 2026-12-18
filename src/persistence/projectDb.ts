import { Ledger, type SerializedLedger } from '../core/engine/Ledger';
import type {
  ColumnChunkEncoding,
  ColumnChunkSet,
  ColumnStore,
  SparseTextChunk,
} from '../core/model/ColumnStore';
import {
  createDatasetVersion,
  type DatasetVersion,
} from '../core/model/DatasetVersion';
import type { VersionLineage } from '../core/model/Lineage';
import type {
  ColumnDef,
  CoreCell,
  CoreWarning,
  RootOriginMeta,
} from '../core/model/types';
import type { WorkflowDefinition } from '../core/workflows/types';
import { gzipCompressBytes, gzipDecompressBytes } from './compression';
import {
  decryptBytesWithPassphrase,
  encryptBytesWithPassphrase,
  type EncryptionMetadata,
} from './crypto';
import { clearAllSavedWorkflows, loadSavedWorkflows } from './workflowStorage';

export const PROJECT_DB_NAME = 'alveil-projects-db';
export const PROJECT_DB_VERSION = 1;
export const PROJECTS_STORE = 'projects';
export const PAYLOADS_STORE = 'payloads';
export const AUTOSAVE_ENABLED_BY_DEFAULT = false;

export class ProjectStorageQuotaError extends Error {
  public readonly code = 'QUOTA_EXCEEDED' as const;
  public readonly whatHappened: string;
  public readonly nextStep: string;

  constructor(whatHappened?: string) {
    const msg =
      whatHappened ??
      'Browser local storage quota exceeded while saving this project.';
    super(msg);
    this.name = 'ProjectStorageQuotaError';
    this.whatHappened = msg;
    this.nextStep =
      'Export the workspace as an encrypted .alveil file to disk, or delete unused local projects before saving again.';
  }
}

export type SerializedColumnChunkEncoding =
  | {
      readonly kind: 'float64';
      readonly length: number;
      readonly values: readonly (number | null)[];
      readonly validBits: readonly number[];
      readonly textFallback?: readonly [number, string][];
    }
  | {
      readonly kind: 'bool';
      readonly length: number;
      readonly valueBits: readonly number[];
      readonly validBits: readonly number[];
      readonly textFallback?: readonly [number, string][];
    }
  | {
      readonly kind: 'dict-string';
      readonly length: number;
      readonly codes: readonly number[];
      readonly dict: readonly string[];
    }
  | {
      readonly kind: 'raw-array';
      readonly length: number;
      readonly values: readonly CoreCell[];
    };

export interface SerializedSparseTextChunk {
  readonly indices: readonly number[];
  readonly values: readonly string[];
}

export interface SerializedColumnChunkSet {
  readonly columnId: string;
  readonly chunks: readonly SerializedColumnChunkEncoding[];
  readonly displayTextChunks?: readonly (SerializedSparseTextChunk | null)[];
  readonly formulaChunks?: readonly (SerializedSparseTextChunk | null)[];
}

export interface SerializedDatasetVersionRecord {
  readonly id: string;
  readonly parentIds: readonly string[];
  readonly rootVersionId: string;
  readonly operationRunId: string | null;
  readonly label: string;
  readonly origin: RootOriginMeta;
  readonly createdAt: number;
  readonly schema: readonly ColumnDef[];
  readonly rowCount: number;
  readonly chunkSize: number;
  readonly columnOrder: readonly string[];
  readonly columns: Readonly<Record<string, SerializedColumnChunkSet>>;
  readonly lineage: VersionLineage;
  readonly warnings: readonly CoreWarning[];
  readonly contentHash: string;
}

export interface SavedWorkspacePayload {
  readonly schemaVersion: 1 | 2;
  readonly workspaceName: string;
  readonly savedAt: number;
  readonly datasetOrder: readonly string[];
  readonly activeDatasetId: string | null;
  readonly leftDatasetId: string | null;
  readonly rightDatasetId: string | null;
  readonly rootVersionIdByDatasetId: Readonly<Record<string, string>>;
  readonly activeVersionIdByDatasetId: Readonly<Record<string, string>>;
  readonly versions: readonly SerializedDatasetVersionRecord[];
  readonly ledger: SerializedLedger;
  readonly workflows: readonly WorkflowDefinition[];
  readonly issues?: readonly unknown[];
  readonly qualitySnapshots?: Readonly<Record<string, readonly unknown[]>>;
  readonly qualityWeights?: Readonly<Record<string, number>>;
  readonly validationProfiles?: readonly unknown[];
  readonly settings: {
    readonly uiMode: 'guided' | 'advanced';
    readonly autosaveEnabled: boolean;
  };
}

export interface SavedProjectMeta {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly datasetCount: number;
  readonly totalRows: number;
  readonly workflowCount: number;
  readonly encrypted: boolean;
  readonly encryptionMeta: EncryptionMetadata | null;
  readonly compression: 'gzip' | 'none';
  readonly storedByteSize: number;
  readonly uncompressedByteSize: number;
}

export interface StoredProjectBinaryRecord {
  readonly projectId: string;
  readonly bytes: Uint8Array;
}

export interface LocalStorageUsageSummary {
  readonly usedBytes: number;
  readonly quotaBytes: number | null;
  readonly projectCount: number;
  readonly workflowCount: number;
  readonly uncompressedBytes: number;
  readonly compressedBytesSaved: number;
}

function serializeChunk(chunk: ColumnChunkEncoding): SerializedColumnChunkEncoding {
  switch (chunk.kind) {
    case 'float64':
      return {
        kind: 'float64',
        length: chunk.length,
        values: Array.from(chunk.values, (v) => (Number.isNaN(v) ? null : v)),
        validBits: Array.from(chunk.validBits),
        textFallback: chunk.textFallback ? Array.from(chunk.textFallback.entries()) : undefined,
      };
    case 'bool':
      return {
        kind: 'bool',
        length: chunk.length,
        valueBits: Array.from(chunk.valueBits),
        validBits: Array.from(chunk.validBits),
        textFallback: chunk.textFallback ? Array.from(chunk.textFallback.entries()) : undefined,
      };
    case 'dict-string':
      return {
        kind: 'dict-string',
        length: chunk.length,
        codes: Array.from(chunk.codes),
        dict: [...chunk.dict],
      };
    case 'raw-array':
      return {
        kind: 'raw-array',
        length: chunk.length,
        values: [...chunk.values],
      };
  }
}

function deserializeChunk(chunk: SerializedColumnChunkEncoding): ColumnChunkEncoding {
  switch (chunk.kind) {
    case 'float64':
      return {
        kind: 'float64',
        length: chunk.length,
        values: Float64Array.from(chunk.values.map((v) => (v === null ? Number.NaN : v))),
        validBits: Uint8Array.from(chunk.validBits),
        textFallback: chunk.textFallback ? new Map(chunk.textFallback) : undefined,
      };
    case 'bool':
      return {
        kind: 'bool',
        length: chunk.length,
        valueBits: Uint8Array.from(chunk.valueBits),
        validBits: Uint8Array.from(chunk.validBits),
        textFallback: chunk.textFallback ? new Map(chunk.textFallback) : undefined,
      };
    case 'dict-string':
      return {
        kind: 'dict-string',
        length: chunk.length,
        codes: Uint32Array.from(chunk.codes),
        dict: [...chunk.dict],
      };
    case 'raw-array':
      return {
        kind: 'raw-array',
        length: chunk.length,
        values: [...chunk.values],
      };
  }
}

function serializeSparseChunks(
  list: readonly (SparseTextChunk | null)[] | undefined,
): (SerializedSparseTextChunk | null)[] | undefined {
  if (!list) return undefined;
  return list.map((item) =>
    item ? { indices: Array.from(item.indices), values: [...item.values] } : null,
  );
}

function deserializeSparseChunks(
  list: readonly (SerializedSparseTextChunk | null)[] | undefined,
): (SparseTextChunk | null)[] | undefined {
  if (!list) return undefined;
  return list.map((item) =>
    item ? { indices: Uint32Array.from(item.indices), values: [...item.values] } : null,
  );
}

export function serializeDatasetVersionRecord(
  version: DatasetVersion,
): SerializedDatasetVersionRecord {
  const columns: Record<string, SerializedColumnChunkSet> = {};
  for (const colId of version.store.columnOrder) {
    const chunkSet = version.store.columns[colId];
    if (!chunkSet) continue;
    columns[colId] = {
      columnId: chunkSet.columnId,
      chunks: chunkSet.chunks.map(serializeChunk),
      displayTextChunks: serializeSparseChunks(chunkSet.displayTextChunks),
      formulaChunks: serializeSparseChunks(chunkSet.formulaChunks),
    };
  }
  return {
    id: version.id,
    parentIds: [...version.parentIds],
    rootVersionId: version.rootVersionId,
    operationRunId: version.operationRunId,
    label: version.label,
    origin: version.origin,
    createdAt: version.createdAt,
    schema: [...version.schema],
    rowCount: version.rowCount,
    chunkSize: version.store.chunkSize,
    columnOrder: [...version.store.columnOrder],
    columns,
    lineage: version.lineage,
    warnings: [...version.warnings],
    contentHash: version.getContentHash(),
  };
}

export function deserializeDatasetVersionRecord(
  rec: SerializedDatasetVersionRecord,
): DatasetVersion {
  const columns: Record<string, ColumnChunkSet> = {};
  for (const colId of rec.columnOrder) {
    const src = rec.columns[colId];
    if (!src) continue;
    columns[colId] = {
      columnId: src.columnId,
      chunks: src.chunks.map(deserializeChunk),
      displayTextChunks: deserializeSparseChunks(src.displayTextChunks),
      formulaChunks: deserializeSparseChunks(src.formulaChunks),
    };
  }
  const store: ColumnStore = {
    chunkSize: rec.chunkSize,
    rowCount: rec.rowCount,
    columnOrder: [...rec.columnOrder],
    columns,
  };
  return createDatasetVersion({
    id: rec.id,
    parentIds: rec.parentIds,
    rootVersionId: rec.rootVersionId,
    operationRunId: rec.operationRunId,
    label: rec.label,
    origin: rec.origin,
    createdAt: rec.createdAt,
    schema: rec.schema,
    store,
    lineage: rec.lineage,
    warnings: rec.warnings,
    precomputedHash: rec.contentHash,
  });
}

export async function encodeWorkspacePayload(
  payload: SavedWorkspacePayload,
  passphrase?: string,
): Promise<{
  storedBytes: Uint8Array;
  uncompressedByteSize: number;
  compression: 'gzip' | 'none';
  encrypted: boolean;
  encryptionMeta: EncryptionMetadata | null;
}> {
  const jsonText = JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(jsonText);
  const compressed = await gzipCompressBytes(rawBytes);

  if (passphrase && passphrase.trim().length > 0) {
    const enc = await encryptBytesWithPassphrase(compressed.bytes, passphrase);
    return {
      storedBytes: enc.ciphertext,
      uncompressedByteSize: rawBytes.byteLength,
      compression: compressed.algorithm,
      encrypted: true,
      encryptionMeta: enc.metadata,
    };
  }

  return {
    storedBytes: compressed.bytes,
    uncompressedByteSize: rawBytes.byteLength,
    compression: compressed.algorithm,
    encrypted: false,
    encryptionMeta: null,
  };
}

export async function decodeWorkspacePayload(params: {
  storedBytes: Uint8Array;
  compression: 'gzip' | 'none';
  encrypted: boolean;
  encryptionMeta: EncryptionMetadata | null;
  passphrase?: string;
}): Promise<SavedWorkspacePayload> {
  let compressedBytes = params.storedBytes;
  if (params.encrypted) {
    if (!params.encryptionMeta) {
      throw new Error('Encrypted payload is missing key derivation metadata.');
    }
    compressedBytes = await decryptBytesWithPassphrase(
      params.storedBytes,
      params.passphrase ?? '',
      params.encryptionMeta,
    );
  }
  const plainBytes = await gzipDecompressBytes(
    compressedBytes,
    params.compression,
  );
  const jsonText = new TextDecoder().decode(plainBytes);
  const parsed = JSON.parse(jsonText) as SavedWorkspacePayload;
  if (!parsed || typeof parsed !== 'object' || !parsed.ledger || !parsed.versions) {
    throw new Error('Corrupted project payload structure.');
  }
  // Verify immutable hash chain upon load
  Ledger.fromJson(parsed.ledger);
  return parsed;
}

export interface ProjectStorageBackend {
  putProject(meta: SavedProjectMeta, payloadBytes: Uint8Array): Promise<void>;
  updateProjectMeta(meta: SavedProjectMeta): Promise<void>;
  getProjectMeta(projectId: string): Promise<SavedProjectMeta | null>;
  getProjectPayload(projectId: string): Promise<Uint8Array | null>;
  listProjects(): Promise<SavedProjectMeta[]>;
  deleteProject(projectId: string): Promise<void>;
  clearAll(): Promise<void>;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name ?? '';
  const msg = (err as { message?: string }).message ?? '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    msg.toLowerCase().includes('quota')
  );
}

class InMemoryProjectBackend implements ProjectStorageBackend {
  private readonly metas = new Map<string, SavedProjectMeta>();
  private readonly payloads = new Map<string, Uint8Array>();

  async putProject(meta: SavedProjectMeta, payloadBytes: Uint8Array): Promise<void> {
    this.metas.set(meta.id, meta);
    this.payloads.set(meta.id, new Uint8Array(payloadBytes));
  }

  async updateProjectMeta(meta: SavedProjectMeta): Promise<void> {
    this.metas.set(meta.id, meta);
  }

  async getProjectMeta(projectId: string): Promise<SavedProjectMeta | null> {
    return this.metas.get(projectId) ?? null;
  }

  async getProjectPayload(projectId: string): Promise<Uint8Array | null> {
    const p = this.payloads.get(projectId);
    return p ? new Uint8Array(p) : null;
  }

  async listProjects(): Promise<SavedProjectMeta[]> {
    return Array.from(this.metas.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteProject(projectId: string): Promise<void> {
    this.metas.delete(projectId);
    this.payloads.delete(projectId);
  }

  async clearAll(): Promise<void> {
    this.metas.clear();
    this.payloads.clear();
  }
}

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PROJECT_DB_NAME, PROJECT_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PAYLOADS_STORE)) {
        db.createObjectStore(PAYLOADS_STORE, { keyPath: 'projectId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local project database.'));
  });
}

class IndexedDbProjectBackend implements ProjectStorageBackend {
  async putProject(meta: SavedProjectMeta, payloadBytes: Uint8Array): Promise<void> {
    const db = await openIndexedDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE, PAYLOADS_STORE], 'readwrite');
        tx.objectStore(PROJECTS_STORE).put(meta);
        tx.objectStore(PAYLOADS_STORE).put({
          projectId: meta.id,
          bytes: new Uint8Array(payloadBytes),
        } satisfies StoredProjectBinaryRecord);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
      });
    } catch (err) {
      if (isQuotaError(err)) {
        throw new ProjectStorageQuotaError();
      }
      throw err;
    } finally {
      db.close();
    }
  }

  async updateProjectMeta(meta: SavedProjectMeta): Promise<void> {
    const db = await openIndexedDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE], 'readwrite');
        tx.objectStore(PROJECTS_STORE).put(meta);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to update project metadata.'));
      });
    } catch (err) {
      if (isQuotaError(err)) {
        throw new ProjectStorageQuotaError();
      }
      throw err;
    } finally {
      db.close();
    }
  }

  async getProjectMeta(projectId: string): Promise<SavedProjectMeta | null> {
    const db = await openIndexedDb();
    try {
      return await new Promise<SavedProjectMeta | null>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE], 'readonly');
        const req = tx.objectStore(PROJECTS_STORE).get(projectId);
        req.onsuccess = () => resolve((req.result as SavedProjectMeta | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read project metadata.'));
      });
    } finally {
      db.close();
    }
  }

  async getProjectPayload(projectId: string): Promise<Uint8Array | null> {
    const db = await openIndexedDb();
    try {
      return await new Promise<Uint8Array | null>((resolve, reject) => {
        const tx = db.transaction([PAYLOADS_STORE], 'readonly');
        const req = tx.objectStore(PAYLOADS_STORE).get(projectId);
        req.onsuccess = () => {
          const res = req.result as StoredProjectBinaryRecord | undefined;
          if (!res) {
            resolve(null);
            return;
          }
          resolve(res.bytes instanceof Uint8Array ? res.bytes : new Uint8Array(res.bytes));
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to read project payload.'));
      });
    } finally {
      db.close();
    }
  }

  async listProjects(): Promise<SavedProjectMeta[]> {
    const db = await openIndexedDb();
    try {
      return await new Promise<SavedProjectMeta[]>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE], 'readonly');
        const req = tx.objectStore(PROJECTS_STORE).getAll();
        req.onsuccess = () => {
          const rows = (req.result as SavedProjectMeta[] | undefined) ?? [];
          rows.sort((a, b) => b.updatedAt - a.updatedAt);
          resolve(rows);
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to list saved projects.'));
      });
    } finally {
      db.close();
    }
  }

  async deleteProject(projectId: string): Promise<void> {
    const db = await openIndexedDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE, PAYLOADS_STORE], 'readwrite');
        tx.objectStore(PROJECTS_STORE).delete(projectId);
        tx.objectStore(PAYLOADS_STORE).delete(projectId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete saved project.'));
      });
    } finally {
      db.close();
    }
  }

  async clearAll(): Promise<void> {
    const db = await openIndexedDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PROJECTS_STORE, PAYLOADS_STORE], 'readwrite');
        tx.objectStore(PROJECTS_STORE).clear();
        tx.objectStore(PAYLOADS_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to wipe saved projects.'));
      });
    } finally {
      db.close();
    }
  }
}

const memoryFallbackBackend = new InMemoryProjectBackend();

export function createDefaultProjectBackend(): ProjectStorageBackend {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbProjectBackend();
  }
  return memoryFallbackBackend;
}

export class ProjectRepository {
  private readonly backend: ProjectStorageBackend;

  constructor(backend: ProjectStorageBackend = createDefaultProjectBackend()) {
    this.backend = backend;
  }

  async saveProject(params: {
    id?: string;
    name: string;
    payload: SavedWorkspacePayload;
    passphrase?: string;
  }): Promise<SavedProjectMeta> {
    const now = Date.now();
    const id = params.id ?? `proj_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = params.id ? await this.backend.getProjectMeta(params.id) : null;

    const encoded = await encodeWorkspacePayload(params.payload, params.passphrase);
    const totalRows = params.payload.versions
      .filter((v) =>
        Object.values(params.payload.activeVersionIdByDatasetId).includes(v.id),
      )
      .reduce((sum, v) => sum + v.rowCount, 0);

    const meta: SavedProjectMeta = {
      id,
      name: params.name.trim() || 'Untitled Project',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      datasetCount: params.payload.datasetOrder.length,
      totalRows,
      workflowCount: params.payload.workflows.length,
      encrypted: encoded.encrypted,
      encryptionMeta: encoded.encryptionMeta,
      compression: encoded.compression,
      storedByteSize: encoded.storedBytes.byteLength,
      uncompressedByteSize: encoded.uncompressedByteSize,
    };

    await this.backend.putProject(meta, encoded.storedBytes);
    return meta;
  }

  async loadProject(
    projectId: string,
    passphrase?: string,
  ): Promise<{ meta: SavedProjectMeta; payload: SavedWorkspacePayload }> {
    const meta = await this.backend.getProjectMeta(projectId);
    const bytes = await this.backend.getProjectPayload(projectId);
    if (!meta || !bytes) {
      throw new Error(`Saved project "${projectId}" was not found locally.`);
    }
    const payload = await decodeWorkspacePayload({
      storedBytes: bytes,
      compression: meta.compression,
      encrypted: meta.encrypted,
      encryptionMeta: meta.encryptionMeta,
      passphrase,
    });
    return { meta, payload };
  }

  async listProjects(): Promise<SavedProjectMeta[]> {
    return this.backend.listProjects();
  }

  async renameProject(projectId: string, newName: string): Promise<SavedProjectMeta> {
    const meta = await this.backend.getProjectMeta(projectId);
    if (!meta) {
      throw new Error(`Project "${projectId}" not found.`);
    }
    const updated: SavedProjectMeta = {
      ...meta,
      name: newName.trim() || meta.name,
      updatedAt: Date.now(),
    };
    await this.backend.updateProjectMeta(updated);
    return updated;
  }

  async duplicateProject(projectId: string): Promise<SavedProjectMeta> {
    const meta = await this.backend.getProjectMeta(projectId);
    const payloadBytes = await this.backend.getProjectPayload(projectId);
    if (!meta || !payloadBytes) {
      throw new Error(`Project "${projectId}" not found.`);
    }
    const now = Date.now();
    const copyMeta: SavedProjectMeta = {
      ...meta,
      id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${meta.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    await this.backend.putProject(copyMeta, payloadBytes);
    return copyMeta;
  }

  async deleteProject(projectId: string): Promise<void> {
    await this.backend.deleteProject(projectId);
  }

  async getRawProjectRecord(
    projectId: string,
  ): Promise<{ meta: SavedProjectMeta; storedBytes: Uint8Array } | null> {
    const meta = await this.backend.getProjectMeta(projectId);
    const storedBytes = await this.backend.getProjectPayload(projectId);
    if (!meta || !storedBytes) {
      return null;
    }
    return { meta, storedBytes };
  }

  async getStorageUsageSummary(): Promise<LocalStorageUsageSummary> {
    const projects = await this.listProjects();
    const workflows = loadSavedWorkflows();
    const projectBytes = projects.reduce((s, p) => s + p.storedByteSize, 0);
    const uncompressedBytes = projects.reduce((s, p) => s + p.uncompressedByteSize, 0);
    let quotaBytes: number | null = null;
    let estimatedUsage = projectBytes;

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (typeof est.quota === 'number') {
          quotaBytes = est.quota;
        }
        if (typeof est.usage === 'number' && est.usage > estimatedUsage) {
          estimatedUsage = est.usage;
        }
      } catch {
        // ignore unsupported browser estimate
      }
    }

    return {
      usedBytes: projectBytes > 0 ? Math.max(projectBytes, estimatedUsage) : projectBytes,
      quotaBytes,
      projectCount: projects.length,
      workflowCount: workflows.length,
      uncompressedBytes,
      compressedBytesSaved: Math.max(0, uncompressedBytes - projectBytes),
    };
  }

  async deleteAllLocalData(): Promise<void> {
    await this.backend.clearAll();
    clearAllSavedWorkflows();
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem('alveil.saved-recipes.v1');
        window.localStorage.removeItem('alveil.run-log.v1');
        window.localStorage.removeItem('alveil.ui-preferences.v1');
        window.localStorage.removeItem('alveil.validation-profiles.v1');
      } catch {
        // ignore
      }
    }
  }
}

export const defaultProjectRepository = new ProjectRepository();
