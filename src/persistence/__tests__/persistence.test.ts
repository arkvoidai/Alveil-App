import { describe, expect, it } from 'vitest';
import {
  getColumnStoreDisplayText,
  getColumnStoreFormula,
} from '../../core/model/ColumnStore';
import { Ledger } from '../../core/engine/Ledger';
import { buildRootDatasetVersion } from '../../core/model/DatasetVersion';
import { createDeterministicIdGenerator } from '../../core/model/id';
import { gzipCompressBytes, gzipDecompressBytes } from '../compression';
import {
  decryptBytesWithPassphrase,
  encryptBytesWithPassphrase,
  PBKDF2_ITERATIONS,
  ProjectDecryptError,
} from '../crypto';
import {
  AUTOSAVE_ENABLED_BY_DEFAULT,
  deserializeDatasetVersionRecord,
  ProjectRepository,
  ProjectStorageQuotaError,
  serializeDatasetVersionRecord,
  type ProjectStorageBackend,
  type SavedProjectMeta,
  type SavedWorkspacePayload,
} from '../projectDb';
import {
  exportAlveilArchiveBytes,
  importAlveilArchiveBytes,
  inspectAlveilArchiveManifest,
} from '../alveilArchive';

function buildSamplePayload(): SavedWorkspacePayload {
  const idGen = createDeterministicIdGenerator(1_740_000_900_000);
  const ver = buildRootDatasetVersion({
    id: idGen.next('ver'),
    label: 'invoices.csv',
    origin: {
      filename: 'invoices.csv',
      sheetName: null,
      format: 'csv',
      headerRowIndex: 0,
      byteSize: 256,
      importedVia: 'sample',
    },
    createdAt: idGen.now(),
    columns: [
      {
        id: 'ID',
        originalName: 'ID',
        displayName: 'ID',
        position: 0,
        inferredType: 'identifier',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
      {
        id: 'Amount',
        originalName: 'Amount',
        displayName: 'Amount',
        position: 1,
        inferredType: 'currency',
        confirmedType: null,
        nullCount: 1,
        rawPreserved: true,
        sampleValues: [],
      },
      {
        id: 'Ok',
        originalName: 'Ok',
        displayName: 'Ok',
        position: 2,
        inferredType: 'boolean',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
    ],
    columnData: {
      ID: { raw: ['INV-1', 'INV-2', 'INV-3'] },
      Amount: {
        raw: [125.5, null, 99.99],
        displayText: ['$125.50', undefined, '$99.99'],
        formula: [undefined, undefined, '=90+9.99'],
      },
      Ok: { raw: [true, false, true] },
    },
    rowCount: 3,
  });

  return {
    schemaVersion: 1,
    workspaceName: 'Q1 Monthly Close',
    savedAt: 1_740_000_950_000,
    datasetOrder: ['ds_1'],
    activeDatasetId: 'ds_1',
    leftDatasetId: 'ds_1',
    rightDatasetId: null,
    rootVersionIdByDatasetId: { ds_1: ver.id },
    activeVersionIdByDatasetId: { ds_1: ver.id },
    versions: [serializeDatasetVersionRecord(ver)],
    ledger: new Ledger().exportJson(),
    workflows: [],
    settings: {
      uiMode: 'guided',
      autosaveEnabled: false,
    },
  };
}

class MemoryTestBackend implements ProjectStorageBackend {
  public metas = new Map<string, SavedProjectMeta>();
  public payloads = new Map<string, Uint8Array>();

  async putProject(meta: SavedProjectMeta, payloadBytes: Uint8Array): Promise<void> {
    this.metas.set(meta.id, meta);
    this.payloads.set(meta.id, new Uint8Array(payloadBytes));
  }
  async updateProjectMeta(meta: SavedProjectMeta): Promise<void> {
    this.metas.set(meta.id, meta);
  }
  async getProjectMeta(id: string): Promise<SavedProjectMeta | null> {
    return this.metas.get(id) ?? null;
  }
  async getProjectPayload(id: string): Promise<Uint8Array | null> {
    return this.payloads.get(id) ?? null;
  }
  async listProjects(): Promise<SavedProjectMeta[]> {
    return Array.from(this.metas.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async deleteProject(id: string): Promise<void> {
    this.metas.delete(id);
    this.payloads.delete(id);
  }
  async clearAll(): Promise<void> {
    this.metas.clear();
    this.payloads.clear();
  }
}

describe('Batch 2 Persistence: Compression, WebCrypto, IndexedDB Repository & .alveil Archives', () => {
  it('keeps autosave disabled by default for explicit user consent', () => {
    expect(AUTOSAVE_ENABLED_BY_DEFAULT).toBe(false);
  });

  it('compresses and decompresses workspace bytes via gzip', async () => {
    const text = 'ALVEIL_ROW,'.repeat(400);
    const input = new TextEncoder().encode(text);
    const comp = await gzipCompressBytes(input);
    expect(comp.bytes.byteLength).toBeLessThan(input.byteLength);
    const out = await gzipDecompressBytes(comp.bytes, comp.algorithm);
    expect(new TextDecoder().decode(out)).toBe(text);
  });

  it('encrypts with PBKDF2 (>= 650k iterations) + AES-256-GCM and rejects wrong passphrases', async () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(650_000);
    const secret = new TextEncoder().encode('Confidential Ledger Snapshot');
    const enc = await encryptBytesWithPassphrase(secret, 'correct horse battery');
    expect(enc.metadata.iterations).toBeGreaterThanOrEqual(650_000);
    expect(enc.metadata.algorithm).toBe('AES-GCM-256');

    const dec = await decryptBytesWithPassphrase(
      enc.ciphertext,
      'correct horse battery',
      enc.metadata,
    );
    expect(new TextDecoder().decode(dec)).toBe('Confidential Ledger Snapshot');

    await expect(
      decryptBytesWithPassphrase(enc.ciphertext, 'wrong-passphrase', enc.metadata),
    ).rejects.toBeInstanceOf(ProjectDecryptError);

    await expect(
      decryptBytesWithPassphrase(enc.ciphertext, '', enc.metadata),
    ).rejects.toBeInstanceOf(ProjectDecryptError);
  });

  it('serializes and deserializes ColumnStore float64, bool, dict-string, and sparse formulas losslessly', () => {
    const payload = buildSamplePayload();
    const rec = payload.versions[0]!;
    const restored = deserializeDatasetVersionRecord(rec);
    expect(restored.getContentHash()).toBe(rec.contentHash);
    expect(restored.getCell('Amount', 0)).toBe(125.5);
    expect(restored.getCell('Amount', 1)).toBeNull();
    expect(restored.getCell('Ok', 0)).toBe(true);
    expect(restored.getCell('Ok', 1)).toBe(false);
    expect(getColumnStoreDisplayText(restored.store, 'Amount', 0)).toBe('$125.50');
    expect(getColumnStoreFormula(restored.store, 'Amount', 2)).toBe('=90+9.99');
  });

  it('manages project lifecycle, surfaces QuotaExceededError cleanly, and supports Delete All Local Data', async () => {
    const backend = new MemoryTestBackend();
    const repo = new ProjectRepository(backend);
    const payload = buildSamplePayload();

    const saved = await repo.saveProject({
      name: 'February Close',
      payload,
      passphrase: 'vault-passphrase-1',
    });
    expect(saved.encrypted).toBe(true);
    expect((await repo.listProjects()).length).toBe(1);

    // Wrong passphrase must throw ProjectDecryptError
    await expect(repo.loadProject(saved.id, 'bad-pass')).rejects.toBeInstanceOf(
      ProjectDecryptError,
    );

    const loaded = await repo.loadProject(saved.id, 'vault-passphrase-1');
    expect(loaded.payload.workspaceName).toBe('Q1 Monthly Close');

    const renamed = await repo.renameProject(saved.id, 'February Close (Final)');
    expect(renamed.name).toBe('February Close (Final)');

    const copy = await repo.duplicateProject(saved.id);
    expect(copy.name).toContain('(Copy)');
    expect((await repo.listProjects()).length).toBe(2);

    await repo.deleteAllLocalData();
    expect((await repo.listProjects()).length).toBe(0);

    // Simulated QuotaExceededError
    const quotaBackend: ProjectStorageBackend = {
      ...backend,
      async putProject() {
        throw new ProjectStorageQuotaError();
      },
      async updateProjectMeta() {},
      async getProjectMeta() {
        return null;
      },
      async getProjectPayload() {
        return null;
      },
      async listProjects() {
        return [];
      },
      async deleteProject() {},
      async clearAll() {},
    };
    const quotaRepo = new ProjectRepository(quotaBackend);
    await expect(
      quotaRepo.saveProject({ name: 'Big', payload }),
    ).rejects.toBeInstanceOf(ProjectStorageQuotaError);
  });

  it('exports and imports plaintext and passphrase-encrypted .alveil ZIP archives', async () => {
    const payload = buildSamplePayload();

    // Plaintext archive
    const plainZip = await exportAlveilArchiveBytes({
      projectName: 'Plain Archive',
      payload,
    });
    const plainManifest = inspectAlveilArchiveManifest(plainZip);
    expect(plainManifest.encrypted).toBe(false);
    const plainImported = await importAlveilArchiveBytes(plainZip);
    expect(plainImported.payload.versions[0]!.contentHash).toBe(
      payload.versions[0]!.contentHash,
    );

    // Encrypted archive
    const encZip = await exportAlveilArchiveBytes({
      projectName: 'Encrypted Archive',
      payload,
      passphrase: 'archive-secret-key',
    });
    const encManifest = inspectAlveilArchiveManifest(encZip);
    expect(encManifest.encrypted).toBe(true);
    expect(encManifest.encryptionMeta?.iterations).toBeGreaterThanOrEqual(650_000);

    await expect(importAlveilArchiveBytes(encZip)).rejects.toBeInstanceOf(
      ProjectDecryptError,
    );
    await expect(
      importAlveilArchiveBytes(encZip, 'wrong-key'),
    ).rejects.toBeInstanceOf(ProjectDecryptError);

    const encImported = await importAlveilArchiveBytes(encZip, 'archive-secret-key');
    expect(encImported.payload.workspaceName).toBe('Q1 Monthly Close');
    expect(deserializeDatasetVersionRecord(encImported.payload.versions[0]!).rowCount).toBe(3);
  });
});
