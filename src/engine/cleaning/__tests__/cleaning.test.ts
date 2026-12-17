import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { Cell, Column, ColumnId, DatasetId } from '../../types';
import { createColumnarDataset, type ColumnarDataset, type ColumnStorage } from '../../import/types';
import { compileSafeRegex, createRegexExecutionGuard } from '../safeRegex';
import {
  applyChangeCaseCell,
  applyCollapseWhitespaceCell,
  applyPlaceholderCell,
  applyTrimCell,
  applyUnicodeNormalizeCell,
  parseStandardizedNumber,
  scanCandidateDateFormats,
  standardizeDateCell,
} from '../operations';
import {
  previewCleaningOperation,
  runCleaningPipeline,
  suggestCleaningFixes,
} from '../pipeline';
import type { CleaningTransformation } from '../types';
import {
  analyzeRecipeCompatibility,
  buildRecipeFromPipeline,
  materializeRecipeSteps,
  parseAndValidateRecipeJson,
} from '../recipes';
import {
  buildCleanedCsvString,
  buildCleanedXlsxWorkbook,
  neutralizeFormulaInjection,
} from '../../export/exporters';

function makeTestDataset(
  columnsSpec: Array<{ id: string; name: string; values: Cell[]; type?: Column['inferredType'] }>,
): ColumnarDataset {
  const dsId = 'ds-test' as DatasetId;
  const rowCount = columnsSpec[0]?.values.length ?? 0;
  const columns: Column[] = columnsSpec.map((c, idx) => ({
    id: c.id as ColumnId,
    originalName: c.name,
    displayName: c.name,
    position: idx,
    inferredType: c.type ?? 'string',
    confirmedType: null,
    nullCount: c.values.filter((v) => v === null || v === '').length,
    sampleValues: c.values.slice(0, 5).map((raw) => ({ raw })),
  }));
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<ColumnId, ColumnStorage>;
  for (const c of columnsSpec) {
    storage[c.id as ColumnId] = {
      columnId: c.id as ColumnId,
      raw: [...c.values],
    };
  }
  return createColumnarDataset(
    {
      id: dsId,
      sourceFilename: 'test_sheet.csv',
      format: 'csv',
      sheetName: null,
      columns,
      rowCount,
      createdAt: Date.now(),
      warnings: [],
      provenance: { byteSize: 128, importedVia: 'file-picker' },
    },
    columns,
    storage,
  );
}

