import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { strFromU8, unzipSync } from 'fflate';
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
import { runDeterministicReconciliation } from '../../reconciliation/reconcile';
import { createDefaultKeyNormalisation, type ReconciliationConfig } from '../../reconciliation/types';
import {
  buildDifferencesCsvString,
  buildReconciliationXlsxBytes,
  defaultReconciliationReportOptions,
  exportDifferencesCsvBlob,
} from '../reconciliationReport';

function makeDataset(
  id: string,
  filename: string,
  cols: Array<{ name: string; type?: ColumnType }>,
  rows: Cell[][],
): ColumnarDataset {
  const dsId = id as DatasetId;
  const columns: Column[] = [];
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<ColumnId, ColumnStorage>;

  for (let c = 0; c < cols.length; c += 1) {
    const colId = `${id}-c${c}` as ColumnId;
    const raw = rows.map((r) => r[c] ?? null);
    storage[colId] = { columnId: colId, raw };
    columns.push({
      id: colId,
      originalName: cols[c]!.name,
      displayName: cols[c]!.name,
      position: c,
      inferredType: cols[c]!.type ?? 'string',
      confirmedType: null,
      nullCount: 0,
      sampleValues: [],
    });
  }

  const meta: Dataset = {
    id: dsId,
    sourceFilename: filename,
    format: 'csv',
    sheetName: 'Sheet1',
    columns,
    rowCount: rows.length,
    createdAt: 1700000000000,
    warnings: [],
    provenance: { byteSize: 512, importedVia: 'sample' },
  };
  return createColumnarDataset(meta, columns, storage);
}

