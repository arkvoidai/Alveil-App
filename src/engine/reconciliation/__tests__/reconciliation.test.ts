import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type {
  Cell,
  Column,
  ColumnId,
  ColumnType,
  Dataset,
  DatasetId,
} from '../../types';
import {
  createColumnarDataset,
  type ColumnarDataset,
  type ColumnStorage,
} from '../../import/types';
import { generateSampleDatasets } from '../../import/sampleData';
import { serializeCompositeKey } from '../normalize';
import { suggestColumnMappings } from '../suggestions';
import {
  assertAccountingInvariant,
  runDeterministicReconciliation,
} from '../reconcile';
import {
  createDefaultKeyNormalisation,
  type ComparisonColumnRule,
  type KeyPartConfig,
  type KeyPartNormalisation,
  type ReconciliationConfig,
} from '../types';

function makeDataset(
  id: string,
  filename: string,
  columnsSpec: Array<{ name: string; type?: ColumnType }>,
  rows: Cell[][],
): ColumnarDataset {
  const dsId = id as DatasetId;
  const columns: Column[] = [];
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<ColumnId, ColumnStorage>;

  for (let c = 0; c < columnsSpec.length; c += 1) {
    const colId = `${id}-col-${c}` as ColumnId;
    const raw = rows.map((r) => r[c] ?? null);
    storage[colId] = { columnId: colId, raw };
    columns.push({
      id: colId,
      originalName: columnsSpec[c]!.name,
      displayName: columnsSpec[c]!.name,
      position: c,
      inferredType: columnsSpec[c]!.type ?? 'string',
      confirmedType: null,
      nullCount: raw.filter((v) => v === null || v === '').length,
      sampleValues: raw
        .filter((v) => v !== null)
        .slice(0, 5)
        .map((v) => ({ raw: v })),
    });
  }

  const meta: Dataset = {
    id: dsId,
    sourceFilename: filename,
    format: 'csv',
    sheetName: null,
    columns,
    rowCount: rows.length,
    createdAt: 1700000000000,
    warnings: [],
    provenance: {
      byteSize: rows.length * 32,
      importedVia: 'sample',
    },
  };

  return createColumnarDataset(meta, columns, storage);
}

function buildConfig(params: {
  left: ColumnarDataset;
  right: ColumnarDataset;
  keyCols?: Array<[number, number, Partial<KeyPartNormalisation>]>;
  compareCols?: Array<[number, number, Partial<ComparisonColumnRule>]>;
}): ReconciliationConfig {
  const keyCols = params.keyCols ?? [[0, 0, {}]];
  const keyParts: KeyPartConfig[] = keyCols.map(([lIdx, rIdx, normPatch], i) => {
    const lCol = params.left.meta.columns[lIdx]!;
    const rCol = params.right.meta.columns[rIdx]!;
    return {
      id: `kp-${i}`,
      mappingId: `map-${i}`,
      leftColumnId: lCol.id,
      rightColumnId: rCol.id,
      leftColumnName: lCol.displayName,
      rightColumnName: rCol.displayName,
      normalisation: {
        ...createDefaultKeyNormalisation(),
        ...normPatch,
      },
    };
  });

  const comparisons: ComparisonColumnRule[] = (params.compareCols ?? []).map(
    ([lIdx, rIdx, rulePatch], i) => {
      const lCol = params.left.meta.columns[lIdx]!;
      const rCol = params.right.meta.columns[rIdx]!;
      return {
        id: `cmp-${i}`,
        mappingId: `cmp-map-${i}`,
        leftColumnId: lCol.id,
        rightColumnId: rCol.id,
        leftColumnName: lCol.displayName,
        rightColumnName: rCol.displayName,
        leftType: lCol.inferredType,
        rightType: rCol.inferredType,
        looksLikeMoney: lCol.inferredType === 'currency',
        rule: 'exact',
        toleranceKind: 'absolute',
        toleranceValue: 0,
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: false,
        dateSourceFormat: 'auto-strict',
        ...rulePatch,
      };
    },
  );

  return {
    leftDataset: {
      datasetId: params.left.meta.id,
      filename: params.left.meta.sourceFilename,
      sheetName: params.left.meta.sheetName,
      rowCount: params.left.rowCount,
      usedCleanedDataset: false,
      cleaningStepSummaries: [],
    },
    rightDataset: {
      datasetId: params.right.meta.id,
      filename: params.right.meta.sourceFilename,
      sheetName: params.right.meta.sheetName,
      rowCount: params.right.rowCount,
      usedCleanedDataset: false,
      cleaningStepSummaries: [],
    },
    mappings: [],
    keyParts,
    comparisons,
  };
}

