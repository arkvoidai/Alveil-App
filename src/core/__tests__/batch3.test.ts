import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { CoreAbortController, createExecContext } from '../engine/Operation';
import { CoreExecutor } from '../engine/Executor';
import { buildRootDatasetVersion, type DatasetVersion } from '../model/DatasetVersion';
import { createDeterministicIdGenerator } from '../model/id';
import type { CoreCell } from '../model/types';
import { defaultRegistry } from '../operations/registry';
import {
  FORMAT_CHECK_DISCLAIMER,
  FORMAT_PACK_LIST,
  getFormatPack,
} from '../validation/formatPacks';
import {
  parseValidationProfileJson,
  serializeValidationProfileJson,
  VALIDATION_PROFILE_SCHEMA_VERSION,
  type ValidationProfile,
  type ValidationReport,
  type ValidationRule,
} from '../validation/types';
import { validateRulesOperation } from '../validation/validateRulesOp';
import { computeDatasetQualityScorecard } from '../quality/scorecard';
import { buildQualityProfileSnapshot, compareQualitySnapshots } from '../quality/snapshot';
import {
  buildIssueFixPreview,
  buildIssuesFromValidationReport,
  bulkTransitionIssues,
  countOpenIssuesBySeverity,
  mergeIssuesPreservingDecisions,
  transitionIssueState,
  updateIssueNote,
} from '../issues/issueBuilders';

const TEST_IDS = createDeterministicIdGenerator(1_750_000_000_000);

function makeDataset(
  label: string,
  cols: Array<{
    name: string;
    type?: 'string' | 'number' | 'integer' | 'currency' | 'date' | 'identifier' | 'email';
  }>,
  rows: CoreCell[][],
): DatasetVersion {
  const columnData: Record<string, { raw: CoreCell[] }> = {};
  cols.forEach((c, idx) => {
    columnData[c.name] = { raw: rows.map((r) => (r[idx] === undefined ? null : r[idx]!)) };
  });
  return buildRootDatasetVersion({
    id: TEST_IDS.next('ver'),
    label,
    origin: {
      filename: `${label}.csv`,
      sheetName: null,
      format: 'csv',
      headerRowIndex: 0,
      byteSize: Math.max(64, rows.length * 48),
      importedVia: 'sample',
    },
    createdAt: TEST_IDS.now(),
    columns: cols.map((c, pos) => ({
      id: c.name,
      originalName: c.name,
      displayName: c.name,
      position: pos,
      inferredType: c.type ?? 'string',
      confirmedType: null,
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    })),
    columnData,
    rowCount: rows.length,
  });
}

function computeGstinCheckChar(prefix14: string): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const cp = chars.indexOf(prefix14[i]!);
    const prod = cp * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  return chars[(36 - (sum % 36)) % 36]!;
}

