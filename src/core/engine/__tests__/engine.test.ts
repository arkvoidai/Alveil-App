import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defaultFileSource } from '../../connectors/FileSource';
import { encodeUtf8 } from '../../model/hash';
import { createDeterministicIdGenerator } from '../../model/id';
import { PlatformError } from '../../model/types';
import { CoreExecutor } from '../Executor';
import { Ledger } from '../Ledger';
import { CoreAbortController, type OperationDefinition } from '../Operation';
import { OperationRegistry } from '../OperationRegistry';
import {
  columnarDatasetToDatasetVersion,
  datasetVersionToColumnarDataset,
} from '../VersionBridge';
import { buildRootDatasetVersion } from '../../model/DatasetVersion';

function makeTinyVersion(idGen = createDeterministicIdGenerator()) {
  return buildRootDatasetVersion({
    id: idGen.next('ver'),
    label: 'tiny.csv',
    origin: {
      filename: 'tiny.csv',
      sheetName: null,
      format: 'csv',
      headerRowIndex: 0,
      byteSize: 64,
      importedVia: 'sample',
    },
    createdAt: idGen.now(),
    columns: [
      {
        id: 'col_a',
        originalName: 'Code',
        displayName: 'Code',
        position: 0,
        inferredType: 'string',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
    ],
    columnData: {
      col_a: { raw: ['alpha', 'beta'] },
    },
    rowCount: 2,
  });
}

describe('Core Engine: Registry, Hash-Chained Ledger, Executor & FileSource', () => {
  it('enforces Zod config validation and surfaces 4-part PlatformError', () => {
    const registry = new OperationRegistry();
    const op: OperationDefinition<{ factor: number }> = {
      id: 'test.scale',
      version: '1.0.0',
      category: 'prepare',
      title: 'Scale numbers',
      description: 'Test operation',
      configSchema: z.object({ factor: z.number().positive() }),
      execute: (inputs) => ({ versions: { out: inputs['input']! } }),
    };
    registry.register(op);

    expect(() => registry.validateConfig('test.scale', { factor: -5 })).toThrow(PlatformError);
    try {
      registry.validateConfig('test.scale', { factor: -5 });
    } catch (err) {
      const pe = err as PlatformError;
      expect(pe.payload.code).toBe('INVALID_CONFIG');
      expect(pe.payload.title.length).toBeGreaterThan(0);
      expect(pe.payload.whatHappened).toContain('factor');
      expect(pe.payload.whatIsUntouched.length).toBeGreaterThan(0);
      expect(pe.payload.nextStep.length).toBeGreaterThan(0);
    }
  });

  it('maintains SHA-256 hash chain, detects tampering, and supports branching undo/redo', () => {
    const ledger = new Ledger();
    const r1 = ledger.append({
      id: 'run_1',
      operationId: 'ingest.file',
      operationVersion: '1.0.0',
      timestamp: 1000,
      durationMs: 10,
      inputVersionIds: {},
      outputVersionIds: { out: 'ver_1' },
      config: { file: 'a.csv' },
      summary: 'Imported a.csv',
    });
    const r2 = ledger.append({
      id: 'run_2',
      operationId: 'prepare.trim',
      operationVersion: '1.0.0',
      timestamp: 2000,
      durationMs: 5,
      inputVersionIds: { dataset: 'ver_1' },
      outputVersionIds: { out: 'ver_2' },
      config: { cols: ['c0'] },
      summary: 'Trimmed c0',
    });

    expect(ledger.verifyChain()).toEqual({ valid: true, totalEntries: 2 });
    expect(r2.prevHash).toBe(r1.hash);

    // Undo moves head back without deleting entries
    ledger.undo();
    expect(ledger.getHeadRunId()).toBe('run_1');
    expect(ledger.getTimeline()).toHaveLength(2);
    expect(ledger.canRedo()).toBe(true);

    // Branch from r1
    const r3 = ledger.append({
      id: 'run_3',
      operationId: 'prepare.case',
      operationVersion: '1.0.0',
      timestamp: 3000,
      durationMs: 4,
      inputVersionIds: { dataset: 'ver_1' },
      outputVersionIds: { out: 'ver_3' },
      config: { mode: 'upper' },
      summary: 'Uppercased c0',
    });

    expect(ledger.getActiveBranchRuns().map((r) => r.id)).toEqual(['run_1', 'run_3']);
    expect(r3.parentRunId).toBe('run_1');
    expect(ledger.getTimeline()).toHaveLength(3);

    // Tamper detection on snapshot restore
    const snapshot = ledger.exportJson();
    const tampered = {
      ...snapshot,
      entries: snapshot.entries.map((e, idx) =>
        idx === 1 ? { ...e, summary: 'TAMPERED' } : e,
      ),
    };
    expect(() => Ledger.fromJson(tampered)).toThrow(PlatformError);
  });

  it('aborts cleanly with zero partial commits and enforces memory ceiling', async () => {
    const idGen = createDeterministicIdGenerator();
    const registry = new OperationRegistry();
    registry.register({
      id: 'test.noop',
      version: '1.0.0',
      category: 'prepare',
      title: 'No-op transform',
      description: 'Clones input version',
      configSchema: z.object({ failMidRun: z.boolean().optional() }),
      execute(inputs, cfg, ctx) {
        ctx.assertNotAborted();
        if (cfg.failMidRun) {
          throw new Error('Synthetic mid-run error');
        }
        return {
          versions: { out: inputs['dataset']! },
          summary: 'No-op complete',
        };
      },
    });

    const tiny = makeTinyVersion(idGen);
    const executor = new CoreExecutor({
      registry,
      idGen,
      memoryCeilingBytes: 128, // tiny cap to test guard
    });
    executor.versions.put(tiny);

    // Memory ceiling rejection
    await expect(
      executor.run({
        operationId: 'test.noop',
        inputs: { dataset: tiny.id },
        config: {},
      }),
    ).rejects.toMatchObject({
      payload: { code: 'MEMORY_CEILING_EXCEEDED' },
    });
    expect(executor.ledger.getTimeline()).toHaveLength(0);

    // Mid-run failure does not commit
    const okExecutor = new CoreExecutor({ registry, idGen });
    okExecutor.versions.put(tiny);
    await expect(
      okExecutor.run({
        operationId: 'test.noop',
        inputs: { dataset: tiny.id },
        config: { failMidRun: true },
      }),
    ).rejects.toMatchObject({ payload: { code: 'EXECUTION_FAILED' } });
    expect(okExecutor.ledger.getTimeline()).toHaveLength(0);

    // Pre-cancelled signal leaves workspace untouched
    const ctrl = new CoreAbortController();
    ctrl.abort();
    await expect(
      okExecutor.run(
        {
          operationId: 'test.noop',
          inputs: { dataset: tiny.id },
          config: {},
        },
        { signal: ctrl.signal },
      ),
    ).rejects.toMatchObject({ payload: { code: 'CANCELLED' } });
    expect(okExecutor.ledger.getTimeline()).toHaveLength(0);
  });

  it('ingests CSV buffers via FileSourceConnector into immutable DatasetVersion & bridges cleanly', async () => {
    const csv = 'Invoice ID,Amount,Approved\n00417,150.25,true\n00418,200.00,false\n';
    const bytes = encodeUtf8(csv);
    const idGen = createDeterministicIdGenerator();

    const registry = new OperationRegistry();
    registry.register({
      id: 'ingest.file',
      version: '1.0.0',
      category: 'ingest',
      title: 'Import file',
      description: 'Reads CSV/TSV/XLSX into a root DatasetVersion',
      configSchema: z.any(),
      async execute(_inputs, config, ctx) {
        const version = await defaultFileSource.read(
          config as Parameters<typeof defaultFileSource.read>[0],
          ctx,
        );
        return {
          versions: { dataset: version },
          summary: `Imported ${version.origin.filename} (${version.rowCount} rows)`,
          stats: { rows: version.rowCount, columns: version.schema.length },
        };
      },
    });

    const executor = new CoreExecutor({ registry, idGen });
    const res = await executor.run({
      operationId: 'ingest.file',
      inputs: {},
      config: { filename: 'invoices.csv', bytes, importedVia: 'file-picker' },
    });

    const root = res.outputs.versions!['dataset']!;
    expect(root.rowCount).toBe(2);
    expect(root.getCell(root.schema[0]!.id, 0)).toBe('00417');

    const columnar = datasetVersionToColumnarDataset(root);
    const roundTripped = columnarDatasetToDatasetVersion({
      dataset: columnar,
      versionId: 'ver_roundtrip',
      label: root.label,
      parentIds: [root.id],
      lineage: { kind: 'identity', parentVersionId: root.id },
    });
    expect(roundTripped.getContentHash()).toBe(root.getContentHash());
  });
});