describe('Reconciliation Excel & CSV Report Exporter', () => {
  const left = makeDataset(
    'la',
    'ledger.xlsx',
    [
      { name: 'Invoice ID', type: 'identifier' },
      { name: 'Vendor', type: 'string' },
      { name: 'Amount', type: 'number' },
    ],
    [
      ['00417', 'Northwind', 150.25],
      ['=CMD()', 'Alder', 200.0],
      ['INV-DUP', 'Dup1', 10],
      ['INV-DUP', 'Dup2', 10],
      ['AMB-9', 'AmbA1', 30],
      ['AMB-9', 'AmbA2', 31],
      [null, 'MissingIdA', 40],
      ['ONLY-A', 'UniqueA', 50],
    ],
  );

  const right = makeDataset(
    'rb',
    'bank.csv',
    [
      { name: 'Reference Number', type: 'identifier' },
      { name: 'Vendor', type: 'string' },
      { name: 'Amount', type: 'number' },
    ],
    [
      ['00417', 'Northwind', 150.25],
      ['=CMD()', '+HYPERLINK("http://evil")', 215.5],
      ['AMB-9', 'AmbB1', 30],
      ['AMB-9', 'AmbB2', 31],
      ['ONLY-B', '-SUM(A1:A2)', 60],
    ],
  );

  const cfg: ReconciliationConfig = {
    leftDataset: {
      datasetId: left.meta.id,
      filename: left.meta.sourceFilename,
      sheetName: left.meta.sheetName,
      rowCount: left.rowCount,
      usedCleanedDataset: false,
      cleaningStepSummaries: [],
    },
    rightDataset: {
      datasetId: right.meta.id,
      filename: right.meta.sourceFilename,
      sheetName: right.meta.sheetName,
      rowCount: right.rowCount,
      usedCleanedDataset: false,
      cleaningStepSummaries: [],
    },
    mappings: [],
    keyParts: [
      {
        id: 'kp1',
        mappingId: 'm1',
        leftColumnId: left.meta.columns[0]!.id,
        rightColumnId: right.meta.columns[0]!.id,
        leftColumnName: 'Invoice ID',
        rightColumnName: 'Reference Number',
        normalisation: createDefaultKeyNormalisation(),
      },
    ],
    comparisons: [
      {
        id: 'c1',
        mappingId: 'm2',
        leftColumnId: left.meta.columns[1]!.id,
        rightColumnId: right.meta.columns[1]!.id,
        leftColumnName: 'Vendor',
        rightColumnName: 'Vendor',
        leftType: 'string',
        rightType: 'string',
        looksLikeMoney: false,
        rule: 'exact',
        toleranceKind: 'absolute',
        toleranceValue: 0,
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: false,
        dateSourceFormat: 'auto-strict',
      },
      {
        id: 'c2',
        mappingId: 'm3',
        leftColumnId: left.meta.columns[2]!.id,
        rightColumnId: right.meta.columns[2]!.id,
        leftColumnName: 'Amount',
        rightColumnName: 'Amount',
        leftType: 'number',
        rightType: 'number',
        looksLikeMoney: true,
        rule: 'number-tolerance',
        toleranceKind: 'absolute',
        toleranceValue: 0,
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: false,
        dateSourceFormat: 'auto-strict',
      },
    ],
  };

  it('builds all 10 styled sheets with frozen top row, leading-zero preservation, and formula neutralization', () => {
    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: cfg,
    });

    const diffRow = run.results.find((r) => r.category === 'differs')!;
    const annotations = {
      [diffRow.id]: {
        state: 'flagged' as const,
        note: 'Verified formula payload neutralization',
        updatedAt: 1700000100000,
      },
    };

    const opts = defaultReconciliationReportOptions(run);
    const bytes = buildReconciliationXlsxBytes(run, annotations, opts);

    const wb = XLSX.read(bytes, { type: 'array' });
    expect(wb.SheetNames).toEqual([
      'Summary',
      'Matches',
      'Differences',
      'Only in File A',
      'Only in File B',
      'Duplicate groups',
      'Needs review',
      'Missing ID and invalid',
      'Review notes',
      'How this was made',
    ]);

    // Verify leading zeros preserved as string '00417' in Matches
    const matchesSheet = wb.Sheets['Matches']!;
    expect(matchesSheet['A2']?.t).toBe('s');
    expect(matchesSheet['A2']?.v).toBe('00417');

    // Verify formula injection neutralization on Differences and Only in File B
    const diffsSheet = wb.Sheets['Differences']!;
    expect(String(diffsSheet['A2']?.v)).toBe("'=CMD()");
    expect(String(diffsSheet['D2']?.v)).toBe("'+HYPERLINK(\"http://evil\")");

    // Verify true numeric values stay numeric (e.g. Amount numeric delta on Differences row 3)
    expect(diffsSheet['E3']?.t).toBe('n');
    expect(diffsSheet['E3']?.v).toBe(-15.5);

    const onlyBSheet = wb.Sheets['Only in File B']!;
    expect(String(onlyBSheet['B2']?.v)).toBe("'-SUM(A1:A2)");

    // Verify Review notes sheet contents
    const notesSheet = wb.Sheets['Review notes']!;
    expect(notesSheet['D2']?.v).toBe('flagged');
    expect(notesSheet['E2']?.v).toBe('Verified formula payload neutralization');

    // Verify OOXML styles, freeze pane, and explicit '@' format in raw archive
    const archive = unzipSync(bytes);
    const stylesXml = strFromU8(archive['xl/styles.xml']!);
    expect(stylesXml).toContain('FF0A0A0A');
    expect(stylesXml).toContain('FFF7F7F1');
    expect(stylesXml).toContain('numFmtId="49"');

    const sheet2Xml = strFromU8(archive['xl/worksheets/sheet2.xml']!);
    expect(sheet2Xml).toContain('ySplit="1"');
    expect(sheet2Xml).toContain('state="frozen"');
    expect(sheet2Xml).toContain('s="1"');
    expect(sheet2Xml).toContain('s="2"');
  });

  it('builds configurable CSV differences export with delimiter, encoding, and formula neutralization', async () => {
    const run = runDeterministicReconciliation({
      leftDataset: left,
      rightDataset: right,
      config: cfg,
    });

    const semiCsv = buildDifferencesCsvString(run, {
      delimiter: ';',
      includeSourceDetails: false,
    });
    expect(semiCsv).toContain("ID;Column;File A Value;File B Value");
    expect(semiCsv).toContain("'=CMD()");
    expect(semiCsv).not.toContain('File A Row');

    const bomBlob = exportDifferencesCsvBlob(run, {
      delimiter: ',',
      encoding: 'utf-8',
      includeUtf8Bom: true,
    });
    const bomBuf = new Uint8Array(await bomBlob.arrayBuffer());
    expect(bomBuf[0]).toBe(0xef);
    expect(bomBuf[1]).toBe(0xbb);
    expect(bomBuf[2]).toBe(0xbf);
  });
});