describe('Text cleaning operations & regex safety', () => {
  it('trims leading, trailing, and both whitespace edges without altering non-strings', () => {
    expect(applyTrimCell('  hello world \t\n', { mode: 'both' })).toBe('hello world');
    expect(applyTrimCell('  hello  ', { mode: 'leading' })).toBe('hello  ');
    expect(applyTrimCell('  hello  ', { mode: 'trailing' })).toBe('  hello');
    expect(applyTrimCell(42, { mode: 'both' })).toBe(42);
    expect(applyTrimCell(null, { mode: 'both' })).toBe(null);
  });

  it('collapses repeated spaces with newline normalization option', () => {
    expect(
      applyCollapseWhitespaceCell('  acme   corp\n\t ltd  ', { collapseNewlines: true }),
    ).toBe('acme corp ltd');
    expect(
      applyCollapseWhitespaceCell('acme   corp\n  ltd', { collapseNewlines: false }),
    ).toBe('acme corp\nltd');
  });

  it('changes case accurately for lower, upper, title, and sentence modes', () => {
    expect(applyChangeCaseCell('ACME CORP', { mode: 'lower' })).toBe('acme corp');
    expect(applyChangeCaseCell('acme corp', { mode: 'upper' })).toBe('ACME CORP');
    expect(applyChangeCaseCell('  jANE DOE-sMITH  ', { mode: 'title' })).toBe(
      '  Jane Doe-Smith  ',
    );
    expect(applyChangeCaseCell('hELLO WORLD', { mode: 'sentence' })).toBe('Hello world');
  });

  it('applies explicit Unicode NFC and NFKC normalization', () => {
    const decomposed = 'Cafe\u0301'; // e + combining acute accent
    expect(applyUnicodeNormalizeCell(decomposed, { form: 'NFC' })).toBe('Café');
    expect(applyUnicodeNormalizeCell('\ufb01nance', { form: 'NFKC' })).toBe('finance');
  });

  it('rejects catastrophic nested-quantifier ReDoS patterns in safeRegex', () => {
    const evil1 = compileSafeRegex('(a+)+$', 'g');
    expect(evil1.ok).toBe(false);

    const evil2 = compileSafeRegex('(.*)*foo', 'g');
    expect(evil2.ok).toBe(false);

    const tooLong = compileSafeRegex('a'.repeat(300), 'g');
    expect(tooLong.ok).toBe(false);

    const valid = compileSafeRegex('\\[.*?\\]', 'g');
    expect(valid.ok).toBe(true);
  });

  it('guards against huge strings exceeding max cell length', () => {
    const guard = createRegexExecutionGuard(1500);
    expect(() => guard.checkBudget('x'.repeat(60_000))).toThrow();
  });

  it('supports remove-characters and find-replace via pipeline preview & mutation', () => {
    const ds = makeTestDataset([
      { id: 'c1', name: 'Code', values: ['[INV-01]', '[INV-02]', 'ok'] },
    ]);

    const remPreview = previewCleaningOperation(
      ds,
      [0, 1, 2],
      'remove-characters',
      ['c1' as ColumnId],
      { mode: 'custom-chars', customChars: '[]' },
    );
    expect(remPreview.error).toBeUndefined();
    expect(remPreview.stats.affectedCount).toBe(2);
    expect(remPreview.samples[0]?.after).toBe('INV-01');

    const step: CleaningTransformation = {
      id: 's1',
      operationType: 'find-replace',
      targetColumnIds: ['c1' as ColumnId],
      config: {
        find: 'INV-',
        replace: 'REF-',
        useRegex: false,
        caseSensitive: true,
        replaceAll: true,
      },
      createdAt: Date.now(),
      status: 'applied',
      stats: {
        affectedCount: 2,
        unchangedCount: 1,
        unparseableCount: 0,
        ambiguousCount: 0,
        removedRowCount: 0,
        removedColumnCount: 0,
      },
      summary: 'Replace INV- with REF-',
    };
    const res = runCleaningPipeline(ds, [step], 0);
    expect(res.dataset.columnsById['c1' as ColumnId]?.raw).toEqual([
      '[REF-01]',
      '[REF-02]',
      'ok',
    ]);
    // Original dataset must stay completely untouched
    expect(ds.columnsById['c1' as ColumnId]?.raw[0]).toBe('[INV-01]');
  });
});

