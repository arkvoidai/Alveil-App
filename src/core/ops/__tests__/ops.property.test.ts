import Decimal from 'decimal.js';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildRootDatasetVersion,
  type DatasetVersion,
} from '../../model/DatasetVersion';
import { createDeterministicIdGenerator } from '../../model/id';
import type { CoreCell } from '../../model/types';
import { CoreExecutor } from '../../engine/Executor';
import { defaultRegistry } from '../../operations/registry';
import { estimateJoinOutcome } from '../combineJoinOp';
import {
  evaluateFormulaAst,
  ExpressionParseError,
  parseFormulaExpression,
} from '../expressionParser';
import { DEFAULT_KEY_NORMALISATION } from '../shared';

const TEST_ID_GEN = createDeterministicIdGenerator(1_740_000_000_000);

function colIdByName(ds: DatasetVersion, name: string): string {
  const found = ds.schema.find((c) => c.displayName === name || c.id === name);
  if (!found) {
    throw new Error(`Column "${name}" not found in "${ds.label}"`);
  }
  return found.id;
}

function makeDataset(
  label: string,
  columnDefs: Array<{ name: string; type?: 'string' | 'number' | 'currency' | 'date' | 'identifier' }>,
  rows: CoreCell[][],
): DatasetVersion {
  const columnData: Record<string, { raw: CoreCell[] }> = {};
  for (let c = 0; c < columnDefs.length; c += 1) {
    const colName = columnDefs[c]!.name;
    columnData[colName] = { raw: rows.map((r) => r[c] ?? null) };
  }
  return buildRootDatasetVersion({
    id: TEST_ID_GEN.next('ver'),
    label,
    origin: {
      filename: `${label}.csv`,
      sheetName: null,
      format: 'csv',
      headerRowIndex: 0,
      byteSize: rows.length * 32,
      importedVia: 'sample',
    },
    createdAt: TEST_ID_GEN.now(),
    columns: columnDefs.map((cd, pos) => ({
      id: cd.name,
      originalName: cd.name,
      displayName: cd.name,
      position: pos,
      inferredType: cd.type ?? 'string',
      confirmedType: null,
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    })),
    columnData,
    rowCount: rows.length,
  });
}

function createTestExecutor(): CoreExecutor {
  return new CoreExecutor({
    registry: defaultRegistry,
    idGen: createDeterministicIdGenerator(1_740_000_100_000),
  });
}

function normKey(v: CoreCell): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/\s+/g, ' ').toLowerCase();
  return s.length === 0 ? null : s;
}

