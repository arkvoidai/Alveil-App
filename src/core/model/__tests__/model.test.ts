import { describe, expect, it } from 'vitest';
import {
  buildColumnStore,
  COLUMN_CHUNK_SIZE,
  estimateColumnStoreBytes,
  getColumnStoreCell,
  getColumnStoreDisplayText,
  getColumnStoreFormula,
} from '../ColumnStore';
import {
  buildRootDatasetVersion,
  createDatasetVersion,
  InMemoryVersionStore,
} from '../DatasetVersion';
import {
  absDiffExact,
  parseExactDecimal,
  withinToleranceExact,
} from '../decimal';
import { sha256Bytes, sha256String } from '../hash';
import {
  createDeterministicIdGenerator,
  createUlidGenerator,
} from '../id';
import { createSingleParentMappedLineage } from '../Lineage';
import type { ColumnDef, CoreCell } from '../types';

describe('Core Data Model: ULID, SHA-256, Decimal, ColumnStore & Lineage', () => {
  it('generates monotonic ULIDs in strict lexicographical order', () => {
    let now = 1700000000000;
    const gen = createUlidGenerator({ clock: () => now });
    const ids: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      if (i % 40 === 0) {
        now += 1;
      }
      ids.push(gen.next('ver'));
    }
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
    expect(new Set(ids).size).toBe(120);
  });

  it('computes NIST-exact FIPS 180-4 SHA-256 digests without Web Crypto', () => {
    expect(sha256String('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256String('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Bytes(new Uint8Array([0x61, 0x62, 0x63]))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('avoids floating-point drift using exact decimal money arithmetic', () => {
    const parsedCurrency = parseExactDecimal('$1,234.50', { allowCurrency: true });
    expect(parsedCurrency.ok).toBe(true);
    if (parsedCurrency.ok) {
      expect(parsedCurrency.value.toString()).toBe('1234.5');
      expect(parsedCurrency.currency).toBe('$');
    }

    const parsedParens = parseExactDecimal('(0.10)');
    expect(parsedParens.ok).toBe(true);
    if (parsedParens.ok) {
      expect(parsedParens.value.toString()).toBe('-0.1');
    }

    const delta = absDiffExact('0.3', '0.1');
    expect(delta).toBe('0.2');
    expect(withinToleranceExact('100.00', '100.01', 'absolute', 0.01).matched).toBe(true);
    expect(withinToleranceExact('100.00', '100.02', 'absolute', 0.01).matched).toBe(false);
    expect(withinToleranceExact('1000', '1005', 'relative', 0.005).matched).toBe(true);
  });

  it('preserves multi-chunk ColumnStore values, displayText, formulas, and lineage traces', () => {
    const rowCount = COLUMN_CHUNK_SIZE + 25;
    const idRaw = Array.from({ length: rowCount }, (_, i) => `00${String(i).padStart(5, '0')}`);
    const amountRaw = Array.from({ length: rowCount }, (_, i) =>
      i % 7 === 0 ? null : Number((i * 1.25).toFixed(2)),
    );
    const okRaw = Array.from({ length: rowCount }, (_, i) => i % 2 === 0);
    const dispSidecar = Array.from({ length: rowCount }, (_, i) =>
      i === COLUMN_CHUNK_SIZE + 3 ? '$12,345.00' : undefined,
    );
    const formulaSidecar = Array.from({ length: rowCount }, (_, i) =>
      i === COLUMN_CHUNK_SIZE + 3 ? '=A65540*2' : undefined,
    );

    const cols: ColumnDef[] = [
      {
        id: 'c_id',
        originalName: 'Invoice ID',
        displayName: 'Invoice ID',
        position: 0,
        inferredType: 'identifier',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
      {
        id: 'c_amt',
        originalName: 'Amount',
        displayName: 'Amount',
        position: 1,
        inferredType: 'number',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
      {
        id: 'c_ok',
        originalName: 'Approved',
        displayName: 'Approved',
        position: 2,
        inferredType: 'boolean',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
    ];

    const root = buildRootDatasetVersion({
      id: 'ver_root',
      label: 'invoices.xlsx',
      origin: {
        filename: 'invoices.xlsx',
        sheetName: 'Sheet1',
        format: 'xlsx',
        headerRowIndex: 0,
        byteSize: 4096,
        importedVia: 'file-picker',
      },
      createdAt: 1700000000000,
      columns: cols,
      columnData: {
        c_id: { raw: idRaw },
        c_amt: {
          raw: amountRaw,
          displayText: dispSidecar,
          formula: formulaSidecar,
        },
        c_ok: { raw: okRaw },
      },
      rowCount,
    });

    expect(root.store.columns['c_amt']!.chunks[0]!.kind).toBe('float64');
    expect(root.store.columns['c_ok']!.chunks[0]!.kind).toBe('bool');
    expect(getColumnStoreCell(root.store, 'c_id', COLUMN_CHUNK_SIZE + 3)).toBe('0065539');
    expect(getColumnStoreCell(root.store, 'c_amt', 0)).toBeNull();
    expect(getColumnStoreDisplayText(root.store, 'c_amt', COLUMN_CHUNK_SIZE + 3)).toBe(
      '$12,345.00',
    );
    expect(getColumnStoreFormula(root.store, 'c_amt', COLUMN_CHUNK_SIZE + 3)).toBe(
      '=A65540*2',
    );

    const derivedStore = buildColumnStore(
      ['c_id', 'c_amt', 'c_ok'],
      {
        c_id: { raw: ['0065539'], inferredType: 'identifier' },
        c_amt: { raw: [amountRaw[COLUMN_CHUNK_SIZE + 3]!], inferredType: 'number' },
        c_ok: { raw: [okRaw[COLUMN_CHUNK_SIZE + 3]!], inferredType: 'boolean' },
      },
      1,
    );
    const child = createDatasetVersion({
      id: 'ver_child',
      parentIds: [root.id],
      rootVersionId: root.id,
      operationRunId: 'run_1',
      label: 'Filtered Invoices',
      origin: root.origin,
      createdAt: 1700000005000,
      schema: cols,
      store: derivedStore,
      lineage: createSingleParentMappedLineage(root.id, [COLUMN_CHUNK_SIZE + 3]),
    });

    const store = new InMemoryVersionStore();
    store.put(root);
    store.put(child);

    const trace = store.traceRow('ver_child', 0);
    expect(trace.sources).toHaveLength(1);
    expect(trace.sources[0]!.filename).toBe('invoices.xlsx');
    expect(trace.sources[0]!.sheetName).toBe('Sheet1');
    expect(trace.sources[0]!.sourceRowNumber).toBe(COLUMN_CHUNK_SIZE + 5);
    expect(trace.hops).toHaveLength(2);
    expect(root.getContentHash()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produces identical content hashes and deterministic IDs across repeated runs', () => {
    const idGenA = createDeterministicIdGenerator();
    const idGenB = createDeterministicIdGenerator();
    const cols: ColumnDef[] = [
      {
        id: 'c0',
        originalName: 'Key',
        displayName: 'Key',
        position: 0,
        inferredType: 'string',
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      },
    ];
    const verA = buildRootDatasetVersion({
      id: idGenA.next('ver'),
      label: 'a.csv',
      origin: {
        filename: 'a.csv',
        sheetName: null,
        format: 'csv',
        headerRowIndex: 0,
        byteSize: 10,
        importedVia: 'sample',
      },
      createdAt: idGenA.now(),
      columns: cols,
      columnData: { c0: { raw: ['A-1', 'A-2'] } },
      rowCount: 2,
    });
    const verB = buildRootDatasetVersion({
      id: idGenB.next('ver'),
      label: 'a.csv',
      origin: {
        filename: 'a.csv',
        sheetName: null,
        format: 'csv',
        headerRowIndex: 0,
        byteSize: 10,
        importedVia: 'sample',
      },
      createdAt: idGenB.now(),
      columns: cols,
      columnData: { c0: { raw: ['A-1', 'A-2'] } },
      rowCount: 2,
    });
    expect(verA.id).toBe(verB.id);
    expect(verA.getContentHash()).toBe(verB.getContentHash());
  });

  it('benchmarks 100,000 rows × 20 columns ColumnStore vs Record<string, unknown>[] footprint', () => {
    const rows = 100_000;
    const cols = 20;
    const columnOrder: string[] = [];
    const columnsInput: Record<
      string,
      { raw: CoreCell[]; inferredType: ColumnDef['inferredType'] }
    > = {};

    const statuses = ['Paid', 'Pending', 'Disputed', 'Settled'];
    const regions = ['NA', 'EMEA', 'APAC', 'LATAM'];

    for (let c = 0; c < cols; c += 1) {
      const colId = `col_${c}`;
      columnOrder.push(colId);
      const raw = new Array<CoreCell>(rows);
      if (c % 3 === 0) {
        for (let r = 0; r < rows; r += 1) raw[r] = Number((r * 1.37 + c).toFixed(2));
        columnsInput[colId] = { raw, inferredType: 'number' };
      } else if (c % 3 === 1) {
        for (let r = 0; r < rows; r += 1) raw[r] = statuses[(r + c) % statuses.length]!;
        columnsInput[colId] = { raw, inferredType: 'string' };
      } else if (c === 14) {
        for (let r = 0; r < rows; r += 1) raw[r] = r % 2 === 0;
        columnsInput[colId] = { raw, inferredType: 'boolean' };
      } else {
        for (let r = 0; r < rows; r += 1) raw[r] = regions[(r + c) % regions.length]!;
        columnsInput[colId] = { raw, inferredType: 'string' };
      }
    }

    const store = buildColumnStore(columnOrder, columnsInput, rows);
    const columnStoreBytes = estimateColumnStoreBytes(store);

    const naiveObjectOverheadBytes = rows * (64 + cols * 24);
    const columnStoreMb = (columnStoreBytes / (1024 * 1024)).toFixed(2);
    const naiveMb = (naiveObjectOverheadBytes / (1024 * 1024)).toFixed(2);

    console.info(
      `[BENCHMARK 100k x 20] ColumnStore=${columnStoreMb} MB vs NaiveRowObjects=${naiveMb} MB`,
    );

    expect(columnStoreBytes).toBeLessThan(naiveObjectOverheadBytes / 3);
    expect(columnStoreBytes).toBeLessThan(20 * 1024 * 1024);
  });
});
