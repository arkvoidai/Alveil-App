import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { CoreExecutor } from '../../../core/engine/Executor';
import { createDeterministicIdGenerator } from '../../../core/model/id';
import { sha256Bytes } from '../../../core/model/hash';
import { defaultRegistry } from '../../../core/operations/registry';
import { computeDatasetQualityScorecard } from '../../../core/quality/scorecard';
import {
  AUDIT_PACK_STATEMENT,
  computeCanonicalDatasetHash,
  createAuditPackArchive,
  verifyAuditPackArchive,
  type AuditPackManifest,
} from '../../../core/audit/auditPack';
import { buildIssuesFromValidationReport } from '../../../core/issues/issueBuilders';
import type { ValidationReport, ValidationRule } from '../../../core/validation/types';
import { parseOriginalInputFileForAudit } from '../auditPackRunner';
import { buildOnePagePdfSummary, type PdfFontBytes } from '../pdfSummary';
import {
  buildChangeReportOnReconcileMatch,
  buildReportSheetsAndPreview,
  buildReportXlsxBytesFromSpecs,
} from '../reportCentre';

function loadLocalFonts(): PdfFontBytes {
  const regular = new Uint8Array(
    fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/DejaVuSans.ttf')),
  );
  const bold = new Uint8Array(
    fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/DejaVuSans-Bold.ttf')),
  );
  return { regular, bold };
}