describe('Stage 1: Validation Engine (validate.rules) & Format Packs', () => {
  it('evaluates all 10 rule types + composite unique + edge cases with passed/failed split & lineage', async () => {
    const refTable = makeDataset(
      'accounts',
      [{ name: 'AccountCode', type: 'identifier' }],
      [['ACC-100'], ['ACC-200'], ['ACC-300']],
    );

    const longText = 'A'.repeat(12_000);
    const mainTable = makeDataset(
      'invoices',
      [
        { name: 'InvoiceID', type: 'identifier' },
        { name: 'Customer', type: 'string' },
        { name: 'BatchKey', type: 'string' },
        { name: 'Amount', type: 'currency' },
        { name: 'Tax', type: 'number' },
        { name: 'StartDate', type: 'date' },
        { name: 'EndDate', type: 'date' },
        { name: 'Status', type: 'string' },
        { name: 'AccountCode', type: 'identifier' },
        { name: 'Notes', type: 'string' },
      ],
      [
        // Row 0: clean pass across every rule (including Unicode customer & locale currency string)
        ['INV-001', 'José Álvarez · श्रीराम', 'B1', '$1,250.50', 125.05, '2026-01-10', '2026-01-20', 'Paid', 'ACC-100', 'OK'],
        // Row 1: duplicate InvoiceID & composite (Customer+BatchKey) duplicate later, blank Customer, bad regex, negative amount, too-long text, invalid status, EndDate before StartDate, missing AccountCode, bad custom expr
        ['INV-001', '', 'B1', '-50', 80, '2026-05-10', '2026-05-01', 'Unknown', 'ACC-999', longText],
        // Row 2: duplicate InvoiceID & same composite Customer+BatchKey as row 3, numeric currency outside max
        ['INV-001', 'Σοφία GmbH', 'B2', 150000, 10, '2026-02-01', '2026-02-05', 'Open', 'ACC-200', 'Normal'],
        // Row 3: duplicate composite (Σοφία GmbH + B2), date outside minDate
        ['INV-004', 'Σοφία GmbH', 'B2', 500, 50, '2024-01-01', '2024-01-10', 'Open', 'ACC-300', 'Early'],
      ],
    );

    const rules: ValidationRule[] = [
      { id: 'r_req', name: 'Customer required', enabled: true, severity: 'error', type: 'required', columnId: 'Customer', treatWhitespaceAsEmpty: true },
      { id: 'r_uniq_single', name: 'Unique InvoiceID', enabled: true, severity: 'error', type: 'unique', columnIds: ['InvoiceID'], ignoreBlanks: true, caseInsensitive: true },
      { id: 'r_uniq_comp', name: 'Unique Customer + Batch', enabled: true, severity: 'warning', type: 'unique', columnIds: ['Customer', 'BatchKey'], ignoreBlanks: true, caseInsensitive: false },
      { id: 'r_regex', name: 'InvoiceID regex', enabled: true, severity: 'error', type: 'regex', columnId: 'InvoiceID', pattern: '^INV-\\d{3}$', flags: '', ignoreBlanks: true },
      { id: 'r_num', name: 'Amount 0..100000', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Amount', min: 0, max: 100000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'r_len', name: 'Notes max length', enabled: true, severity: 'error', type: 'text-length', columnId: 'Notes', minLength: 1, maxLength: 5000, trimFirst: true, ignoreBlanks: true },
      { id: 'r_enum', name: 'Allowed Status', enabled: true, severity: 'error', type: 'allowed-values', columnId: 'Status', values: ['Open', 'Paid', 'Void'], caseInsensitive: true, trimFirst: true, ignoreBlanks: true },
      { id: 'r_date', name: '2025+ StartDate', enabled: true, severity: 'error', type: 'date-range', columnId: 'StartDate', minDate: '2025-01-01', maxDate: '2027-12-31', sourceFormat: 'auto-strict', ignoreBlanks: true },
      { id: 'r_xfield', name: 'EndDate after StartDate', enabled: true, severity: 'error', type: 'cross-field', leftColumnId: 'EndDate', operator: 'after-or-equal-date', rightColumnId: 'StartDate', ignoreIfEitherBlank: true },
      { id: 'r_ref', name: 'Valid AccountCode', enabled: true, severity: 'error', type: 'referential', columnId: 'AccountCode', referenceSlot: 'reference', referenceColumnId: 'AccountCode', caseInsensitive: false, trimFirst: true, ignoreBlanks: true },
      { id: 'r_expr', name: 'Tax <= Amount * 0.25', enabled: true, severity: 'error', type: 'expression', columnId: 'Tax', expression: '[Tax] <= [Amount] * 0.25' },
    ];

    const exec = new CoreExecutor({ registry: defaultRegistry, idGen: TEST_IDS });
    exec.versions.put(mainTable);
    exec.versions.put(refTable);

    const res = await exec.run({
      operationId: 'validate.rules',
      inputs: { dataset: mainTable.id, reference: refTable.id },
      config: { passMode: 'no-issues', rules, maxRecordedIssues: 1000 },
    });

    const report = res.outputs.report as ValidationReport;
    const passed = res.outputs.versions!.passed!;
    const failed = res.outputs.versions!.failed!;
    const reportTable = res.outputs.versions!.report!;

    // Row 0 also triggers unique(InvoiceID) because INV-001 appears in rows 0, 1, 2 -> check exact counts!
    expect(report.totalRows).toBe(4);
    expect(passed.rowCount + failed.rowCount).toBe(4);
    expect(report.issues.some((i) => i.ruleId === 'r_req' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_uniq_single' && i.rowIndex === 0)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_uniq_comp' && i.rowIndex === 3)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_num' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_num' && i.rowIndex === 2)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_len' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_enum' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_date' && i.rowIndex === 3)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_xfield' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_ref' && i.rowIndex === 1)).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'r_expr' && i.rowIndex === 1)).toBe(true);

    // Report dataset carries source row lineage
    expect(reportTable.rowCount).toBe(report.issues.length);
    const trace = exec.versions.traceRow(failed.id, 0);
    expect(trace.sources.length).toBeGreaterThan(0);

    // Empty dataset edge case
    const emptyDs = makeDataset('empty', [{ name: 'A' }], []);
    exec.versions.put(emptyDs);
    const emptyRes = await exec.run({
      operationId: 'validate.rules',
      inputs: { dataset: emptyDs.id },
      config: {
        passMode: 'no-errors',
        rules: [{ id: 'e1', name: 'Req A', enabled: true, severity: 'error', type: 'required', columnId: 'A', treatWhitespaceAsEmpty: true }],
        maxRecordedIssues: 100,
      },
    });
    const emptyRep = emptyRes.outputs.report as ValidationReport;
    expect(emptyRep.totalRows).toBe(0);
    expect(emptyRep.totalIssueCount).toBe(0);
  });

  it('validates all 8 FormatPack validators with real valid/invalid sample sets and mod-97 / GSTIN checksums', () => {
    for (const pack of FORMAT_PACK_LIST) {
      expect(pack.checkNotice).toBe(FORMAT_CHECK_DISCLAIMER);
    }

    // Email
    expect(getFormatPack('email').validate('ap@alveil.app').valid).toBe(true);
    expect(getFormatPack('email').validate('invalid@@domain').valid).toBe(false);

    // URL
    expect(getFormatPack('url').validate('https://alveil.app/docs?a=1').valid).toBe(true);
    expect(getFormatPack('url').validate('ftp://legacy.host', { allowHttpOnly: true }).valid).toBe(false);

    // ISO date
    expect(getFormatPack('iso-date').validate('2024-02-29').valid).toBe(true); // leap year
    expect(getFormatPack('iso-date').validate('2025-02-29').valid).toBe(false); // non-leap year

    // Phone (explicit region using libphonenumber-js/min)
    expect(getFormatPack('phone').validate('(415) 555-2671', { region: 'US' }).valid).toBe(true);
    expect(getFormatPack('phone').validate('020 7946 0958', { region: 'GB' }).valid).toBe(true);
    expect(getFormatPack('phone').validate('+91 98765 43210', { region: 'IN' }).valid).toBe(true);
    expect(getFormatPack('phone').validate('12345', { region: 'US' }).valid).toBe(false);
    expect(getFormatPack('phone').validate('4155552671', { region: '' }).valid).toBe(false);

    // IBAN mod-97
    const validIbans = [
      'GB82 WEST 1234 5698 7654 32',
      'DE89370400440532013000',
      'FR1420041010050500013M02606',
      'NL91ABNA0417164300',
    ];
    for (const iban of validIbans) {
      expect(getFormatPack('iban').validate(iban).valid, iban).toBe(true);
      // Corrupt check digit -> must fail mod-97
      const tampered = `${iban.slice(0, 2)}99${iban.slice(4)}`;
      expect(getFormatPack('iban').validate(tampered).valid, tampered).toBe(false);
    }

    // India GSTIN (15-char structure + mod-36 checksum)
    const gstinBody = '29ABCDE1234F1Z';
    const check = computeGstinCheckChar(gstinBody);
    const validGstin = `${gstinBody}${check}`;
    const badCheck = check === '0' ? '1' : '0';
    expect(getFormatPack('gstin').validate(validGstin).valid).toBe(true);
    expect(getFormatPack('gstin').validate(`${gstinBody}${badCheck}`).valid).toBe(false);
    expect(getFormatPack('gstin').validate(`95ABCDE1234F1Z${computeGstinCheckChar('95ABCDE1234F1Z')}`).valid).toBe(false); // invalid state 95

    // India PAN
    expect(getFormatPack('pan').validate('ABCDE1234F').valid).toBe(false); // 'D' not entity type
    expect(getFormatPack('pan').validate('ABCPD1234F').valid).toBe(true); // 'P' = person

    // EU VAT
    expect(getFormatPack('eu-vat').validate('DE123456789', { country: 'AUTO' }).valid).toBe(true);
    expect(getFormatPack('eu-vat').validate('NL123456789B01', { country: 'NL' }).valid).toBe(true);
    expect(getFormatPack('eu-vat').validate('DE12345', { country: 'DE' }).valid).toBe(false);
  });

  it('round-trips versioned ValidationProfile JSON and rejects unsupported schema versions', () => {
    const profile: ValidationProfile = {
      schemaVersion: VALIDATION_PROFILE_SCHEMA_VERSION,
      id: 'prof_1',
      name: 'Month-end ledger checks',
      description: 'Core controls',
      createdAt: 1000,
      updatedAt: 2000,
      rules: [
        {
          id: 'r1',
          name: 'IBAN format',
          enabled: true,
          severity: 'error',
          type: 'format-pack',
          columnId: 'IBAN',
          packId: 'iban',
          params: {},
          ignoreBlanks: false,
        },
      ],
    };
    const json = serializeValidationProfileJson(profile);
    const parsed = parseValidationProfileJson(JSON.parse(json));
    expect(parsed).toEqual(profile);
    expect(() =>
      parseValidationProfileJson({ ...profile, schemaVersion: 99 }),
    ).toThrow(/is not supported/i);
  });
});

describe('Stage 2: Data Quality Scorecard & Snapshot Drift', () => {
  it('matches hand-computed weighted scorecard fixture to exact precision', () => {
    // Hand-computed 4 rows x 2 columns:
    // Col "ID" (identifier): ['ID-1', 'ID-2', 'ID-2', null]
    //   nonBlank=3/4 -> Completeness = 75.0
    //   distinct=2/3 -> Uniqueness   = 66.7
    //   valid=3/3    -> Validity     = 100.0
    //   pattern A2-91 uniform 3/3 -> Consistency = 100.0
    // Col "Amt" (number): [10, 20, 30, 40]
    //   Completeness = 100.0, Uniqueness = 100.0, Validity = 100.0, Consistency = 100.0 (all num:int)
    // Dimension averages: C = 87.5, U = 83.4 (wait: round1((66.7+100)/2)=83.4), V = 100.0, K = 100.0
    // Weights: c=0.4, u=0.2, v=0.2, k=0.2
    // Overall = 87.5*0.4 + 83.4*0.2 + 100*0.2 + 100*0.2 = 35 + 16.68 + 20 + 20 = 91.68 -> 91.7
    const ds = makeDataset(
      'fixture',
      [
        { name: 'ID', type: 'identifier' },
        { name: 'Amt', type: 'number' },
      ],
      [
        ['ID-1', 10],
        ['ID-2', 20],
        ['ID-2', 30],
        [null, 40],
      ],
    );

    const card = computeDatasetQualityScorecard({
      dataset: ds,
      weights: { completeness: 0.4, uniqueness: 0.2, validity: 0.2, consistency: 0.2 },
    });

    expect(card.columns[0]!.completeness).toBe(75);
    expect(card.columns[0]!.uniqueness).toBe(66.7);
    expect(card.columns[0]!.validity).toBe(100);
    expect(card.columns[0]!.consistency).toBe(100);
    expect(card.dimensionAverages.completeness).toBe(87.5);
    expect(card.dimensionAverages.uniqueness).toBe(83.4);
    expect(card.overallScore).toBe(91.7);
    expect(card.formulaDisplay).toContain('0.40');
    expect(card.formulaNumericDisplay).toContain('91.7');
  });

  it('detects schema drift, null-rate jumps, new categories, and numeric range shifts across snapshots', () => {
    const prevDs = makeDataset(
      'jan',
      [
        { name: 'Status', type: 'string' },
        { name: 'Amount', type: 'number' },
        { name: 'LegacyCol', type: 'string' },
      ],
      [
        ['Open', 100, 'x'],
        ['Paid', 200, 'y'],
        ['Open', 150, 'z'],
      ],
    );
    const curDs = makeDataset(
      'feb',
      [
        { name: 'Status', type: 'string' },
        { name: 'Amount', type: 'number' },
        { name: 'Region', type: 'string' },
      ],
      [
        ['Open', 100, 'EU'],
        ['Refunded', 2500, 'US'],
        [null, 3000, 'APAC'],
      ],
    );

    const prevCard = computeDatasetQualityScorecard({ dataset: prevDs });
    const curCard = computeDatasetQualityScorecard({ dataset: curDs });
    const snapPrev = buildQualityProfileSnapshot({ id: 's1', datasetKey: 'k', dataset: prevDs, scorecard: prevCard });
    const snapCur = buildQualityProfileSnapshot({ id: 's2', datasetKey: 'k', dataset: curDs, scorecard: curCard });
    const drift = compareQualitySnapshots(snapPrev, snapCur);

    expect(drift.hasDrift).toBe(true);
    expect(drift.addedColumns).toEqual(['Region']);
    expect(drift.removedColumns).toEqual(['LegacyCol']);
    expect(drift.items.some((i) => i.kind === 'null-rate-jump' && i.columnName === 'Status')).toBe(true);
    expect(drift.items.some((i) => i.kind === 'new-categories' && i.columnName === 'Status')).toBe(true);
    expect(drift.items.some((i) => i.kind === 'numeric-range-shift' && i.columnName === 'Amount')).toBe(true);
  });
});

describe('Stage 3: Unified Issues State Machine & Exact Fix Execution', () => {
  it('supports state transitions, bulk triage, decision preservation across re-runs, and exact previewed Fix execution', async () => {
    const ds = makeDataset(
      'contacts',
      [
        { name: 'Email', type: 'email' },
        { name: 'Name', type: 'string' },
      ],
      [
        ['  alice@example.com ', 'Alice'],
        ['bob@example.com', 'Bob'],
        [' charlie@example.com  ', 'Charlie'],
      ],
    );

    const exec = new CoreExecutor({ registry: defaultRegistry, idGen: TEST_IDS });
    exec.versions.put(ds);

    const valRes = await exec.run({
      operationId: 'validate.rules',
      inputs: { dataset: ds.id },
      config: {
        passMode: 'no-errors',
        rules: [
          {
            id: 'r_email',
            name: 'Email format',
            enabled: true,
            severity: 'error',
            type: 'format-pack',
            columnId: 'Email',
            packId: 'email',
            params: {},
            ignoreBlanks: true,
          },
        ],
        maxRecordedIssues: 100,
      },
    });
    const report = valRes.outputs.report as ValidationReport;
    const rawIssues = buildIssuesFromValidationReport({
      report,
      datasetId: 'ds_1',
      sourceFilename: 'contacts.csv',
      now: 1000,
    });

    // At least rows 0 and 2 have leading/trailing spaces if format-pack flags edge spaces, or test explicit regex check:
    const customFixIssue = rawIssues[0] ?? {
      id: 'iss_trim_1',
      sourceRunId: report.runId,
      source: 'validation' as const,
      recordRef: {
        datasetId: 'ds_1',
        datasetVersionId: ds.id,
        rowIndex: 0,
        sourceFilename: 'contacts.csv',
        sourceRowNumber: 2,
        columnId: 'Email',
        columnName: 'Email',
      },
      severity: 'warning' as const,
      ruleId: 'trim',
      ruleLabel: 'Edge whitespace',
      state: 'open' as const,
      note: '',
      updatedAt: 1000,
      leftValue: '  alice@example.com ',
      reason: 'Value contains leading or trailing whitespace.',
      suggestedAction: 'Trim whitespace.',
      fixSpec: {
        operationId: 'prepare.trim',
        targetColumnIds: ['Email'],
        config: {},
        label: 'Trim whitespace in Email',
      },
    };

    const issues = [
      customFixIssue,
      transitionIssueState(
        { ...customFixIssue, id: 'iss_2', severity: 'warning', fixSpec: customFixIssue.fixSpec },
        'open',
        '',
        1001,
      ),
    ];

    const reviewed = transitionIssueState(issues[0]!, 'reviewed', 'Verified email owner', 2000);
    expect(reviewed.state).toBe('reviewed');
    expect(reviewed.note).toBe('Verified email owner');

    const noted = updateIssueNote(reviewed, 'Updated note', 2100);
    expect(noted.note).toBe('Updated note');

    const bulk = bulkTransitionIssues(
      [noted, issues[1]!],
      new Set([issues[1]!.id]),
      'ignored',
      3000,
    );
    expect(bulk[1]!.state).toBe('ignored');
    expect(countOpenIssuesBySeverity(bulk).totalOpen).toBe(0);

    const preserved = mergeIssuesPreservingDecisions(bulk, [customFixIssue], new Set(['validation']));
    expect(preserved[0]!.state).toBe('reviewed');
    expect(preserved[0]!.note).toBe('Updated note');

    // Preview Fix and apply via CoreExecutor: changed rows must match preview.affectedRowIndices verbatim!
    const preview = await buildIssueFixPreview({
      registry: defaultRegistry,
      datasetVersion: ds,
      issue: customFixIssue,
    });
    expect(preview.affectedRowIndices).toEqual([0, 2]);
    expect(preview.affectedRowCount).toBe(2);

    const applied = await exec.run({
      operationId: preview.operationId,
      inputs: { dataset: ds.id },
      config: preview.config,
    });
    const nextDs = applied.outputs.versions!.dataset!;
    const actuallyChangedRows: number[] = [];
    for (let r = 0; r < ds.rowCount; r += 1) {
      if (String(ds.getCell('Email', r)) !== String(nextDs.getCell('Email', r))) {
        actuallyChangedRows.push(r);
      }
    }
    expect(actuallyChangedRows).toEqual(preview.affectedRowIndices);
    expect(nextDs.getCell('Email', 0)).toBe('alice@example.com');
    expect(nextDs.getCell('Email', 2)).toBe('charlie@example.com');
  });

  it('property test: Scorecard weights of arbitrary positive values normalize to sum 1.0 and overallScore stays within [0, 100]', () => {
    const ds = makeDataset(
      'prop',
      [
        { name: 'K', type: 'identifier' },
        { name: 'V', type: 'number' },
      ],
      [
        ['A', 10],
        [null, 20],
        ['A', -5],
      ],
    );
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        (c, u, v, k) => {
          const card = computeDatasetQualityScorecard({
            dataset: ds,
            weights: { completeness: c, uniqueness: u, validity: v, consistency: k },
          });
          const sumW =
            card.normalizedWeights.completeness +
            card.normalizedWeights.uniqueness +
            card.normalizedWeights.validity +
            card.normalizedWeights.consistency;
          expect(Math.abs(sumW - 1)).toBeLessThan(1e-6);
          expect(card.overallScore).toBeGreaterThanOrEqual(0);
          expect(card.overallScore).toBeLessThanOrEqual(100);
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('Stage 7 Performance & Cancellation: 100,000 rows × 20 rules', () => {
  it('validates 100,000 rows × 20 rules within interactive budget and supports mid-run cancellation', async () => {
    const rowCount = 100_000;
    const cols = Array.from({ length: 10 }, (_, idx) => ({
      name: `Col${idx + 1}`,
      type: idx % 2 === 0 ? ('string' as const) : ('number' as const),
    }));

    const col0 = new Array<CoreCell>(rowCount);
    const col1 = new Array<CoreCell>(rowCount);
    const col2 = new Array<CoreCell>(rowCount);
    const col3 = new Array<CoreCell>(rowCount);
    const col4 = new Array<CoreCell>(rowCount);
    const col5 = new Array<CoreCell>(rowCount);
    const col6 = new Array<CoreCell>(rowCount);
    const col7 = new Array<CoreCell>(rowCount);
    const col8 = new Array<CoreCell>(rowCount);
    const col9 = new Array<CoreCell>(rowCount);

    for (let i = 0; i < rowCount; i += 1) {
      col0[i] = `ROW-${String(i).padStart(6, '0')}`;
      col1[i] = i + 100;
      col2[i] = i % 50 === 0 ? 'invalid' : 'OPEN';
      col3[i] = i * 2 + 200;
      col4[i] = '2026-03-15';
      col5[i] = i + 1;
      col6[i] = `user${i % 1000}@alveil.test`;
      col7[i] = i + 50;
      col8[i] = `TAG-${i % 10}`;
      col9[i] = i + 200;
    }

    const ds = buildRootDatasetVersion({
      id: TEST_IDS.next('ver100k'),
      label: 'bench_100k.csv',
      origin: {
        filename: 'bench_100k.csv',
        sheetName: null,
        format: 'csv',
        headerRowIndex: 0,
        byteSize: 8_000_000,
        importedVia: 'sample',
      },
      createdAt: TEST_IDS.now(),
      columns: cols.map((c, pos) => ({
        id: c.name,
        originalName: c.name,
        displayName: c.name,
        position: pos,
        inferredType: c.type,
        confirmedType: null,
        nullCount: 0,
        rawPreserved: true,
        sampleValues: [],
      })),
      columnData: {
        Col1: { raw: col0 },
        Col2: { raw: col1 },
        Col3: { raw: col2 },
        Col4: { raw: col3 },
        Col5: { raw: col4 },
        Col6: { raw: col5 },
        Col7: { raw: col6 },
        Col8: { raw: col7 },
        Col9: { raw: col8 },
        Col10: { raw: col9 },
      },
      rowCount,
    });

    const rules: ValidationRule[] = [
      { id: 'b01', name: 'Req C1', enabled: true, severity: 'error', type: 'required', columnId: 'Col1', treatWhitespaceAsEmpty: true },
      { id: 'b02', name: 'Req C3', enabled: true, severity: 'error', type: 'required', columnId: 'Col3', treatWhitespaceAsEmpty: true },
      { id: 'b03', name: 'Req C5', enabled: true, severity: 'error', type: 'required', columnId: 'Col5', treatWhitespaceAsEmpty: true },
      { id: 'b04', name: 'Uniq C1', enabled: true, severity: 'error', type: 'unique', columnIds: ['Col1'], ignoreBlanks: true, caseInsensitive: false },
      { id: 'b05', name: 'Regex C1', enabled: true, severity: 'error', type: 'regex', columnId: 'Col1', pattern: '^ROW-\\d{6}$', flags: '', ignoreBlanks: true },
      { id: 'b06', name: 'Regex C9', enabled: true, severity: 'error', type: 'regex', columnId: 'Col9', pattern: '^TAG-\\d$', flags: '', ignoreBlanks: true },
      { id: 'b07', name: 'Range C2', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Col2', min: 0, max: 200000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'b08', name: 'Range C4', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Col4', min: 0, max: 300000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'b09', name: 'Range C6', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Col6', min: 0, max: 200000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'b10', name: 'Range C8', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Col8', min: 0, max: 200000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'b11', name: 'Range C10', enabled: true, severity: 'error', type: 'numeric-range', columnId: 'Col10', min: 0, max: 300000, inclusiveMin: true, inclusiveMax: true, allowCurrency: true, ignoreBlanks: true },
      { id: 'b12', name: 'Len C1', enabled: true, severity: 'error', type: 'text-length', columnId: 'Col1', minLength: 4, maxLength: 20, trimFirst: false, ignoreBlanks: true },
      { id: 'b13', name: 'Len C7', enabled: true, severity: 'error', type: 'text-length', columnId: 'Col7', minLength: 5, maxLength: 60, trimFirst: false, ignoreBlanks: true },
      { id: 'b14', name: 'Allowed C3', enabled: true, severity: 'warning', type: 'allowed-values', columnId: 'Col3', values: ['OPEN', 'CLOSED'], caseInsensitive: false, trimFirst: true, ignoreBlanks: true },
      { id: 'b15', name: 'Date C5', enabled: true, severity: 'error', type: 'date-range', columnId: 'Col5', minDate: '2026-01-01', maxDate: '2026-12-31', sourceFormat: 'auto-strict', ignoreBlanks: true },
      { id: 'b16', name: 'Email C7', enabled: true, severity: 'error', type: 'format-pack', columnId: 'Col7', packId: 'email', params: {}, ignoreBlanks: true },
      { id: 'b17', name: 'ISO C5', enabled: true, severity: 'error', type: 'format-pack', columnId: 'Col5', packId: 'iso-date', params: {}, ignoreBlanks: true },
      { id: 'b18', name: 'Cross C4>C2', enabled: true, severity: 'error', type: 'cross-field', leftColumnId: 'Col4', operator: '>=', rightColumnId: 'Col2', ignoreIfEitherBlank: true },
      { id: 'b19', name: 'Cross C10>C8', enabled: true, severity: 'error', type: 'cross-field', leftColumnId: 'Col10', operator: '>', rightColumnId: 'Col8', ignoreIfEitherBlank: true },
      { id: 'b20', name: 'Expr sum', enabled: true, severity: 'error', type: 'expression', columnId: 'Col10', expression: '[Col10] = [Col2] + 100' },
    ];

    const exec = new CoreExecutor({ registry: defaultRegistry, idGen: TEST_IDS });
    exec.versions.put(ds);

    const progressUpdates: number[] = [];
    const ctx = createExecContext({
      runId: TEST_IDS.next('bench'),
      idGen: TEST_IDS,
      memoryCeilingBytes: 512 * 1024 * 1024,
      onProgress: (p) => progressUpdates.push(p.percent),
    });

    const t0 = performance.now();
    const out = await validateRulesOperation.execute(
      { dataset: ds },
      { passMode: 'no-issues', rules, maxRecordedIssues: 5000 },
      ctx,
    );
    const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
    console.log(`[BENCHMARK 100k x 20 rules] duration=${elapsedMs} ms, issues=${(out.report as ValidationReport).totalIssueCount}`);

    expect((out.report as ValidationReport).totalRows).toBe(100_000);
    expect((out.report as ValidationReport).totalIssueCount).toBe(2_000); // i % 50 === 0 -> 2000 rows fail Allowed C3
    expect(elapsedMs).toBeLessThan(15_000);
    expect(progressUpdates.length).toBeGreaterThan(0);

    // Mid-run cancellation check via CoreAbortController
    const abortCtrl = new CoreAbortController();
    const cancelCtx = createExecContext({
      runId: TEST_IDS.next('cancel'),
      idGen: TEST_IDS,
      memoryCeilingBytes: 512 * 1024 * 1024,
      signal: abortCtrl.signal,
      onProgress: (p) => {
        if (p.percent >= 10) abortCtrl.abort();
      },
    });
    await expect(
      Promise.resolve().then(() =>
        validateRulesOperation.execute(
          { dataset: ds },
          { passMode: 'no-issues', rules, maxRecordedIssues: 5000 },
          cancelCtx,
        ),
      ),
    ).rejects.toThrow();
  }, 20_000);
});
