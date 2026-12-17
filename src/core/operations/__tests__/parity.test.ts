import { describe, expect, it } from 'vitest';
import { runCleaningPipeline } from '../../../engine/cleaning/pipeline';
import type { CleaningTransformation } from '../../../engine/cleaning/types';
import { buildCleanedCsvBytes } from '../../../engine/export/pureExporters';
import {
  buildReconciliationXlsxBytes,
  defaultReconciliationReportOptions,
} from '../../../engine/export/pureReconciliationReport';
import { generateSampleDatasets } from '../../../engine/import/sampleData';
import { runDeterministicReconciliation } from '../../../engine/reconciliation/reconcile';
import {
  createDefaultKeyNormalisation,
  type ReconciliationConfig,
  type ReconciliationRun,
} from '../../../engine/reconciliation/types';
import { CoreExecutor } from '../../engine/Executor';
import { encodeUtf8, sha256Bytes } from '../../model/hash';
import { createDeterministicIdGenerator } from '../../model/id';
import { createDefaultRegistry } from '../registry';

describe('Stage 3 Parity: Registered Operations vs Legacy Engines & Multi-Hop Lineage', () => {
  it('matches legacy runCleaningPipeline identically across chained prepare.* operations', async () => {
    const idGen = createDeterministicIdGenerator();
    const executor = new CoreExecutor({
      registry: createDefaultRegistry(),
      idGen,
    });

    const csv = [
      'Invoice ID,Vendor,Amount',
      ' 00417 ,  Northwind Supply  ,"$1,250.00"',
      '00418,Alder Logistics,"2,100.50"',
      '00418,Alder Logistics,"2,100.50"',
      ',,',
      '00419,Harbor Freight,45.00',
    ].join('\n');

    const ingestRes = await executor.run({
      operationId: 'ingest.file',
      inputs: {},
      config: {
        filename: 'invoices.csv',
        bytes: encodeUtf8(csv),
        importedVia: 'file-picker',
      },
    });
    const root = ingestRes.outputs.versions!['dataset']!;
    const colId0 = root.schema[0]!.id;
    const colId1 = root.schema[1]!.id;
    const colId2 = root.schema[2]!.id;

    // Run 4 registered prepare.* ops sequentially through CoreExecutor
    const trimRes = await executor.run({
      operationId: 'prepare.trim',
      inputs: { dataset: root.id },
      config: { targetColumnIds: [colId0, colId1], mode: 'both' },
    });
    const v1 = trimRes.outputs.versions!['dataset']!;

    const numRes = await executor.run({
      operationId: 'prepare.standardize-number',
      inputs: { dataset: v1.id },
      config: {
        targetColumnIds: [colId2],
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: true,
        outputMode: 'number',
      },
    });
    const v2 = numRes.outputs.versions!['dataset']!;

    const blankRes = await executor.run({
      operationId: 'prepare.remove-blank-rows',
      inputs: { dataset: v2.id },
      config: { targetColumnIds: [] },
    });
    const v3 = blankRes.outputs.versions!['dataset']!;

    const dedupRes = await executor.run({
      operationId: 'prepare.deduplicate',
      inputs: { dataset: v3.id },
      config: {
        targetColumnIds: [colId0],
        scope: 'selected-columns',
        resolution: 'keep-first',
      },
    });
    const v4 = dedupRes.outputs.versions!['dataset']!;

    // Compare against legacy runCleaningPipeline directly from root
    const { datasetVersionToColumnarDataset } = await import('../../engine/VersionBridge');
    const legacyRoot = datasetVersionToColumnarDataset(root);
    const legacySteps: CleaningTransformation[] = [
      {
        id: 's1',
        operationType: 'trim',
        targetColumnIds: [colId0 as never, colId1 as never],
        config: { mode: 'both' },
        createdAt: 1,
        status: 'applied',
        stats: {
          affectedCount: 0,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: '',
      },
      {
        id: 's2',
        operationType: 'standardize-number',
        targetColumnIds: [colId2 as never],
        config: {
          thousandsSeparator: ',',
          decimalSeparator: '.',
          stripCurrency: true,
          outputMode: 'number',
        },
        createdAt: 2,
        status: 'applied',
        stats: {
          affectedCount: 0,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: '',
      },
      {
        id: 's3',
        operationType: 'remove-blank-rows',
        targetColumnIds: [],
        config: {},
        createdAt: 3,
        status: 'applied',
        stats: {
          affectedCount: 0,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: '',
      },
      {
        id: 's4',
        operationType: 'deduplicate',
        targetColumnIds: [colId0 as never],
        config: { scope: 'selected-columns', resolution: 'keep-first' },
        createdAt: 4,
        status: 'applied',
        stats: {
          affectedCount: 0,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: '',
      },
    ];
    const legacyOut = runCleaningPipeline(legacyRoot, legacySteps, 3);

    expect(v4.rowCount).toBe(legacyOut.dataset.rowCount);
    expect(v4.rowCount).toBe(3);
    for (let r = 0; r < v4.rowCount; r += 1) {
      for (const col of v4.schema) {
        expect(v4.getCell(col.id, r)).toBe(
          legacyOut.dataset.columnsById[col.id as never]!.raw[r],
        );
      }
    }

    // Verify traceRow from row 2 ('00419', which originally lived on data index 4 -> spreadsheet line 6)
    const trace = executor.versions.traceRow(v4.id, 2);
    expect(trace.sources).toHaveLength(1);
    expect(trace.sources[0]!.filename).toBe('invoices.csv');
    expect(trace.sources[0]!.originalRowIndex).toBe(4);
    expect(trace.sources[0]!.sourceRowNumber).toBe(6);
    expect(trace.hops.length).toBe(5); // v4 -> v3 -> v2 -> v1 -> root
  });

  it('executes reconcile.match + export ops through CoreExecutor with 1:1 legacy parity & full multi-parent lineage', async () => {
    const idGen = createDeterministicIdGenerator();
    const executor = new CoreExecutor({
      registry: createDefaultRegistry(),
      idGen,
    });

    const { invoices, bankExport } = generateSampleDatasets();
    const csvA = buildCleanedCsvBytes(invoices, {
      delimiter: ',',
      encoding: 'utf-8',
      includeUtf8Bom: false,
    });
    const csvB = buildCleanedCsvBytes(bankExport, {
      delimiter: ',',
      encoding: 'utf-8',
      includeUtf8Bom: false,
    });

    const ingA = await executor.run({
      operationId: 'ingest.file',
      inputs: {},
      config: { filename: 'invoices_sample.csv', bytes: csvA, importedVia: 'sample' },
    });
    const ingB = await executor.run({
      operationId: 'ingest.file',
      inputs: {},
      config: { filename: 'bank_export_sample.csv', bytes: csvB, importedVia: 'sample' },
    });

    const verA = ingA.outputs.versions!['dataset']!;
    const verB = ingB.outputs.versions!['dataset']!;

    // Clean verA first to test multi-hop reconciled lineage!
    const trimA = await executor.run({
      operationId: 'prepare.trim',
      inputs: { dataset: verA.id },
      config: { targetColumnIds: [verA.schema[0]!.id, verA.schema[1]!.id], mode: 'both' },
    });
    const cleanVerA = trimA.outputs.versions!['dataset']!;

    const cfg: ReconciliationConfig = {
      leftDataset: {
        datasetId: cleanVerA.id as never,
        filename: cleanVerA.origin.filename,
        sheetName: cleanVerA.origin.sheetName,
        rowCount: cleanVerA.rowCount,
        usedCleanedDataset: true,
        cleaningStepSummaries: ['Trim spaces'],
      },
      rightDataset: {
        datasetId: verB.id as never,
        filename: verB.origin.filename,
        sheetName: verB.origin.sheetName,
        rowCount: verB.rowCount,
        usedCleanedDataset: false,
        cleaningStepSummaries: [],
      },
      mappings: [],
      keyParts: [
        {
          id: 'kp1',
          mappingId: 'm1',
          leftColumnId: cleanVerA.schema[0]!.id as never,
          rightColumnId: verB.schema[0]!.id as never,
          leftColumnName: cleanVerA.schema[0]!.displayName,
          rightColumnName: verB.schema[0]!.displayName,
          normalisation: createDefaultKeyNormalisation(),
        },
      ],
      comparisons: [
        {
          id: 'c1',
          mappingId: 'm2',
          leftColumnId: cleanVerA.schema[2]!.id as never,
          rightColumnId: verB.schema[2]!.id as never,
          leftColumnName: cleanVerA.schema[2]!.displayName,
          rightColumnName: verB.schema[2]!.displayName,
          leftType: 'number',
          rightType: 'number',
          looksLikeMoney: true,
          rule: 'number-tolerance',
          toleranceKind: 'absolute',
          toleranceValue: 0,
          thousandsSeparator: ',',
          decimalSeparator: '.',
          stripCurrency: true,
          dateSourceFormat: 'auto-strict',
        },
      ],
    };

    const recRes = await executor.run({
      operationId: 'reconcile.match',
      inputs: { left: cleanVerA.id, right: verB.id },
      config: { config: cfg },
    });

    const run = recRes.outputs.report as ReconciliationRun;
    const { datasetVersionToColumnarDataset } = await import('../../engine/VersionBridge');
    const directRun = runDeterministicReconciliation({
      leftDataset: datasetVersionToColumnarDataset(cleanVerA),
      rightDataset: datasetVersionToColumnarDataset(verB),
      config: cfg,
      runId: run.id,
    });

    expect(run.summary.exactMatchCount).toBe(directRun.summary.exactMatchCount);
    expect(run.summary.differencePairCount).toBe(directRun.summary.differencePairCount);
    expect(run.summary.onlyInACount).toBe(directRun.summary.onlyInACount);
    expect(run.summary.onlyInBCount).toBe(directRun.summary.onlyInBCount);

    // Every matched row traces back cleanly to BOTH source CSV files!
    const matchedVer = recRes.outputs.versions!['matched']!;
    if (matchedVer.rowCount > 0) {
      const trace = executor.versions.traceRow(matchedVer.id, 0);
      expect(trace.sources).toHaveLength(2);
      const sourceFiles = trace.sources.map((s) => s.filename).sort();
      expect(sourceFiles).toEqual(['bank_export_sample.csv', 'invoices_sample.csv']);
    }

    // Export Excel workbook via CoreExecutor & verify Artifact SHA-256
    const opts = defaultReconciliationReportOptions(run);
    const expRes = await executor.run({
      operationId: 'export.xlsx',
      inputs: {},
      config: { kind: 'reconciliation-report', run, annotations: {}, options: opts },
    });
    const artifact = expRes.outputs.artifacts![0]!;
    const expectedBytes = buildReconciliationXlsxBytes(run, {}, opts);
    expect(artifact.byteSize).toBe(expectedBytes.byteLength);
    expect(artifact.sha256).toBe(sha256Bytes(expectedBytes));
    expect(executor.ledger.verifyChain().valid).toBe(true);
  });
});
