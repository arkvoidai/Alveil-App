import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import type { ColumnId, DatasetId } from '../../types';
import {
  AlveilImportError,
  type ImportErrorPayload,
} from '../types';
import {
  buildColumnarDatasetFromGrid,
  decodeBytesWithEncoding,
  detectCsvDelimiter,
  inspectCsvBuffer,
} from '../csvParser';
import { parseXlsxWorkbookBuffer } from '../xlsxParser';
import { resolveHeaderRow } from '../warnings';
import { inspectZipCentralDirectory } from '../zipGuard';
import { generateSampleDatasets } from '../sampleData';
import { profileColumnStorage } from '../../profile/profiler';

function buildMinimalXlsx(options: {
  includeMacro?: boolean;
  includeSecondBlankSheet?: boolean;
  formulaExpr?: string;
  cachedValue?: string;
}): Uint8Array {
  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Account Code</t></is></c>
      <c r="B1" t="inlineStr"><is><t>Amount</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Total</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>00417</t></is></c>
      <c r="B2"><v>250</v></c>
      <c r="C2"><f>${options.formulaExpr ?? 'B2*1.2'}</f><v>${options.cachedValue ?? '300'}</v></c>
    </row>
  </sheetData>
</worksheet>`;

  const blankSheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData/>
</worksheet>`;

  const workbookXml = options.includeSecondBlankSheet
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Ledger" sheetId="1" r:id="rId1"/>
    <sheet name="BlankTab" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Ledger" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = options.includeSecondBlankSheet
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  ${options.includeSecondBlankSheet ? '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' : ''}
</Types>`;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
    'xl/worksheets/sheet1.xml': strToU8(sheet1Xml),
  };

  if (options.includeSecondBlankSheet) {
    files['xl/worksheets/sheet2.xml'] = strToU8(blankSheetXml);
  }
  if (options.includeMacro) {
    files['xl/vbaProject.bin'] = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
  }

  return zipSync(files);
}

describe('ALVEIL CSV / TSV parser & encoding handling', () => {
  it('handles quoted fields, embedded newlines, escaped quotes, and preserves leading zeros', () => {
    const csv = [
      'Invoice ID,Notes,Amount',
      '"00417","Line one\nLine two, ""urgent""",1250.50',
      '"00082","Simple note",90.00',
    ].join('\n');

    const bytes = new TextEncoder().encode(csv);
    const { inspection, rawRows } = inspectCsvBuffer('f1', 'ledger.csv', bytes, 0);

    expect(inspection.detectedDelimiter).toBe(',');
    expect(inspection.sheets[0]?.estimatedRows).toBe(3);
    expect(rawRows[1]?.[0]).toBe('00417');
    expect(rawRows[2]?.[0]).toBe('00082');
    expect(rawRows[1]?.[1]).toBe('Line one\nLine two, "urgent"');
  });

  it('auto-detects semicolon, tab, and pipe delimiters without confusing quoted commas', () => {
    expect(detectCsvDelimiter('id;vendor;note\n1;"A, B, C";100\n2;"D, E";200')).toBe(';');
    expect(detectCsvDelimiter('id\tvendor\tamount\n001\tAcme\t45.00')).toBe('\t');
    expect(detectCsvDelimiter('id|vendor|amount\n001|Acme|45.00')).toBe('|');
  });

  it('falls back cleanly from invalid UTF-8 bytes to Windows-1252 and emits a warning', () => {
    // 0xE9 = é in Windows-1252 (invalid standalone UTF-8 byte)
    const win1252Bytes = new Uint8Array([
      ...new TextEncoder().encode('Name,Amount\nCaf'),
      0xe9,
      ...new TextEncoder().encode(',42.50\n'),
    ]);

    const decoded = decodeBytesWithEncoding(win1252Bytes, 'auto');
    expect(decoded.encoding).toBe('Windows-1252');
    expect(decoded.fallbackUsed).toBe(true);
    expect(decoded.text).toContain('Café');

    const { inspection } = inspectCsvBuffer('f-enc', 'latin.csv', win1252Bytes, 0);
    expect(inspection.warnings.some((w) => w.code === 'ENCODING_FALLBACK')).toBe(true);
  });

  it('throws clear structured error on empty or blank CSV files', () => {
    expect(() =>
      inspectCsvBuffer('empty', 'empty.csv', new Uint8Array(0), 0),
    ).toThrow(AlveilImportError);

    try {
      inspectCsvBuffer('blank', 'blank.csv', new TextEncoder().encode('   \n  \n'), 0);
    } catch (err) {
      const impErr = err as AlveilImportError;
      expect(impErr.payload.code).toBe('EMPTY_FILE');
      expect(impErr.payload.sourceUnchangedNote).toContain('not modified');
    }
  });
});

describe('Header disambiguation & columnar dataset building', () => {
  it('assigns editable names to empty headers and disambiguates duplicate headers without overwriting columns', () => {
    const resolved = resolveHeaderRow(['Invoice ID', '', 'Amount', 'Amount', 'amount'], 5);
    expect(resolved.map((r) => r.resolvedName)).toEqual([
      'Invoice ID',
      'Column_2',
      'Amount',
      'Amount (2)',
      'amount (3)',
    ]);
    expect(resolved[1]?.issue).toBe('empty');
    expect(resolved[3]?.issue).toBe('duplicate');
    expect(resolved[4]?.issue).toBe('duplicate');

    const ds = buildColumnarDatasetFromGrid({
      datasetId: 'ds-dup-test' as DatasetId,
      filename: 'dups.csv',
      format: 'csv',
      sheetName: null,
      byteSize: 120,
      importedVia: 'file-picker',
      rawRows: [
        ['ID', '', 'Total', 'Total'],
        ['00105', 'Northwind', '100', '108'],
      ],
      headerRowIndex: 0,
      columnNames: ['ID', 'Column_2', 'Total', 'Total (2)'],
    });

    expect(ds.meta.columns).toHaveLength(4);
    expect(ds.meta.columns[0]?.inferredType).toBe('identifier');
    expect(ds.columnsById[ds.columnOrder[0]!]?.raw[0]).toBe('00105');
    expect(ds.meta.warnings.some((w) => w.code === 'EMPTY_HEADER_RENAMED')).toBe(true);
  });
});

describe('XLSX parser, formula preservation, blank sheets, and ZIP bomb guard', () => {
  it('preserves XLSX formula expressions alongside cached values without executing them and marks blank sheets', () => {
    const xlsxBytes = buildMinimalXlsx({
      includeSecondBlankSheet: true,
      formulaExpr: 'B2*1.2',
      cachedValue: '300',
    });

    const parsed = parseXlsxWorkbookBuffer('x1', 'report.xlsx', xlsxBytes, 0);
    expect(parsed.inspection.sheets).toHaveLength(2);
    expect(parsed.inspection.sheets[0]?.hasFormulas).toBe(true);
    expect(parsed.inspection.sheets[0]?.isBlank).toBe(false);
    expect(parsed.inspection.sheets[1]?.isBlank).toBe(true);

    const ledgerGrid = parsed.sheetsByName['Ledger'];
    expect(ledgerGrid?.rawRows[1]?.[0]).toBe('00417');
    expect(ledgerGrid?.rawRows[1]?.[2]).toBe(300);
    expect(ledgerGrid?.formulaRows[1]?.[2]).toBe('=B2*1.2');
    expect(
      parsed.inspection.warnings.some((w) => w.code === 'FORMULA_CACHED_VALUE'),
    ).toBe(true);
  });

  it('rejects .xlsm extensions and embedded xl/vbaProject.bin macros before opening workbook', () => {
    const benignBytes = buildMinimalXlsx({});
    expect(() =>
      parseXlsxWorkbookBuffer('x-macro-ext', 'macros.xlsm', benignBytes, 0),
    ).toThrowError(/Macro-enabled workbook/);

    const embeddedMacroBytes = buildMinimalXlsx({ includeMacro: true });
    let captured: ImportErrorPayload | null = null;
    try {
      parseXlsxWorkbookBuffer('x-macro-bin', 'disguised.xlsx', embeddedMacroBytes, 0);
    } catch (err) {
      captured = (err as AlveilImportError).payload;
    }
    expect(captured?.code).toBe('MACRO_REJECTED');
    expect(captured?.whatHappened).toContain('xl/vbaProject.bin');
  });

  it('rejects malformed archives and zip bombs exceeding entry count, compression ratio, or uncompressed size limits', () => {
    expect(() =>
      inspectZipCentralDirectory(new Uint8Array([1, 2, 3, 4]), 'corrupt.xlsx'),
    ).toThrow(AlveilImportError);

    const smallZip = buildMinimalXlsx({});
    // Enforce tight custom limit matching zip-bomb thresholds to test central-directory rejection without allocating 300MB in RAM
    expect(() =>
      inspectZipCentralDirectory(smallZip, 'too-many-entries.xlsx', {
        maxEntries: 3,
        maxUncompressedBytes: 300 * 1024 * 1024,
        maxCompressionRatio: 100,
      }),
    ).toThrowError(/exceeding the safety limit/);

    expect(() =>
      inspectZipCentralDirectory(smallZip, 'huge.xlsx', {
        maxEntries: 2000,
        maxUncompressedBytes: 100,
        maxCompressionRatio: 100,
      }),
    ).toThrowError(/local safety limit/);
  });
});

describe('Sample datasets & column profiling', () => {
  it('generates deterministic ~300-row sample datasets preserving leading zeros and edge cases', () => {
    const { invoices, bankExport } = generateSampleDatasets();

    expect(invoices.rowCount).toBe(300);
    expect(bankExport.rowCount).toBeGreaterThanOrEqual(290);
    expect(invoices.meta.provenance.importedVia).toBe('sample');
    expect(bankExport.meta.provenance.importedVia).toBe('sample');

    // Verify leading zeros intact in Account Code column
    const acctColId = invoices.columnOrder[1]!;
    const acctStorage = invoices.columnsById[acctColId]!;
    expect(String(acctStorage.raw[0])).toMatch(/^00\d+/);

    // Profile Invoice ID column and verify duplicates & nulls detected
    const invColId = invoices.columnOrder[0] as ColumnId;
    const invProfile = profileColumnStorage(
      invoices.meta.id,
      invColId,
      invoices.columnsById[invColId]!,
    );
    expect(invProfile.nullCount).toBeGreaterThanOrEqual(3);
    expect(invProfile.duplicateCount).toBeGreaterThanOrEqual(2);
    expect(invProfile.hasLeadingZeros).toBe(true);
    expect(invProfile.topValues.length).toBeGreaterThan(0);

    // Verify formula count on Total Due column
    const totalColId = invoices.columnOrder[6] as ColumnId;
    const totalProfile = profileColumnStorage(
      invoices.meta.id,
      totalColId,
      invoices.columnsById[totalColId]!,
    );
    expect(totalProfile.formulaCount).toBe(300);
  });
});