describe('Stage 4 & 5: Report Centre (XLSX + Unicode PDF) and Audit Pack Verification', () => {
  it('generates XLSX protecting leading zeros, neutralizing formula injection, freezing headers, and including How this was made', async () => {
    const csvPrev = [
      'AccountID,Owner,Amount,Note',
      '00123,José Álvarez,100.00,=cmd|calc',
      '00456,Σοφία,250.00,+SUM(1,2)',
    ].join('\n');
    const csvCur = [
      'AccountID,Owner,Amount,Note',
      '00123,José Álvarez,125.50,=1+1',
      '00789,श्रीराम,500.00,-2+3',
    ].join('\n');

    const prevVer = await parseOriginalInputFileForAudit(
      {
        slotId: 'left',
        datasetId: 'ds_prev',
        filename: 'jan.csv',
        format: 'csv',
        byteSize: csvPrev.length,
        sha256: sha256Bytes(strToU8(csvPrev)),
        parseConfig: { headerRowIndex: 0, sheetName: null, delimiter: ',', columnNames: ['AccountID', 'Owner', 'Amount', 'Note'] },
      },
      strToU8(csvPrev),
    );
    const curVer = await parseOriginalInputFileForAudit(
      {
        slotId: 'right',
        datasetId: 'ds_cur',
        filename: 'feb.csv',
        format: 'csv',
        byteSize: csvCur.length,
        sha256: sha256Bytes(strToU8(csvCur)),
        parseConfig: { headerRowIndex: 0, sheetName: null, delimiter: ',', columnNames: ['AccountID', 'Owner', 'Amount', 'Note'] },
      },
      strToU8(csvCur),
    );

    const changeReport = buildChangeReportOnReconcileMatch({
      previousVersion: prevVer,
      currentVersion: curVer,
      keyColumnName: 'AccountID',
    });
    expect(changeReport.modifiedRowCount).toBe(1);
    expect(changeReport.addedRowCount).toBe(1);
    expect(changeReport.removedRowCount).toBe(1);

    const built = buildReportSheetsAndPreview({
      templateId: 'change-report',
      workspaceName: 'Finance Test Workspace',
      issues: [],
      changeReport,
      changePreviousVersion: prevVer,
      changeCurrentVersion: curVer,
      ledgerChainHead: 'deadbeef',
      ledgerEntryCount: 1,
      inputFileHashes: [{ filename: 'feb.csv', sha256: 'abc123' }],
    });

    const sheetNames = built.specs.map((s) => s.name);
    expect(sheetNames).toContain('How this was made');

    const xlsxBytes = buildReportXlsxBytesFromSpecs(built.specs);
    const wb = XLSX.read(xlsxBytes, { type: 'array' });
    expect(wb.SheetNames).toContain('How this was made');

    // Verify frozen header panes exist inside worksheet XML
    const unzippedXlsx = unzipSync(xlsxBytes);
    const modifiedXml = strFromU8(unzippedXlsx['xl/worksheets/sheet2.xml'] ?? new Uint8Array());
    expect(modifiedXml).toContain('ySplit="1"');

    // Leading zeros preserved in Modified Cells sheet & formula injection neutralized
    const modSheet = wb.Sheets['Modified Cells']!;
    const modRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(modSheet);
    expect(String(modRows[0]!['Key'])).toBe('00123');
    const noteRow = modRows.find((r) => r['Column'] === 'Note');
    expect(String(noteRow?.['Previous Value'] ?? '')).toMatch(/^'/);
    expect(String(noteRow?.['Updated Value'] ?? '')).toMatch(/^'/);
  });

  it('builds a valid one-page Unicode PDF with embedded DejaVuSans fonts, non-Latin names, and currency symbols', async () => {
    const fonts = loadLocalFonts();
    const pdfBytes = await buildOnePagePdfSummary(
      {
        title: 'José Álvarez · Σοφία · Иван Петров · श्रीराम',
        subtitle: 'Q1 Audit Summary — ₹ € £ ¥ $',
        templateLabel: 'Data Quality Report',
        generatedAtIso: '2026-12-18T12:00:00.000Z',
        engineVersion: 'ALVEIL Core 1.0.0',
        kpis: [
          { label: 'Quality score', value: '96.4%', subtext: 'Weighted composite' },
          { label: 'Total value', value: '₹1,45,000 / €920 / £410 / ¥8,500', subtext: 'Multi-currency' },
        ],
        barTitle: 'Row disposition',
        barSegments: [
          { label: 'Passed', value: 95, tone: 'lime' },
          { label: 'Failed', value: 5, tone: 'coral' },
        ],
        configurations: [{ key: 'Owner', value: 'José Álvarez · श्रीराम' }],
        hashes: [{ key: 'Ledger head', value: 'a1b2c3d4e5f6' }],
        disclaimer: AUDIT_PACK_STATEMENT,
      },
      fonts,
    );

    expect(strFromU8(pdfBytes.slice(0, 5))).toBe('%PDF-');
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
    expect(pdfBytes.byteLength).toBeGreaterThan(5_000);
  });

  it('creates an audit pack ZIP, passes verification verbatim, fails cleanly on single-byte input/config/output tamper, and matches deterministic Worker vs Node execution', async () => {
    const rawCsv = [
      'InvoiceID,Customer,Amount',
      'INV-01,José Álvarez,100.00',
      'INV-02,Σοφία,250.00',
      'INV-03,श्रीराम,-15.00',
    ].join('\n');
    const rawBytes = strToU8(rawCsv);
    const inputSha = sha256Bytes(rawBytes);

    const inputSpec = {
      slotId: 'dataset',
      datasetId: 'ds_in_1',
      filename: 'invoices_q1.csv',
      format: 'csv' as const,
      byteSize: rawBytes.byteLength,
      sha256: inputSha,
      parseConfig: {
        headerRowIndex: 0,
        sheetName: null,
        delimiter: ',',
        columnNames: ['InvoiceID', 'Customer', 'Amount'],
      },
    };

    const parsedInput = await parseOriginalInputFileForAudit(inputSpec, rawBytes);
    const rules: ValidationRule[] = [
      {
        id: 'r_pos',
        name: 'Amount >= 0',
        enabled: true,
        severity: 'error',
        type: 'numeric-range',
        columnId: 'Amount',
        min: 0,
        inclusiveMin: true,
        inclusiveMax: true,
        allowCurrency: true,
        ignoreBlanks: true,
      },
    ];
    const valConfig = { passMode: 'no-errors' as const, rules, maxRecordedIssues: 1000 };

    // Execute directly in Node
    const idGen1 = createDeterministicIdGenerator(1_760_000_000_000);
    const exec1 = new CoreExecutor({ registry: defaultRegistry, idGen: idGen1 });
    exec1.versions.put(parsedInput);
    const res1 = await exec1.run({
      operationId: 'validate.rules',
      inputs: { dataset: parsedInput.id },
      config: valConfig,
    });

    // Execute separately (simulating Worker isolation / fresh runtime IDs) and confirm deterministic canonical hash equality
    const idGen2 = createDeterministicIdGenerator(1_890_000_000_000);
    const exec2 = new CoreExecutor({ registry: defaultRegistry, idGen: idGen2 });
    const parsedInput2 = await parseOriginalInputFileForAudit(inputSpec, rawBytes);
    exec2.versions.put(parsedInput2);
    const res2 = await exec2.run({
      operationId: 'validate.rules',
      inputs: { dataset: parsedInput2.id },
      config: valConfig,
    });
    expect(computeCanonicalDatasetHash(res1.outputs.versions!.passed!)).toBe(
      computeCanonicalDatasetHash(res2.outputs.versions!.passed!),
    );
    expect(computeCanonicalDatasetHash(res1.outputs.versions!.failed!)).toBe(
      computeCanonicalDatasetHash(res2.outputs.versions!.failed!),
    );

    const report = res1.outputs.report as ValidationReport;
    const scorecard = computeDatasetQualityScorecard({ dataset: parsedInput, validationReport: report });
    const issues = buildIssuesFromValidationReport({
      report,
      datasetId: 'ds_in_1',
      sourceFilename: 'invoices_q1.csv',
    });

    const built = buildReportSheetsAndPreview({
      templateId: 'data-quality',
      workspaceName: 'Audit Test',
      issues,
      activeDatasetVersion: parsedInput,
      scorecard,
      validationReport: report,
      ledgerChainHead: exec1.ledger.getChainHead(),
      ledgerEntryCount: exec1.ledger.getTimeline().length,
      inputFileHashes: [{ filename: inputSpec.filename, sha256: inputSha }],
    });

    const xlsxBytes = buildReportXlsxBytesFromSpecs(built.specs);
    const pdfBytes = await buildOnePagePdfSummary(built.preview.pdfPayload, loadLocalFonts());

    const pack = createAuditPackArchive({
      workspaceName: 'Audit Test',
      executionMode: 'validation',
      workflowDefinition: null,
      validationConfig: valConfig,
      reconciliationConfig: null,
      inputFiles: [inputSpec],
      outputVersions: [
        { slot: 'passed', version: res1.outputs.versions!.passed! },
        { slot: 'failed', version: res1.outputs.versions!.failed! },
        { slot: 'report', version: res1.outputs.versions!.report! },
      ],
      ledger: exec1.ledger,
      issues,
      reportXlsxBytes: xlsxBytes,
      summaryPdfBytes: pdfBytes,
    });

    // Archive contains all 5 mandatory files and disclaims legal/accounting claims
    const entries = unzipSync(pack.zipBytes);
    expect(Object.keys(entries).sort()).toEqual([
      'issues.csv',
      'manifest.json',
      'report.xlsx',
      'review-notes.csv',
      'summary.pdf',
    ]);
    expect(pack.manifest.statement).toContain(
      'does not assert accounting accuracy or legal compliance',
    );

    // 1. Genuine PASS verification
    const passReport = await verifyAuditPackArchive({
      packZipBytes: pack.zipBytes,
      suppliedFiles: [{ filename: 'invoices_q1.csv', bytes: rawBytes }],
      registry: defaultRegistry,
      parseInputFile: parseOriginalInputFileForAudit,
    });
    expect(passReport.overallStatus).toBe('PASS');
    expect(passReport.failedCount).toBe(0);

    // 2. Tamper case A: alter 1 byte in original input CSV -> FAIL exact input element
    const tamperedInputBytes = rawBytes.slice();
    tamperedInputBytes[tamperedInputBytes.length - 3] = 0x39; // flip digit in amount
    const inputTamperReport = await verifyAuditPackArchive({
      packZipBytes: pack.zipBytes,
      suppliedFiles: [{ filename: 'invoices_q1.csv', bytes: tamperedInputBytes }],
      registry: defaultRegistry,
      parseInputFile: parseOriginalInputFileForAudit,
    });
    expect(inputTamperReport.overallStatus).toBe('FAIL');
    const failedInputCheck = inputTamperReport.checks.find(
      (c) => c.category === 'input' && c.status === 'FAIL',
    );
    expect(failedInputCheck?.elementName).toContain('invoices_q1.csv');

    // 3. Tamper case B: alter 1 config value in manifest.json (min: 0 -> min: 500) -> FAIL recomputed output hashes
    const manifestCfgTamper: AuditPackManifest = JSON.parse(strFromU8(entries['manifest.json']!));
    (manifestCfgTamper.validationConfig as { rules: Array<{ min?: number }> }).rules[0]!.min = 500;
    const cfgTamperZip = zipSync({
      ...entries,
      'manifest.json': strToU8(JSON.stringify(manifestCfgTamper, null, 2)),
    });
    const cfgTamperReport = await verifyAuditPackArchive({
      packZipBytes: cfgTamperZip,
      suppliedFiles: [{ filename: 'invoices_q1.csv', bytes: rawBytes }],
      registry: defaultRegistry,
      parseInputFile: parseOriginalInputFileForAudit,
    });
    expect(cfgTamperReport.overallStatus).toBe('FAIL');
    expect(
      cfgTamperReport.checks.some((c) => c.category === 'recompute-output' && c.status === 'FAIL'),
    ).toBe(true);

    // 4. Tamper case C: alter 1 byte in an artifact (report.xlsx) -> FAIL exact artifact checksum
    const tamperedXlsx = entries['report.xlsx']!.slice();
    tamperedXlsx[12] = tamperedXlsx[12]! ^ 0xff;
    const artTamperZip = zipSync({
      ...entries,
      'report.xlsx': tamperedXlsx,
    });
    const artTamperReport = await verifyAuditPackArchive({
      packZipBytes: artTamperZip,
      suppliedFiles: [{ filename: 'invoices_q1.csv', bytes: rawBytes }],
      registry: defaultRegistry,
      parseInputFile: parseOriginalInputFileForAudit,
    });
    expect(artTamperReport.overallStatus).toBe('FAIL');
    expect(
      artTamperReport.checks.find((c) => c.category === 'artifact' && c.status === 'FAIL')?.elementName,
    ).toBe('report.xlsx');
  });
});