describe('Deterministic reconciliation engine', () => {
  it('matches reordered rows with different column names and respects cleaned origin row indices', () => {
    const left = makeDataset(
      'a',
      'invoices.csv',
      [
        { name: 'Invoice No', type: 'identifier' },
        { name: 'Client', type: 'string' },
        { name: 'Total', type: 'currency' },
      ],
      [
        ['INV-1', 'Northwind', 100.0],
        ['INV-2', 'Alder', 250.5],
        ['INV-3', 'Meridian', 300.0],
      ],
    );
    const right = makeDataset(
      'b',
      'bank.csv',
      [
        { name: 'Bill Reference', type: 'identifier' },
        { name: 'Vendor', type: 'string' },
        { name: 'Settled Amount', type: 'currency' },
      ],
      [
        ['INV-3', 'Meridian', 300.0],
        ['INV-1', 'Northwind', 100.0],
        ['INV-4', 'Solstice', 90.0],
      ],
    );

    const config = buildConfig({
      left,
      right,
      keyCols: [[0, 0, {}]],
      compareCols: [
        [1, 1, { rule: 'exact' }],
        [2, 2, { rule: 'number-tolerance', toleranceKind: 'absolute', toleranceValue: 0 }],
      ],
    });

    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      leftRowOriginIndices: [4, 7, 11],
      rightRowOriginIndices: [2, 8, 15],
      config,
    });

    expect(run.summary.exactMatchCount).toBe(2);
    expect(run.summary.onlyInACount).toBe(1);
    expect(run.summary.onlyInBCount).toBe(1);

    const inv1 = run.results.find((r) => r.displayKey === 'INV-1');
    expect(inv1?.leftRowNumbers).toEqual([5]); // origin index 4 -> 1-based row 5
    expect(inv1?.rightRowNumbers).toEqual([9]); // origin index 8 -> 1-based row 9
  });

  it('classifies duplicates on one side, ambiguous multi-hit groups across both sides, and missing/invalid keys', () => {
    const left = makeDataset(
      'a',
      'a.csv',
      [
        { name: 'ID', type: 'identifier' },
        { name: 'Amount', type: 'number' },
      ],
      [
        ['DUP-A', 10],
        ['DUP-A', 10],
        ['AMB-1', 50],
        ['AMB-1', 60],
        [null, 70],
        ['   ', 80],
        ['UNIQ-A', 90],
      ],
    );
    const right = makeDataset(
      'b',
      'b.csv',
      [
        { name: 'ID', type: 'identifier' },
        { name: 'Amount', type: 'number' },
      ],
      [
        ['DUP-B', 20],
        ['DUP-B', 20],
        ['AMB-1', 50],
        ['AMB-1', 60],
        ['', 99],
      ],
    );

    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({ left, right, keyCols: [[0, 0, {}]] }),
    });

    expect(run.summary.left.duplicates).toBe(2);
    expect(run.summary.left.ambiguous).toBe(2);
    expect(run.summary.left.missingKey).toBe(2);
    expect(run.summary.left.onlyInSide).toBe(1);

    expect(run.summary.right.duplicates).toBe(2);
    expect(run.summary.right.ambiguous).toBe(2);
    expect(run.summary.right.missingKey).toBe(1);

    // Must record intra-file duplicate groups for AMB-1 too without dropping or cartesian-joining
    expect(run.ambiguousGroups).toHaveLength(1);
    expect(run.ambiguousGroups[0]?.leftCount).toBe(2);
    expect(run.ambiguousGroups[0]?.rightCount).toBe(2);
    expect(run.duplicateGroups.length).toBeGreaterThanOrEqual(4);
  });

  it('normalisation toggles are OFF by default and only apply when explicitly enabled', () => {
    const left = makeDataset(
      'a',
      'a.csv',
      [{ name: 'Code' }],
      [['00417'], [' inv-10 ']],
    );
    const right = makeDataset(
      'b',
      'b.csv',
      [{ name: 'Code' }],
      [['417'], ['INV-10']],
    );

    const offRun = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({ left, right, keyCols: [[0, 0, {}]] }),
    });
    expect(offRun.summary.exactMatchCount).toBe(0);
    expect(offRun.summary.onlyInACount).toBe(2);
    expect(offRun.summary.onlyInBCount).toBe(2);

    const onRun = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({
        left,
        right,
        keyCols: [
          [
            0,
            0,
            {
              trimSpaces: true,
              ignoreCapitals: true,
              removeLeadingZeros: true,
            },
          ],
        ],
      }),
    });
    expect(onRun.summary.exactMatchCount).toBe(2);
    expect(onRun.summary.onlyInACount).toBe(0);
  });

  it('evaluates absolute and relative numeric tolerances and explicit date parsing', () => {
    const left = makeDataset(
      'a',
      'a.csv',
      [
        { name: 'ID' },
        { name: 'Total', type: 'number' },
        { name: 'Rel', type: 'number' },
        { name: 'Date', type: 'date' },
      ],
      [
        ['1', '100.00', '1000', '2025-03-14'],
        ['2', '100.05', '1050', '03/14/2025'],
      ],
    );
    const right = makeDataset(
      'b',
      'b.csv',
      [
        { name: 'ID' },
        { name: 'Total', type: 'number' },
        { name: 'Rel', type: 'number' },
        { name: 'Date', type: 'date' },
      ],
      [
        ['1', '100.01', '1009', '03/14/2025'], // within ±0.01 and within 1%
        ['2', '100.00', '1000', '2025-03-14'], // 0.05 > 0.01 and ~4.76% > 1%
      ],
    );

    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({
        left,
        right,
        keyCols: [[0, 0, {}]],
        compareCols: [
          [1, 1, { rule: 'number-tolerance', toleranceKind: 'absolute', toleranceValue: 0.01 }],
          [2, 2, { rule: 'number-tolerance', toleranceKind: 'relative', toleranceValue: 0.01 }],
          [3, 3, { rule: 'date-format', dateSourceFormat: 'auto-strict' }],
        ],
      }),
    });

    expect(run.summary.exactMatchCount).toBe(1);
    expect(run.summary.differencePairCount).toBe(1);
    const row2 = run.results.find((r) => r.displayKey === '2');
    expect(row2?.discrepancies).toHaveLength(2);
  });

  it('rejects ambiguous slash dates in strict date key mode as INVALID_KEY', () => {
    const left = makeDataset('a', 'a.csv', [{ name: 'DateKey' }], [['05/06/2025'], ['2025-07-08']]);
    const right = makeDataset('b', 'b.csv', [{ name: 'DateKey' }], [['2025-07-08']]);

    const norm = createDefaultKeyNormalisation();
    norm.standardizeDates = { enabled: true, sourceFormat: 'auto-strict' };

    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({
        left,
        right,
        keyCols: [[0, 0, norm]],
      }),
    });

    expect(run.summary.left.invalidKey).toBe(1);
    expect(run.summary.exactMatchCount).toBe(1);
  });

  it('handles empty datasets gracefully without crashing', () => {
    const emptyA = makeDataset('a', 'emptyA.csv', [{ name: 'ID' }], []);
    const emptyB = makeDataset('b', 'emptyB.csv', [{ name: 'ID' }], []);

    const runBothEmpty = runDeterministicReconciliation({
      leftDataset: emptyA,
      rightDataset: emptyB,
      config: buildConfig({ left: emptyA, right: emptyB }),
    });
    expect(runBothEmpty.summary.left.totalInputRows).toBe(0);
    expect(runBothEmpty.summary.right.totalInputRows).toBe(0);
    expect(runBothEmpty.warnings.length).toBeGreaterThan(0);

    const nonEmptyB = makeDataset('b2', 'b2.csv', [{ name: 'ID' }], [['A-1'], ['A-2']]);
    const runOneEmpty = runDeterministicReconciliation({
      leftDataset: emptyA,
      rightDataset: nonEmptyB,
      config: buildConfig({ left: emptyA, right: nonEmptyB }),
    });
    expect(runOneEmpty.summary.onlyInBCount).toBe(2);
  });

  it('uses collision-safe length-prefixed composite keys against separator attacks', () => {
    expect(serializeCompositeKey(['a|b', 'c'])).not.toBe(
      serializeCompositeKey(['a', 'b|c']),
    );
    expect(serializeCompositeKey(['1:x', 'y'])).not.toBe(
      serializeCompositeKey(['1', 'x:y']),
    );

    const left = makeDataset(
      'a',
      'a.csv',
      [{ name: 'Part1' }, { name: 'Part2' }],
      [['a|b', 'c']],
    );
    const right = makeDataset(
      'b',
      'b.csv',
      [{ name: 'Part1' }, { name: 'Part2' }],
      [['a', 'b|c']],
    );

    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: buildConfig({
        left,
        right,
        keyCols: [
          [0, 0, {}],
          [1, 1, {}],
        ],
      }),
    });

    expect(run.summary.exactMatchCount).toBe(0);
    expect(run.summary.onlyInACount).toBe(1);
    expect(run.summary.onlyInBCount).toBe(1);
  });

  it('suggests column mappings cleanly on sample datasets and never auto-accepts Low confidence', () => {
    const { invoices, bankExport } = generateSampleDatasets();
    const { suggestions, initialPairs } = suggestColumnMappings(
      invoices,
      bankExport,
    );

    expect(suggestions.length).toBeGreaterThan(0);
    expect(initialPairs.every((p) => p.confidence !== 'Low')).toBe(true);

    const invPair = initialPairs.find((p) => p.leftColumnName === 'Invoice ID');
    expect(invPair?.rightColumnName).toBe('Reference Number');
  });

  it('property-based invariant: every input row on A and B is accounted for and permutation-invariant', () => {
    const cellArb = fc.oneof(
      fc.constant(null),
      fc.constant(''),
      fc.constantFrom('K-1', 'K-2', 'K-3', 'K-4', '0010', '10', ' K-1 '),
    );
    const rowArb = fc.tuple(
      cellArb,
      fc.oneof(fc.integer({ min: 0, max: 200 }), fc.constant('Alpha')),
    );

    fc.assert(
      fc.property(
        fc.array(rowArb, { maxLength: 35 }),
        fc.array(rowArb, { maxLength: 35 }),
        (rowsA, rowsB) => {
          const dsA = makeDataset(
            'pa',
            'pa.csv',
            [{ name: 'Key' }, { name: 'Val', type: 'number' }],
            rowsA,
          );
          const dsB = makeDataset(
            'pb',
            'pb.csv',
            [{ name: 'Key' }, { name: 'Val', type: 'number' }],
            rowsB,
          );
          const cfg = buildConfig({
            left: dsA,
            right: dsB,
            keyCols: [[0, 0, { trimSpaces: true }]],
            compareCols: [[1, 1, { rule: 'exact' }]],
          });

          const run1 = runDeterministicReconciliation({
            leftDataset: dsA,
            rightDataset: dsB,
            config: cfg,
          });

          assertAccountingInvariant(
            run1.dispositionsA,
            rowsA.length,
            run1.dispositionsB,
            rowsB.length,
            run1.summary.left,
            run1.summary.right,
          );

          // Reverse input row order -> summary counts must be identical
          const dsARev = makeDataset(
            'pa-rev',
            'pa.csv',
            [{ name: 'Key' }, { name: 'Val', type: 'number' }],
            [...rowsA].reverse(),
          );
          const dsBRev = makeDataset(
            'pb-rev',
            'pb.csv',
            [{ name: 'Key' }, { name: 'Val', type: 'number' }],
            [...rowsB].reverse(),
          );

          const run2 = runDeterministicReconciliation({
            leftDataset: dsARev,
            rightDataset: dsBRev,
            config: buildConfig({
              left: dsARev,
              right: dsBRev,
              keyCols: [[0, 0, { trimSpaces: true }]],
              compareCols: [[1, 1, { rule: 'exact' }]],
            }),
          });

          expect(run2.summary.exactMatchCount).toBe(run1.summary.exactMatchCount);
          expect(run2.summary.differencePairCount).toBe(run1.summary.differencePairCount);
          expect(run2.summary.onlyInACount).toBe(run1.summary.onlyInACount);
          expect(run2.summary.onlyInBCount).toBe(run1.summary.onlyInBCount);
          expect(run2.summary.duplicateGroupCount).toBe(run1.summary.duplicateGroupCount);
          expect(run2.summary.ambiguousGroupCount).toBe(run1.summary.ambiguousGroupCount);
          expect(run2.summary.missingOrInvalidCount).toBe(run1.summary.missingOrInvalidCount);
        },
      ),
      { numRuns: 60 },
    );
  });
});