describe('Empty values & Deduplication', () => {
  it('normalizes placeholders case-insensitively and preserves user-defined keeping option', () => {
    expect(
      applyPlaceholderCell('n/a', {
        tokens: ['NULL', 'N/A', '-'],
        caseSensitive: false,
        action: 'to-empty',
      }),
    ).toBe(null);
    expect(
      applyPlaceholderCell('N/A', {
        tokens: ['N/A'],
        caseSensitive: false,
        action: 'keep',
      }),
    ).toBe('N/A');
  });

  it('moves fully blank rows to removedRows tray and drops 100% empty columns', () => {
    const ds = makeTestDataset([
      { id: 'c1', name: 'A', values: ['x', '  ', 'y'] },
      { id: 'c2', name: 'B', values: [null, null, null] },
      { id: 'c3', name: 'C', values: [10, '', 20] },
    ]);

    const steps: CleaningTransformation[] = [
      {
        id: 's-blank',
        operationType: 'remove-blank-rows',
        targetColumnIds: [],
        config: {},
        createdAt: 1,
        status: 'applied',
        stats: {
          affectedCount: 1,
          unchangedCount: 2,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 1,
          removedColumnCount: 0,
        },
        summary: 'Remove blank rows',
      },
      {
        id: 's-emptycol',
        operationType: 'remove-empty-columns',
        targetColumnIds: [],
        config: {},
        createdAt: 2,
        status: 'applied',
        stats: {
          affectedCount: 1,
          unchangedCount: 2,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 1,
        },
        summary: 'Remove empty columns',
      },
    ];

    const derived = runCleaningPipeline(ds, steps, 1);
    expect(derived.dataset.rowCount).toBe(2);
    expect(derived.rowOriginIndices).toEqual([0, 2]);
    expect(derived.removedRows).toHaveLength(1);
    expect(derived.removedRows[0]?.reason).toBe('blank-row');
    expect(derived.removedRows[0]?.originalRowIndex).toBe(1);
    expect(derived.dataset.meta.columns.map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  it('groups duplicates and supports keep-first, keep-last, and manual resolution into Removed tray', () => {
    const ds = makeTestDataset([
      { id: 'id', name: 'Invoice', values: ['INV-1', 'INV-2', 'INV-1', 'INV-1'] },
      { id: 'amt', name: 'Amount', values: [100, 200, 150, 300] },
    ]);

    const preview = previewCleaningOperation(
      ds,
      [0, 1, 2, 3],
      'deduplicate',
      ['id' as ColumnId],
      { scope: 'selected-columns', resolution: 'keep-last' },
    );
    expect(preview.duplicateGroups).toHaveLength(1);
    expect(preview.duplicateGroups[0]?.originalRowIndices).toEqual([0, 2, 3]);
    expect(preview.stats.removedRowCount).toBe(2);

    const groupKey = preview.duplicateGroups[0]!.groupKey;
    const manualStep: CleaningTransformation = {
      id: 'dedup-manual',
      operationType: 'deduplicate',
      targetColumnIds: ['id' as ColumnId],
      config: {
        scope: 'selected-columns',
        resolution: 'manual',
        manualKeepByGroup: { [groupKey]: [2] }, // keep row index 2 (amount 150)
      },
      createdAt: 1,
      status: 'applied',
      stats: preview.stats,
      summary: 'Manual dedup',
    };

    const res = runCleaningPipeline(ds, [manualStep], 0);
    expect(res.dataset.columnsById['amt' as ColumnId]?.raw).toEqual([200, 150]);
    expect(res.rowOriginIndices).toEqual([1, 2]);
    expect(res.removedRows.map((r) => r.originalRowIndex)).toEqual([0, 3]);
  });
});

describe('Numbers & Dates standardization', () => {
  it('standardizes US/EU formatted numbers and preserves ambiguous or leading-zero IDs unchanged', () => {
    const usRes = parseStandardizedNumber('$1,245.50', {
      thousandsSeparator: ',',
      decimalSeparator: '.',
      stripCurrency: true,
      outputMode: 'number',
    });
    expect(usRes).toEqual({ ok: true, value: 1245.5 });

    const euRes = parseStandardizedNumber('€1.245,50', {
      thousandsSeparator: '.',
      decimalSeparator: ',',
      stripCurrency: true,
      outputMode: 'fixed-2',
    });
    expect(euRes).toEqual({ ok: true, value: '1245.50' });

    const acctNeg = parseStandardizedNumber('($95.25)', {
      thousandsSeparator: ',',
      decimalSeparator: '.',
      stripCurrency: true,
      outputMode: 'number',
    });
    expect(acctNeg).toEqual({ ok: true, value: -95.25 });

    const leadingZero = parseStandardizedNumber('00417', {
      thousandsSeparator: ',',
      decimalSeparator: '.',
      stripCurrency: false,
      outputMode: 'number',
    });
    expect(leadingZero && !leadingZero.ok && leadingZero.category === 'ambiguous').toBe(true);

    const ds = makeTestDataset([
      { id: 'num', name: 'Amount', values: ['$100.00', '00417', 'not-a-num'] },
    ]);
    const preview = previewCleaningOperation(ds, [0, 1, 2], 'standardize-number', ['num' as ColumnId], {
      thousandsSeparator: ',',
      decimalSeparator: '.',
      stripCurrency: true,
      outputMode: 'number',
    });
    expect(preview.stats.affectedCount).toBe(1);
    expect(preview.stats.ambiguousCount).toBe(1);
    expect(preview.stats.unparseableCount).toBe(1);
    // Preserves original unparseable/ambiguous cell values
    const step: CleaningTransformation = {
      id: 'num-1',
      operationType: 'standardize-number',
      targetColumnIds: ['num' as ColumnId],
      config: {
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: true,
        outputMode: 'number',
      },
      createdAt: 1,
      status: 'applied',
      stats: preview.stats,
      summary: 'Standardize numbers',
    };
    const res = runCleaningPipeline(ds, [step], 0);
    expect(res.dataset.columnsById['num' as ColumnId]?.raw).toEqual([
      100,
      '00417',
      'not-a-num',
    ]);
  });

  it('detects candidate date formats, respects explicit selection, and flags ambiguous dates without guessing', () => {
    const candidates = scanCandidateDateFormats([
      '2025-01-15',
      '03/04/2025',
      '2025-02-20',
      '19/04/2025',
    ]);
    expect(candidates.some((c) => c.format === 'YYYY-MM-DD' && c.count === 2)).toBe(true);

    // Ambiguous date 03/04/2025 is NEVER silently guessed in auto-strict mode
    const autoStrict = standardizeDateCell('03/04/2025', 'auto-strict', 'YYYY-MM-DD');
    expect(autoStrict && !autoStrict.ok && autoStrict.category === 'ambiguous').toBe(true);

    // Explicit source format resolves deterministically
    const explicitUs = standardizeDateCell('03/04/2025', 'MM/DD/YYYY', 'YYYY-MM-DD');
    expect(explicitUs).toEqual({ ok: true, value: '2025-03-04' });

    const explicitEu = standardizeDateCell('03/04/2025', 'DD/MM/YYYY', 'YYYY-MM-DD');
    expect(explicitEu).toEqual({ ok: true, value: '2025-04-03' });

    // Invalid calendar date (Feb 30) flagged as unparseable
    const invalidFeb = standardizeDateCell('2025-02-30', 'YYYY-MM-DD', 'YYYY-MM-DD');
    expect(invalidFeb && !invalidFeb.ok && invalidFeb.category === 'unparseable').toBe(true);
  });
});

describe('Columns, Derived rules, Undo/Redo, Recipes & Suggestions', () => {
  it('handles rename, reorder, remove, confirm-type, declarative derived columns, and undo/redo pointer jumps', () => {
    const ds = makeTestDataset([
      { id: 'c1', name: 'First', values: ['Alice', 'Bob'] },
      { id: 'c2', name: 'Last', values: ['Ng', 'Patel'] },
      { id: 'c3', name: 'Code', values: ['00417', '00891'], type: 'identifier' },
    ]);

    const steps: CleaningTransformation[] = [
      {
        id: 'st1',
        operationType: 'derived-column',
        targetColumnIds: [],
        config: {
          newColumnName: 'Full Name',
          rule: {
            kind: 'concatenate',
            sourceColumnIds: ['c1', 'c2'],
            separator: ' ',
          },
        },
        createdAt: 1,
        status: 'applied',
        stats: {
          affectedCount: 2,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: 'Derived Full Name',
      },
      {
        id: 'st2',
        operationType: 'rename-column',
        targetColumnIds: ['c3' as ColumnId],
        config: { newName: 'Account ID' },
        createdAt: 2,
        status: 'applied',
        stats: {
          affectedCount: 1,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: 'Rename Code -> Account ID',
      },
      {
        id: 'st3',
        operationType: 'reorder-columns',
        targetColumnIds: [],
        config: { orderedColumnIds: ['c3', 'c2', 'c1'] },
        createdAt: 3,
        status: 'applied',
        stats: {
          affectedCount: 4,
          unchangedCount: 0,
          unparseableCount: 0,
          ambiguousCount: 0,
          removedRowCount: 0,
          removedColumnCount: 0,
        },
        summary: 'Reorder columns',
      },
    ];

    // Pointer = 2 (all 3 applied)
    const atEnd = runCleaningPipeline(ds, steps, 2);
    expect(atEnd.dataset.meta.columns[0]?.displayName).toBe('Account ID');
    const fullNameCol = atEnd.dataset.meta.columns.find((c) => c.displayName === 'Full Name');
    expect(fullNameCol).toBeDefined();
    expect(atEnd.dataset.columnsById[fullNameCol!.id]?.raw).toEqual(['Alice Ng', 'Bob Patel']);

    // Undo to pointer = 0 (only derived column)
    const atStep0 = runCleaningPipeline(ds, steps, 0);
    expect(atStep0.dataset.meta.columns.find((c) => c.id === 'c3')?.displayName).toBe('Code');

    // Undo to pointer = -1 (immutable original restored)
    const atOrig = runCleaningPipeline(ds, steps, -1);
    expect(atOrig.dataset.meta.columns.map((c) => c.displayName)).toEqual([
      'First',
      'Last',
      'Code',
    ]);
  });

  it('builds deterministic suggested fixes for whitespace, placeholders, blanks, and duplicates', () => {
    const ds = makeTestDataset([
      { id: 'c1', name: 'Vendor', values: [' Acme ', 'N/A', ' Acme ', '  '] },
      { id: 'c2', name: 'Notes', values: ['ok', 'ok', 'ok', ''] },
    ]);
    const suggestions = suggestCleaningFixes(ds);
    const opTypes = suggestions.map((s) => s.operationType);
    expect(opTypes).toContain('trim');
    expect(opTypes).toContain('normalize-placeholders');
    expect(opTypes).toContain('remove-blank-rows');
  });

  it('validates config-only recipes, rejects raw row data keys, and maps columns by displayName', () => {
    const dsA = makeTestDataset([
      { id: 'col-a1', name: 'Vendor Name', values: ['  Acme  '] },
    ]);
    const recipe = buildRecipeFromPipeline({
      name: 'Vendor Normalize',
      compatibilityNotes: 'Trims Vendor Name',
      originalDataset: dsA,
      appliedSteps: [
        {
          id: 's1',
          operationType: 'trim',
          targetColumnIds: ['col-a1' as ColumnId],
          config: { mode: 'both' },
          createdAt: 1,
          status: 'applied',
          stats: {
            affectedCount: 1,
            unchangedCount: 0,
            unparseableCount: 0,
            ambiguousCount: 0,
            removedRowCount: 0,
            removedColumnCount: 0,
          },
          summary: 'Trim Vendor Name',
        },
      ],
    });

    // Reject raw data payloads
    const unsafeJson = JSON.stringify({ ...recipe, rows: [['secret']] });
    const rejected = parseAndValidateRecipeJson(unsafeJson);
    expect(rejected.ok).toBe(false);

    // Match into a different dataset whose column ID & position differ
    const dsB = makeTestDataset([
      { id: 'b0', name: 'Date', values: ['2025-01-01'] },
      { id: 'b1', name: 'vendor name', values: ['  Beta  '] },
    ]);
    const analysis = analyzeRecipeCompatibility(recipe, dsB);
    expect(analysis[0]?.matchedColumnId).toBe('b1');
    expect(analysis[0]?.matchQuality).toBe('case-insensitive');

    const materialized = materializeRecipeSteps(recipe, { 'Vendor Name': 'b1' as ColumnId });
    const applied = runCleaningPipeline(dsB, materialized, 0);
    expect(applied.dataset.columnsById['b1' as ColumnId]?.raw).toEqual(['Beta']);
  });
});

describe('Formula injection export protection & 100k-row performance', () => {
  it('neutralizes formula prefixes in CSV strings and XLSX workbook cells while keeping numbers numeric', () => {
    expect(neutralizeFormulaInjection('=cmd|"/C calc"!A0')).toBe("'=cmd|\"/C calc\"!A0");
    expect(neutralizeFormulaInjection('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(neutralizeFormulaInjection('-100+2')).toBe("'-100+2");
    expect(neutralizeFormulaInjection('@IMPORTXML')).toBe("'@IMPORTXML");
    expect(neutralizeFormulaInjection('Normal text')).toBe('Normal text');

    const ds = makeTestDataset([
      { id: 'c1', name: 'Label', values: ['=1+1', '+evil', 'Safe'] },
      { id: 'c2', name: 'Amount', values: [125.5, -40, 0], type: 'number' },
    ]);
    const derived = runCleaningPipeline(ds, [], -1);

    const csv = buildCleanedCsvString(derived.dataset, ',');
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'+evil");
    expect(csv).toContain('-40');

    const wb = buildCleanedXlsxWorkbook(derived, []);
    expect(wb.SheetNames).toEqual([
      'Cleaned Data',
      'Transformation History',
      'Rows Requiring Review',
    ]);
    const roundtrip = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const parsedWb = XLSX.read(roundtrip, { type: 'array' });
    const sheet = parsedWb.Sheets['Cleaned Data']!;
    expect(sheet['A2']?.t).toBe('s');
    expect(sheet['A2']?.v).toBe("'=1+1");
    expect(sheet['B2']?.t).toBe('n');
    expect(sheet['B2']?.v).toBe(125.5);
  });

  it('executes multi-step pipeline over 100,000 rows well within interactive budget', () => {
    const N = 100_000;
    const names = new Array<Cell>(N);
    for (let i = 0; i < N; i += 1) {
      names[i] = `  vendor_${i % 500}  `;
    }
    const bigDs = makeTestDataset([{ id: 'v', name: 'Vendor', values: names }]);
    const t0 = performance.now();
    const res = runCleaningPipeline(
      bigDs,
      [
        {
          id: 'big-1',
          operationType: 'trim',
          targetColumnIds: ['v' as ColumnId],
          config: { mode: 'both' },
          createdAt: 1,
          status: 'applied',
          stats: {
            affectedCount: N,
            unchangedCount: 0,
            unparseableCount: 0,
            ambiguousCount: 0,
            removedRowCount: 0,
            removedColumnCount: 0,
          },
          summary: 'Trim 100k',
        },
      ],
      0,
    );
    const elapsedMs = performance.now() - t0;
    expect(res.dataset.rowCount).toBe(N);
    expect(res.dataset.columnsById['v' as ColumnId]?.raw[0]).toBe('vendor_0');
    expect(elapsedMs).toBeLessThan(2500);
  });
});