describe('Batch 2 Operations: Property & Deterministic Guarantees', () => {
  it('combine.join matches brute-force relational oracle and exact estimateJoinOutcome across all join modes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'inner' | 'left' | 'right' | 'full'>('inner', 'left', 'right', 'full'),
        fc.array(
          fc.record({
            id: fc.constantFrom('k1', 'k2', 'k3', ' K1 ', '', null),
            valA: fc.integer({ min: -50, max: 50 }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        fc.array(
          fc.record({
            ref: fc.constantFrom('k1', 'k2', 'k4', 'K2 ', '', null),
            valB: fc.integer({ min: 100, max: 200 }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        async (joinType, leftRows, rightRows) => {
          const ex = createTestExecutor();
          const left = makeDataset(
            'left',
            [
              { name: 'id', type: 'identifier' },
              { name: 'valA', type: 'number' },
            ],
            leftRows.map((r) => [r.id, r.valA]),
          );
          const right = makeDataset(
            'right',
            [
              { name: 'ref', type: 'identifier' },
              { name: 'valB', type: 'number' },
            ],
            rightRows.map((r) => [r.ref, r.valB]),
          );
          ex.versions.put(left);
          ex.versions.put(right);

          const cfg = {
            joinType,
            keyPairs: [
              {
                leftColumnId: 'id',
                rightColumnId: 'ref',
                normalisation: DEFAULT_KEY_NORMALISATION,
              },
            ],
            duplicatePolicy: 'allow-cartesian' as const,
            explosionThresholdFactor: 100,
            confirmedExplosion: true,
            rightColumnPrefix: 'R_',
          };

          const est = estimateJoinOutcome({ left, right, cfg }).estimate;

          // Brute-force relational oracle
          let expectedCount = 0;
          const rightMatched = new Set<number>();
          for (let i = 0; i < leftRows.length; i += 1) {
            const lk = normKey(leftRows[i]!.id);
            let matchedThisLeft = false;
            if (lk !== null) {
              for (let j = 0; j < rightRows.length; j += 1) {
                const rk = normKey(rightRows[j]!.ref);
                if (rk !== null && lk === rk) {
                  expectedCount += 1;
                  matchedThisLeft = true;
                  rightMatched.add(j);
                }
              }
            }
            if (!matchedThisLeft && (joinType === 'left' || joinType === 'full')) {
              expectedCount += 1;
            }
          }
          if (joinType === 'right' || joinType === 'full') {
            for (let j = 0; j < rightRows.length; j += 1) {
              if (!rightMatched.has(j)) {
                expectedCount += 1;
              }
            }
          }

          expect(est.predictedOutputRows).toBe(expectedCount);

          const res = await ex.run({
            operationId: 'combine.join',
            inputs: { left: left.id, right: right.id },
            config: cfg,
          });
          const out = res.outputs.versions!.dataset!;
          expect(out.rowCount).toBe(expectedCount);
          expect(out.lineage.kind).toBe('reconciled');
        },
      ),
      { numRuns: 45 },
    );
  });

  it('combine.join blocks unconfirmed cartesian explosion and succeeds once confirmed', async () => {
    const ex = createTestExecutor();
    const left = makeDataset(
      'left_dup',
      [{ name: 'k' }, { name: 'a', type: 'number' }],
      Array.from({ length: 5 }, (_, i) => ['DUP', i]),
    );
    const right = makeDataset(
      'right_dup',
      [{ name: 'k' }, { name: 'b', type: 'number' }],
      Array.from({ length: 5 }, (_, i) => ['DUP', i * 10]),
    );
    ex.versions.put(left);
    ex.versions.put(right);

    await expect(
      ex.run({
        operationId: 'combine.join',
        inputs: { left: left.id, right: right.id },
        config: {
          joinType: 'inner',
          keyPairs: [{ leftColumnId: 'k', rightColumnId: 'k' }],
          explosionThresholdFactor: 3,
          confirmedExplosion: false,
        },
      }),
    ).rejects.toThrow(/Many-to-many duplicate keys expand/);

    const ok = await ex.run({
      operationId: 'combine.join',
      inputs: { left: left.id, right: right.id },
      config: {
        joinType: 'inner',
        keyPairs: [{ leftColumnId: 'k', rightColumnId: 'k' }],
        explosionThresholdFactor: 3,
        confirmedExplosion: true,
      },
    });
    expect(ok.outputs.versions!.dataset!.rowCount).toBe(25);
  });

  it('combine.append preserves row counts and handles union vs intersection columns', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.string(), fc.integer()), { minLength: 1, maxLength: 12 }),
        fc.array(fc.tuple(fc.string(), fc.integer()), { minLength: 1, maxLength: 12 }),
        fc.boolean(),
        async (rowsA, rowsB, createMissing) => {
          const ex = createTestExecutor();
          const a = makeDataset('jan', [{ name: 'Shared' }, { name: 'OnlyA' }], rowsA);
          const b = makeDataset('feb', [{ name: 'Shared' }, { name: 'OnlyB' }], rowsB);
          ex.versions.put(a);
          ex.versions.put(b);

          const res = await ex.run({
            operationId: 'combine.append',
            inputs: { primary: a.id, secondary: b.id },
            config: {
              createMissingColumns: createMissing,
              addSourceColumn: true,
              sourceColumnName: '_source',
            },
          });
          const out = res.outputs.versions!.dataset!;
          expect(out.rowCount).toBe(rowsA.length + rowsB.length);
          const names = out.schema.map((c) => c.displayName);
          expect(names).toContain('Shared');
          expect(names).toContain('_source');
          if (createMissing) {
            expect(names).toContain('OnlyA');
            expect(names).toContain('OnlyB');
          } else {
            expect(names).not.toContain('OnlyA');
            expect(names).not.toContain('OnlyB');
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it('combine.merge resolves conflicts cleanly using precedence and blank-filling', async () => {
    const ex = createTestExecutor();
    const left = makeDataset(
      'erp',
      [{ name: 'SKU' }, { name: 'Price', type: 'currency' }, { name: 'Category' }],
      [
        ['SKU-1', 100, null],
        ['SKU-2', 50, 'Hardware'],
      ],
    );
    const right = makeDataset(
      'sheet',
      [{ name: 'SKU' }, { name: 'Price', type: 'currency' }, { name: 'Category' }],
      [
        ['SKU-1', 120, 'Accessories'],
        ['SKU-3', 75, 'Software'],
      ],
    );
    ex.versions.put(left);
    ex.versions.put(right);

    const res = await ex.run({
      operationId: 'combine.merge',
      inputs: { left: left.id, right: right.id },
      config: {
        keyColumnsBySlot: { left: ['SKU'], right: ['SKU'] },
        sourceOrder: ['left', 'right'],
        treatBlankAsMissing: true,
        includeConflictCountColumn: true,
      },
    });
    const out = res.outputs.versions!.dataset!;
    expect(out.rowCount).toBe(3);
    // SKU-1 kept Price=100 from left, filled blank Category='Accessories' from right
    expect(out.getCell(colIdByName(out, 'Price'), 0)).toBe(100);
    expect(out.getCell(colIdByName(out, 'Category'), 0)).toBe('Accessories');
    expect(out.getCell(colIdByName(out, '_merge_conflicts'), 0)).toBe(1);
    const report = res.outputs.report as { conflictCount: number };
    expect(report.conflictCount).toBe(1);
  });

  it('transform.aggregate avoids IEEE-754 drift (0.1 + 0.2 === 0.3) and matches Decimal oracle', async () => {
    const ex = createTestExecutor();
    const floatingTrap = makeDataset(
      'pennies',
      [
        { name: 'Dept' },
        { name: 'Amount', type: 'currency' },
      ],
      [
        ['Eng', '0.1'],
        ['Eng', '0.2'],
        ['Sales', '$1,000.10'],
        ['Sales', '($0.05)'],
      ],
    );
    ex.versions.put(floatingTrap);

    const res = await ex.run({
      operationId: 'transform.aggregate',
      inputs: { dataset: floatingTrap.id },
      config: {
        groupByColumnIds: ['Dept'],
        aggregations: [
          { columnId: 'Amount', op: 'sum', outputName: 'Total' },
          { columnId: 'Amount', op: 'avg', outputName: 'Average' },
          { op: 'count', outputName: 'Rows' },
        ],
      },
    });
    const out = res.outputs.versions!.dataset!;
    expect(out.rowCount).toBe(2);
    expect(out.getCell(colIdByName(out, 'Total'), 0)).toBe(0.3);
    expect(out.getCell(colIdByName(out, 'Average'), 0)).toBe(0.15);
    expect(out.getCell(colIdByName(out, 'Total'), 1)).toBe(1000.05);

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: -10000, max: 10000 }).map((n) => (n / 100).toFixed(2)), {
          minLength: 1,
          maxLength: 30,
        }),
        async (centsStrings) => {
          const exInner = createTestExecutor();
          const ds = makeDataset(
            'rand',
            [{ name: 'G' }, { name: 'V', type: 'currency' }],
            centsStrings.map((s) => ['ALL', s]),
          );
          exInner.versions.put(ds);
          const outRes = await exInner.run({
            operationId: 'transform.aggregate',
            inputs: { dataset: ds.id },
            config: {
              groupByColumnIds: ['G'],
              aggregations: [{ columnId: 'V', op: 'sum', outputName: 'S' }],
            },
          });
          const expected = centsStrings
            .reduce((acc, s) => acc.plus(new Decimal(s)), new Decimal(0))
            .toNumber();
          const sumColId = colIdByName(outRes.outputs.versions!.dataset!, 'S');
          expect(Number(outRes.outputs.versions!.dataset!.getCell(sumColId, 0))).toBe(expected);
        },
      ),
      { numRuns: 25 },
    );
  });

  it('Pratt formula parser fuzz-handles arbitrary input cleanly without uncaught errors and evaluates accurately', async () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 160 }), (expr) => {
        try {
          const ast = parseFormulaExpression(expr);
          expect(ast).toBeDefined();
        } catch (err) {
          expect(err).toBeInstanceOf(ExpressionParseError);
          if (err instanceof ExpressionParseError) {
            expect(err.position).toBeGreaterThanOrEqual(0);
            expect(err.length).toBeGreaterThanOrEqual(1);
          }
        }
      }),
      { numRuns: 200 },
    );

    const ast = parseFormulaExpression(
      'IF([Paid] > 0, ROUND(([Total] - [Fee]) * 1.0, 2), COALESCE([Fallback], "UNPAID"))',
    );
    expect(
      evaluateFormulaAst(ast, (c) =>
        c === 'Paid' ? 1 : c === 'Total' ? '$10.30' : c === 'Fee' ? '0.10' : null,
      ),
    ).toBe(10.2);

    const ex = createTestExecutor();
    const ds = makeDataset(
      'calc',
      [
        { name: 'A', type: 'number' },
        { name: 'B', type: 'number' },
        { name: 'D1', type: 'date' },
        { name: 'D2', type: 'date' },
      ],
      [
        [10, 2, '2025-01-01', '2025-01-11'],
        [5, 0, '2025-02-01', '2025-02-04'],
      ],
    );
    ex.versions.put(ds);
    const res = await ex.run({
      operationId: 'transform.compute',
      inputs: { dataset: ds.id },
      config: {
        targetColumnName: 'Ratio',
        expression: '[A] / [B]',
      },
    });
    const out = res.outputs.versions!.dataset!;
    const ratioColId = colIdByName(out, 'Ratio');
    expect(out.getCell(ratioColId, 0)).toBe(5);
    expect(out.getCell(ratioColId, 1)).toBeNull();
    expect((res.outputs.report as { rowErrorCount: number }).rowErrorCount).toBe(1);
  });

  it('transform.filter, transform.sort, and transform.lookup respect nested rules, stability, and duplicate policies', async () => {
    const ex = createTestExecutor();
    const primary = makeDataset(
      'orders',
      [
        { name: 'OrderID' },
        { name: 'Region' },
        { name: 'Total', type: 'currency' },
      ],
      [
        ['O-2', 'West', 100],
        ['O-1', 'East', 250],
        ['O-3', 'East', 50],
        ['O-4', 'North', null],
      ],
    );
    const lookup = makeDataset(
      'rates',
      [
        { name: 'Code' },
        { name: 'Rate', type: 'number' },
      ],
      [
        ['O-1', 0.1],
        ['O-1', 0.2],
        ['O-2', 0.05],
      ],
    );
    ex.versions.put(primary);
    ex.versions.put(lookup);

    // Filter: Region == East AND Total >= 100 OR Region == West
    const filtered = await ex.run({
      operationId: 'transform.filter',
      inputs: { dataset: primary.id },
      config: {
        root: {
          kind: 'group',
          combinator: 'OR',
          children: [
            {
              kind: 'group',
              combinator: 'AND',
              children: [
                { kind: 'condition', columnId: 'Region', operator: 'equals', value: 'East' },
                { kind: 'condition', columnId: 'Total', operator: 'gte', value: '100' },
              ],
            },
            { kind: 'condition', columnId: 'Region', operator: 'equals', value: 'West' },
          ],
        },
      },
    });
    expect(filtered.outputs.versions!.dataset!.rowCount).toBe(2);

    // Sort numeric asc with nulls last
    const sorted = await ex.run({
      operationId: 'transform.sort',
      inputs: { dataset: primary.id },
      config: {
        keys: [{ columnId: 'Total', direction: 'asc', mode: 'numeric', nullsPosition: 'last' }],
      },
    });
    const sortedVer = sorted.outputs.versions!.dataset!;
    expect(sortedVer.getCell('OrderID', 0)).toBe('O-3');
    expect(sortedVer.getCell('OrderID', 3)).toBe('O-4');

    // Safe Lookup duplicate policy checks
    await expect(
      ex.run({
        operationId: 'transform.lookup',
        inputs: { primary: primary.id, lookup: lookup.id },
        config: {
          keyPairs: [{ primaryColumnId: 'OrderID', lookupColumnId: 'Code' }],
          returnColumnIds: ['Rate'],
          duplicatePolicy: 'error-on-duplicate',
        },
      }),
    ).rejects.toThrow(/Safe lookup detected duplicate key/);

    const keepFirst = await ex.run({
      operationId: 'transform.lookup',
      inputs: { primary: primary.id, lookup: lookup.id },
      config: {
        keyPairs: [{ primaryColumnId: 'OrderID', lookupColumnId: 'Code' }],
        returnColumnIds: ['Rate'],
        duplicatePolicy: 'keep-first-and-flag',
      },
    });
    const lkpOut = keepFirst.outputs.versions!.dataset!;
    const statusColId = colIdByName(lkpOut, '_lookup_status');
    expect(lkpOut.rowCount).toBe(4);
    expect(lkpOut.getCell(statusColId, 1)).toBe('DUPLICATE_MATCH');
    expect(lkpOut.getCell(statusColId, 0)).toBe('MATCHED');
    expect(lkpOut.getCell(statusColId, 2)).toBe('NOT_FOUND');
  });
});
