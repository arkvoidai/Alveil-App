import { createExecContext } from '../../core/engine/Operation';
import type { DatasetVersion } from '../../core/model/DatasetVersion';
import { defaultIdGenerator } from '../../core/model/id';
import { reconcileMatchOperation } from '../../core/operations/reconcileOp';
import type { DatasetQualityScorecard } from '../../core/quality/scorecard';
import type { QualityDriftComparison } from '../../core/quality/snapshot';
import type { ValidationReport } from '../../core/validation/types';
import type { WorkflowDriftReport } from '../../core/workflows/runner';
import type { WorkflowDefinition } from '../../core/workflows/types';
import type { Issue } from '../../core/issues/types';
import type { ReconciliationConfig, ReconciliationRun, ReviewAnnotation } from '../reconciliation/types';
import type { PdfKeyValueRow, PdfSummaryPayload } from './pdfSummary';
import { neutralizeFormulaInjection } from './pureExporters';
import {
  buildReconciliationReportSpecs,
  buildStyledXlsxFromSpecs,
  defaultReconciliationReportOptions,
  type ReconciliationSheetSpec,
} from './pureReconciliationReport';

export type ReportTemplateId =
  | 'reconciliation'
  | 'data-quality'
  | 'change-report'
  | 'workflow-run';

export interface ReportSectionOption {
  readonly id: string;
  readonly label: string;
  readonly included: boolean;
}

export interface ChangeReportDiffCell {
  readonly keyDisplay: string;
  readonly columnName: string;
  readonly previousValue: string;
  readonly currentValue: string;
  readonly previousRow: number;
  readonly currentRow: number;
  readonly reason: string;
}

export interface ChangeReportData {
  readonly baselineLabel: string;
  readonly currentLabel: string;
  readonly keyColumnName: string;
  readonly unchangedCount: number;
  readonly modifiedRowCount: number;
  readonly modifiedCellCount: number;
  readonly addedRowCount: number;
  readonly removedRowCount: number;
  readonly run: ReconciliationRun;
  readonly modifiedCells: readonly ChangeReportDiffCell[];
  readonly addedRows: readonly { key: string; preview: string; rowNumber: number }[];
  readonly removedRows: readonly { key: string; preview: string; rowNumber: number }[];
}

export interface ReportPreviewSheetSummary {
  readonly name: string;
  readonly headers: readonly string[];
  readonly rowCount: number;
  readonly sampleRows: readonly (readonly (string | number | boolean | null | undefined)[])[];
}

export interface ReportPreviewModel {
  readonly templateId: ReportTemplateId;
  readonly title: string;
  readonly subtitle: string;
  readonly filename: string;
  readonly kpis: PdfSummaryPayload['kpis'];
  readonly barTitle: string;
  readonly barSegments: PdfSummaryPayload['barSegments'];
  readonly configurations: readonly PdfKeyValueRow[];
  readonly hashes: readonly PdfKeyValueRow[];
  readonly sheets: readonly ReportPreviewSheetSummary[];
  readonly pdfPayload: PdfSummaryPayload;
}

export const ENGINE_VERSION_LABEL = 'ALVEIL Core 1.0.0';

function safeCellDisplay(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

/**
 * Computes a structured Change Report between two versions of the same dataset
 * directly on top of the registered `reconcile.match` operation.
 */
export function buildChangeReportOnReconcileMatch(params: {
  previousVersion: DatasetVersion;
  currentVersion: DatasetVersion;
  keyColumnName?: string;
}): ChangeReportData {
  const { previousVersion, currentVersion } = params;

  const currentColNamesLower = new Map(
    currentVersion.schema.map((c) => [c.displayName.trim().toLowerCase(), c]),
  );

  const sharedCols = previousVersion.schema
    .map((prevCol) => {
      const curCol = currentColNamesLower.get(prevCol.displayName.trim().toLowerCase());
      return curCol ? { prev: prevCol, cur: curCol } : null;
    })
    .filter((pair): pair is NonNullable<typeof pair> => Boolean(pair));

  if (sharedCols.length === 0) {
    throw new Error('The two dataset versions do not share any common column names to compare.');
  }

  const chosenKeyPair =
    (params.keyColumnName
      ? sharedCols.find(
          (p) =>
            p.prev.displayName.trim().toLowerCase() ===
            params.keyColumnName!.trim().toLowerCase(),
        )
      : undefined) ?? sharedCols[0]!;

  const nonKeyPairs = sharedCols.filter((p) => p.prev.id !== chosenKeyPair.prev.id);

  const recConfig: ReconciliationConfig = {
    leftDataset: {
      datasetId: previousVersion.id as any,
      filename: previousVersion.label,
      sheetName: previousVersion.origin.sheetName,
      rowCount: previousVersion.rowCount,
      usedCleanedDataset: true,
      cleaningStepSummaries: ['Baseline version'],
    },
    rightDataset: {
      datasetId: currentVersion.id as any,
      filename: currentVersion.label,
      sheetName: currentVersion.origin.sheetName,
      rowCount: currentVersion.rowCount,
      usedCleanedDataset: true,
      cleaningStepSummaries: ['Current version'],
    },
    mappings: [
      {
        id: 'map-key-1',
        leftColumnId: chosenKeyPair.prev.id as any,
        rightColumnId: chosenKeyPair.cur.id as any,
        leftColumnName: chosenKeyPair.prev.displayName,
        rightColumnName: chosenKeyPair.cur.displayName,
        accepted: true,
      },
      ...nonKeyPairs.map((pair, idx) => ({
        id: `map-${idx + 1}`,
        leftColumnId: pair.prev.id as any,
        rightColumnId: pair.cur.id as any,
        leftColumnName: pair.prev.displayName,
        rightColumnName: pair.cur.displayName,
        accepted: true,
      })),
    ],
    keyParts: [
      {
        id: 'key-1',
        mappingId: 'map-key-1',
        leftColumnId: chosenKeyPair.prev.id as any,
        leftColumnName: chosenKeyPair.prev.displayName,
        rightColumnId: chosenKeyPair.cur.id as any,
        rightColumnName: chosenKeyPair.cur.displayName,
        normalisation: {
          trimSpaces: true,
          collapseSpaces: true,
          ignoreCapitals: false,
          removeLeadingZeros: false,
          standardizeNumbers: { enabled: false, decimalSeparator: '.', thousandsSeparator: ',' },
          standardizeDates: { enabled: false, sourceFormat: 'auto-strict' },
        },
      },
    ],
    comparisons: nonKeyPairs.map((pair, idx) => {
      const t = pair.prev.confirmedType ?? pair.prev.inferredType;
      const tCur = pair.cur.confirmedType ?? pair.cur.inferredType;
      const isNum = t === 'number' || t === 'integer' || t === 'currency';
      return {
        id: `cmp-${idx + 1}`,
        mappingId: `map-${idx + 1}`,
        leftColumnId: pair.prev.id as any,
        leftColumnName: pair.prev.displayName,
        rightColumnId: pair.cur.id as any,
        rightColumnName: pair.cur.displayName,
        leftType: t === 'unknown' ? 'text' : (t as any),
        rightType: tCur === 'unknown' ? 'text' : (tCur as any),
        looksLikeMoney: t === 'currency',
        rule: isNum ? 'number-tolerance' : 'exact',
        toleranceKind: 'absolute',
        toleranceValue: 0,
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: t === 'currency',
        dateSourceFormat: 'auto-strict',
      };
    }),
  };

  const ctx = createExecContext({
    runId: defaultIdGenerator.next('chg'),
    idGen: defaultIdGenerator,
    memoryCeilingBytes: 256 * 1024 * 1024,
  });

  const execOut = reconcileMatchOperation.execute(
    { left: previousVersion, right: currentVersion },
    { config: recConfig },
    ctx,
  ) as { report?: unknown };
  const run = execOut.report as ReconciliationRun;

  const modifiedCells: ChangeReportDiffCell[] = [];
  const addedRows: { key: string; preview: string; rowNumber: number }[] = [];
  const removedRows: { key: string; preview: string; rowNumber: number }[] = [];

  for (const res of run.results) {
    if (res.category === 'differs') {
      for (const d of res.discrepancies) {
        modifiedCells.push({
          keyDisplay: res.displayKey,
          columnName: d.columnLabel,
          previousValue: d.leftRawDisplay,
          currentValue: d.rightRawDisplay,
          previousRow: res.leftRowNumbers[0] ?? 0,
          currentRow: res.rightRowNumbers[0] ?? 0,
          reason: d.reasonText,
        });
      }
    } else if (res.category === 'only-in-B') {
      addedRows.push({
        key: res.displayKey,
        preview: res.rightValuePreview,
        rowNumber: res.rightRowNumbers[0] ?? 0,
      });
    } else if (res.category === 'only-in-A') {
      removedRows.push({
        key: res.displayKey,
        preview: res.leftValuePreview,
        rowNumber: res.leftRowNumbers[0] ?? 0,
      });
    }
  }

  return {
    baselineLabel: previousVersion.label,
    currentLabel: currentVersion.label,
    keyColumnName: chosenKeyPair.prev.displayName,
    unchangedCount: run.summary.exactMatchCount,
    modifiedRowCount: run.summary.differencePairCount,
    modifiedCellCount: modifiedCells.length,
    addedRowCount: addedRows.length,
    removedRowCount: removedRows.length,
    run,
    modifiedCells,
    addedRows,
    removedRows,
  };
}

export function getDefaultSectionsForTemplate(templateId: ReportTemplateId): ReportSectionOption[] {
  switch (templateId) {
    case 'reconciliation':
      return [
        { id: 'summary', label: 'Summary metrics', included: true },
        { id: 'matches', label: 'Matched rows', included: true },
        { id: 'differences', label: 'Differing values', included: true },
        { id: 'onlyInA', label: 'Only in File A', included: true },
        { id: 'onlyInB', label: 'Only in File B', included: true },
        { id: 'duplicates', label: 'Duplicate groups', included: true },
        { id: 'ambiguous', label: 'Needs review', included: true },
        { id: 'missingAndInvalid', label: 'Missing & invalid keys', included: true },
        { id: 'reviewNotes', label: 'Review notes & issues', included: true },
        { id: 'howThisWasMade', label: 'How this was made', included: true },
      ];
    case 'data-quality':
      return [
        { id: 'scorecard', label: 'Scorecard & formula', included: true },
        { id: 'columns', label: 'Column quality grid', included: true },
        { id: 'rules', label: 'Validation rule summary', included: true },
        { id: 'issues', label: 'Validation issues & lineage', included: true },
        { id: 'drift', label: 'Snapshot drift comparison', included: true },
        { id: 'howThisWasMade', label: 'How this was made', included: true },
      ];
    case 'change-report':
      return [
        { id: 'summary', label: 'Change summary', included: true },
        { id: 'modified', label: 'Modified cells', included: true },
        { id: 'added', label: 'Added rows', included: true },
        { id: 'removed', label: 'Removed rows', included: true },
        { id: 'howThisWasMade', label: 'How this was made', included: true },
      ];
    case 'workflow-run':
      return [
        { id: 'summary', label: 'Run summary & hashes', included: true },
        { id: 'steps', label: 'Workflow steps & configs', included: true },
        { id: 'drift', label: 'Workflow drift alerts', included: true },
        { id: 'issues', label: 'Issues summary', included: true },
        { id: 'howThisWasMade', label: 'How this was made', included: true },
      ];
  }
}

export interface ReportBuildContext {
  readonly templateId: ReportTemplateId;
  readonly filename?: string;
  readonly sections?: Readonly<Record<string, boolean>>;
  readonly workspaceName: string;
  readonly compareRun?: ReconciliationRun | null;
  readonly annotations?: Record<string, ReviewAnnotation>;
  readonly issues: readonly Issue[];
  readonly activeDatasetVersion?: DatasetVersion | null;
  readonly scorecard?: DatasetQualityScorecard | null;
  readonly validationReport?: ValidationReport | null;
  readonly qualityDrift?: QualityDriftComparison | null;
  readonly changeReport?: ChangeReportData | null;
  readonly changePreviousVersion?: DatasetVersion | null;
  readonly changeCurrentVersion?: DatasetVersion | null;
  readonly workflow?: WorkflowDefinition | null;
  readonly workflowDrift?: WorkflowDriftReport | null;
  readonly workflowOutputVersion?: DatasetVersion | null;
  readonly ledgerChainHead: string;
  readonly ledgerEntryCount: number;
  readonly inputFileHashes?: readonly { filename: string; sha256: string }[];
}

function isSecIncluded(ctx: ReportBuildContext, id: string): boolean {
  if (!ctx.sections || ctx.sections[id] === undefined) return true;
  return Boolean(ctx.sections[id]);
}

function buildHowThisWasMadeSheet(rows: [string, string | number][]): ReconciliationSheetSpec {
  return {
    name: 'How this was made',
    headers: ['Parameter', 'Value'],
    rows,
    textColumnIndices: [],
    columnWidths: [34, 82],
  };
}

export function buildReportSheetsAndPreview(ctx: ReportBuildContext): {
  specs: ReconciliationSheetSpec[];
  preview: ReportPreviewModel;
} {
  const generatedAtIso = new Date().toISOString();
  const baseFilename =
    ctx.filename?.trim() ||
    `alveil-${ctx.templateId}-${generatedAtIso.slice(0, 10)}.xlsx`;

  const inputHashRows: PdfKeyValueRow[] = (ctx.inputFileHashes ?? []).map((f) => ({
    key: `Input: ${f.filename}`,
    value: f.sha256,
  }));

  if (ctx.templateId === 'reconciliation') {
    const run = ctx.compareRun;
    if (!run) {
      throw new Error('Run a file comparison first to build a Reconciliation report.');
    }
    const baseOpts = defaultReconciliationReportOptions(run);
    const opts = {
      ...baseOpts,
      filename: baseFilename,
      sheets: {
        summary: isSecIncluded(ctx, 'summary'),
        matches: isSecIncluded(ctx, 'matches'),
        differences: isSecIncluded(ctx, 'differences'),
        onlyInA: isSecIncluded(ctx, 'onlyInA'),
        onlyInB: isSecIncluded(ctx, 'onlyInB'),
        duplicates: isSecIncluded(ctx, 'duplicates'),
        ambiguous: isSecIncluded(ctx, 'ambiguous'),
        missingAndInvalid: isSecIncluded(ctx, 'missingAndInvalid'),
        reviewNotes: isSecIncluded(ctx, 'reviewNotes'),
        howThisWasMade: isSecIncluded(ctx, 'howThisWasMade'),
      },
    };
    const specs = buildReconciliationReportSpecs(run, ctx.annotations ?? {}, opts);

    // Enrich Review notes sheet with unified issues if any reconciliation/validation notes exist
    if (opts.sheets.howThisWasMade) {
      const howSheet = specs.find((s) => s.name === 'How this was made');
      if (howSheet) {
        howSheet.rows.push(['Ledger chain head', ctx.ledgerChainHead || 'empty']);
        howSheet.rows.push(['Ledger entries recorded', ctx.ledgerEntryCount]);
        for (const ih of ctx.inputFileHashes ?? []) {
          howSheet.rows.push([`SHA-256 (${ih.filename})`, ih.sha256]);
        }
      }
    }

    const s = run.summary;
    const pdfPayload: PdfSummaryPayload = {
      title: `${run.config.leftDataset.filename} vs ${run.config.rightDataset.filename}`,
      subtitle: ctx.workspaceName,
      templateLabel: 'Reconciliation Report',
      generatedAtIso,
      engineVersion: ENGINE_VERSION_LABEL,
      kpis: [
        { label: 'File A rows', value: s.left.totalInputRows.toLocaleString(), subtext: run.config.leftDataset.filename },
        { label: 'File B rows', value: s.right.totalInputRows.toLocaleString(), subtext: run.config.rightDataset.filename },
        { label: 'Exact matches', value: s.exactMatchCount.toLocaleString(), subtext: s.explicitRateStatement },
        { label: 'Differences', value: s.differencePairCount.toLocaleString(), subtext: `${s.differenceFieldCount} differing cells` },
        { label: 'Unmatched (A + B)', value: (s.onlyInACount + s.onlyInBCount).toLocaleString(), subtext: `${s.onlyInACount} in A · ${s.onlyInBCount} in B` },
        { label: 'Needs review / invalid', value: (s.ambiguousGroupCount + s.duplicateGroupCount + s.missingOrInvalidCount).toLocaleString(), subtext: 'Duplicates, ambiguous, missing' },
      ],
      barTitle: 'Record disposition breakdown',
      barSegments: [
        { label: 'Matched', value: s.exactMatchCount, tone: 'lime' },
        { label: 'Differs', value: s.differencePairCount, tone: 'coral' },
        { label: 'Only A', value: s.onlyInACount, tone: 'amber' },
        { label: 'Only B', value: s.onlyInBCount, tone: 'teal' },
        { label: 'Review/Dup/Invalid', value: s.duplicateRowCount + s.ambiguousRowCount + s.missingOrInvalidCount, tone: 'slate' },
      ],
      configurations: [
        { key: 'Match key(s)', value: run.config.keyParts.map((k) => `${k.leftColumnName} <-> ${k.rightColumnName}`).join(', ') || '—' },
        { key: 'Compared columns', value: run.config.comparisons.map((c) => `${c.leftColumnName} (${c.rule})`).join(', ') || 'ID presence check' },
        { key: 'Denominator statement', value: s.explicitRateStatement },
        { key: 'Run ID', value: run.id },
      ],
      hashes: [
        ...inputHashRows,
        { key: 'Ledger chain head', value: ctx.ledgerChainHead || '—' },
        { key: 'Ledger entry count', value: String(ctx.ledgerEntryCount) },
      ],
    };

    return {
      specs,
      preview: toPreviewModel('reconciliation', baseFilename, specs, pdfPayload),
    };
  }

  if (ctx.templateId === 'data-quality') {
    const scorecard = ctx.scorecard;
    if (!scorecard) {
      throw new Error('Select a dataset or run Check first to build a Data Quality report.');
    }
    const specs: ReconciliationSheetSpec[] = [];
    const vr = ctx.validationReport;

    if (isSecIncluded(ctx, 'scorecard')) {
      specs.push({
        name: 'Summary',
        headers: ['Metric', 'Value', 'Notes'],
        rows: [
          ['Dataset', scorecard.datasetLabel, `${scorecard.rowCount.toLocaleString()} rows × ${scorecard.columnCount} columns`],
          ['Overall Data Quality Score', scorecard.overallScore, scorecard.formulaDisplay],
          ['Formula Calculation', scorecard.formulaNumericDisplay, 'Weights normalized automatically'],
          ['Completeness average (%)', scorecard.dimensionAverages.completeness, `Weight ${scorecard.normalizedWeights.completeness.toFixed(2)}`],
          ['Uniqueness average (%)', scorecard.dimensionAverages.uniqueness, `Weight ${scorecard.normalizedWeights.uniqueness.toFixed(2)}`],
          ['Validity average (%)', scorecard.dimensionAverages.validity, `Weight ${scorecard.normalizedWeights.validity.toFixed(2)}`],
          ['Consistency average (%)', scorecard.dimensionAverages.consistency, `Weight ${scorecard.normalizedWeights.consistency.toFixed(2)}`],
          ...(vr
            ? [
                ['Validation passed rows', vr.passedRowCount, `Mode: ${vr.passMode}`] as [string, number, string],
                ['Validation failed rows', vr.failedRowCount, `${vr.errorCount} errors · ${vr.warningCount} warnings · ${vr.infoCount} info`] as [string, number, string],
              ]
            : []),
        ],
        textColumnIndices: [],
        columnWidths: [34, 24, 68],
      });
    }

    if (isSecIncluded(ctx, 'columns')) {
      specs.push({
        name: 'Column Quality',
        headers: [
          'Column',
          'Type',
          'Non-blank',
          'Blank',
          'Distinct',
          'Completeness %',
          'Uniqueness %',
          'Validity %',
          'Validity Basis',
          'Consistency %',
          'Dominant Pattern',
          'Column Score',
        ],
        rows: scorecard.columns.map((c) => [
          c.columnName,
          c.columnType,
          c.nonBlankCount,
          c.blankCount,
          c.distinctCount,
          c.completeness,
          c.uniqueness,
          c.validity,
          c.validitySource,
          c.consistency,
          c.dominantPattern,
          c.compositeScore,
        ]),
        textColumnIndices: [10],
        columnWidths: [24, 14, 12, 10, 12, 16, 14, 12, 18, 15, 22, 14],
      });
    }

    if (isSecIncluded(ctx, 'rules') && vr) {
      specs.push({
        name: 'Rule Summary',
        headers: ['Rule', 'Type', 'Severity', 'Column(s)', 'Evaluated', 'Failed', 'Pass Rate %'],
        rows: vr.ruleSummaries.map((rs) => [
          rs.ruleName,
          rs.ruleType,
          rs.severity,
          rs.columnLabel,
          rs.evaluatedCount,
          rs.failedCount,
          rs.passRatePct,
        ]),
        textColumnIndices: [],
        columnWidths: [28, 16, 12, 24, 12, 12, 14],
      });
    }

    if (isSecIncluded(ctx, 'issues')) {
      const relevantIssues = ctx.issues.filter((i) =>
        vr ? i.sourceRunId === vr.runId || i.recordRef.datasetVersionId === scorecard.datasetVersionId : i.source === 'validation',
      );
      specs.push({
        name: 'Issues & Review',
        headers: ['Issue ID', 'Rule', 'Severity', 'State', 'Column', 'Source Row #', 'Value', 'Reason', 'Review Note'],
        rows: relevantIssues.map((iss) => [
          iss.id,
          iss.ruleLabel,
          iss.severity,
          iss.state,
          iss.recordRef.columnName,
          iss.recordRef.sourceRowNumber,
          iss.leftValue ?? '',
          iss.reason,
          iss.note,
        ]),
        textColumnIndices: [0, 6],
        columnWidths: [24, 24, 12, 12, 20, 14, 24, 48, 36],
      });
    }

    if (isSecIncluded(ctx, 'drift') && ctx.qualityDrift) {
      const d = ctx.qualityDrift;
      specs.push({
        name: 'Snapshot Drift',
        headers: ['Kind', 'Severity', 'Column', 'Message', 'Detail'],
        rows: d.items.map((it) => [it.kind, it.severity, it.columnName ?? 'Dataset', it.message, it.detail]),
        textColumnIndices: [],
        columnWidths: [20, 12, 22, 48, 52],
      });
    }

    if (isSecIncluded(ctx, 'howThisWasMade')) {
      specs.push(
        buildHowThisWasMadeSheet([
          ['Engine Version', ENGINE_VERSION_LABEL],
          ['Executed At (UTC)', generatedAtIso],
          ['Dataset Version ID', scorecard.datasetVersionId],
          ['Dataset Content Hash', ctx.activeDatasetVersion?.getContentHash() ?? '—'],
          ['Scorecard Formula', scorecard.formulaDisplay],
          ['Scorecard Evaluation', scorecard.formulaNumericDisplay],
          ['Validation Run ID', vr?.runId ?? 'No rule run executed (type conformance baseline)'],
          ['Ledger Chain Head', ctx.ledgerChainHead || '—'],
          ...(ctx.inputFileHashes ?? []).map((f): [string, string] => [`Input SHA-256 (${f.filename})`, f.sha256]),
        ]),
      );
    }

    const pdfPayload: PdfSummaryPayload = {
      title: `Data Quality · ${scorecard.datasetLabel}`,
      subtitle: ctx.workspaceName,
      templateLabel: 'Data Quality Report',
      generatedAtIso,
      engineVersion: ENGINE_VERSION_LABEL,
      kpis: [
        { label: 'Quality score', value: `${scorecard.overallScore.toFixed(1)}%`, subtext: 'Weighted composite' },
        { label: 'Completeness', value: `${scorecard.dimensionAverages.completeness.toFixed(1)}%`, subtext: `Weight ${scorecard.normalizedWeights.completeness.toFixed(2)}` },
        { label: 'Validity', value: `${scorecard.dimensionAverages.validity.toFixed(1)}%`, subtext: vr ? `${vr.ruleSummaries.length} active rules` : 'Type conformance' },
        { label: 'Consistency', value: `${scorecard.dimensionAverages.consistency.toFixed(1)}%`, subtext: `Uniqueness ${scorecard.dimensionAverages.uniqueness.toFixed(1)}%` },
        { label: 'Rows checked', value: scorecard.rowCount.toLocaleString(), subtext: `${scorecard.columnCount} columns` },
        { label: 'Issues logged', value: String(vr?.totalIssueCount ?? 0), subtext: vr ? `${vr.errorCount} errors · ${vr.warningCount} warnings` : 'Run Check for custom rules' },
      ],
      barTitle: vr ? 'Validation row pass / fail split' : 'Quality dimension weights',
      barSegments: vr
        ? [
            { label: 'Passed rows', value: vr.passedRowCount, tone: 'lime' },
            { label: 'Failed rows', value: vr.failedRowCount, tone: 'coral' },
          ]
        : [
            { label: 'Completeness', value: Math.round(scorecard.normalizedWeights.completeness * 100), tone: 'lime' },
            { label: 'Validity', value: Math.round(scorecard.normalizedWeights.validity * 100), tone: 'teal' },
            { label: 'Uniqueness', value: Math.round(scorecard.normalizedWeights.uniqueness * 100), tone: 'amber' },
            { label: 'Consistency', value: Math.round(scorecard.normalizedWeights.consistency * 100), tone: 'slate' },
          ],
      configurations: [
        { key: 'Formula', value: scorecard.formulaDisplay },
        { key: 'Evaluation', value: scorecard.formulaNumericDisplay },
        { key: 'Validation profile', value: vr?.profileName ?? 'Ad-hoc rules / column profile' },
        { key: 'Pass mode', value: vr?.passMode ?? 'no-issues' },
      ],
      hashes: [
        { key: 'Dataset content hash', value: ctx.activeDatasetVersion?.getContentHash() ?? '—' },
        ...inputHashRows,
        { key: 'Ledger chain head', value: ctx.ledgerChainHead || '—' },
      ],
    };

    return { specs, preview: toPreviewModel('data-quality', baseFilename, specs, pdfPayload) };
  }

  if (ctx.templateId === 'change-report') {
    const chg =
      ctx.changeReport ??
      (ctx.changePreviousVersion && ctx.changeCurrentVersion
        ? buildChangeReportOnReconcileMatch({
            previousVersion: ctx.changePreviousVersion,
            currentVersion: ctx.changeCurrentVersion,
          })
        : null);
    if (!chg) {
      throw new Error('Select two versions or tables to generate a Change Report.');
    }

    const specs: ReconciliationSheetSpec[] = [];
    if (isSecIncluded(ctx, 'summary')) {
      specs.push({
        name: 'Summary',
        headers: ['Metric', 'Value', 'Notes'],
        rows: [
          ['Baseline version', chg.baselineLabel, `Match key: ${chg.keyColumnName}`],
          ['Updated version', chg.currentLabel, 'Built on reconcile.match'],
          ['Unchanged records', chg.unchangedCount, 'Matched with zero cell differences'],
          ['Modified records', chg.modifiedRowCount, `${chg.modifiedCellCount} changed cell(s)`],
          ['Added records', chg.addedRowCount, 'Present only in updated version'],
          ['Removed records', chg.removedRowCount, 'Present only in baseline version'],
        ],
        textColumnIndices: [],
        columnWidths: [32, 24, 58],
      });
    }
    if (isSecIncluded(ctx, 'modified')) {
      specs.push({
        name: 'Modified Cells',
        headers: ['Key', 'Column', 'Previous Value', 'Updated Value', 'Prev Row', 'Cur Row', 'Detail'],
        rows: chg.modifiedCells.map((m) => [
          m.keyDisplay,
          m.columnName,
          m.previousValue,
          m.currentValue,
          m.previousRow,
          m.currentRow,
          m.reason,
        ]),
        textColumnIndices: [0, 2, 3],
        columnWidths: [20, 22, 24, 24, 12, 12, 48],
      });
    }
    if (isSecIncluded(ctx, 'added')) {
      specs.push({
        name: 'Added Rows',
        headers: ['Key', 'Updated Row #', 'Preview'],
        rows: chg.addedRows.map((a) => [a.key, a.rowNumber, a.preview]),
        textColumnIndices: [0],
        columnWidths: [22, 14, 62],
      });
    }
    if (isSecIncluded(ctx, 'removed')) {
      specs.push({
        name: 'Removed Rows',
        headers: ['Key', 'Baseline Row #', 'Preview'],
        rows: chg.removedRows.map((r) => [r.key, r.rowNumber, r.preview]),
        textColumnIndices: [0],
        columnWidths: [22, 14, 62],
      });
    }
    if (isSecIncluded(ctx, 'howThisWasMade')) {
      specs.push(
        buildHowThisWasMadeSheet([
          ['Engine Version', ENGINE_VERSION_LABEL],
          ['Operation', 'reconcile.match (version change diff)'],
          ['Executed At (UTC)', generatedAtIso],
          ['Baseline Version', `${chg.baselineLabel} (${ctx.changePreviousVersion?.getContentHash() ?? '—'})`],
          ['Current Version', `${chg.currentLabel} (${ctx.changeCurrentVersion?.getContentHash() ?? '—'})`],
          ['Key Column', chg.keyColumnName],
          ['Ledger Chain Head', ctx.ledgerChainHead || '—'],
        ]),
      );
    }

    const pdfPayload: PdfSummaryPayload = {
      title: `Change Report · ${chg.baselineLabel} -> ${chg.currentLabel}`,
      subtitle: ctx.workspaceName,
      templateLabel: 'Change Report',
      generatedAtIso,
      engineVersion: ENGINE_VERSION_LABEL,
      kpis: [
        { label: 'Unchanged', value: chg.unchangedCount.toLocaleString(), subtext: 'Exact match' },
        { label: 'Modified rows', value: chg.modifiedRowCount.toLocaleString(), subtext: `${chg.modifiedCellCount} cells changed` },
        { label: 'Added rows', value: chg.addedRowCount.toLocaleString(), subtext: 'Only in new version' },
        { label: 'Removed rows', value: chg.removedRowCount.toLocaleString(), subtext: 'Only in baseline' },
        { label: 'Baseline hash', value: (ctx.changePreviousVersion?.getContentHash() ?? '—').slice(0, 12), subtext: chg.baselineLabel },
        { label: 'Current hash', value: (ctx.changeCurrentVersion?.getContentHash() ?? '—').slice(0, 12), subtext: chg.currentLabel },
      ],
      barTitle: 'Version change breakdown',
      barSegments: [
        { label: 'Unchanged', value: chg.unchangedCount, tone: 'lime' },
        { label: 'Modified', value: chg.modifiedRowCount, tone: 'coral' },
        { label: 'Added', value: chg.addedRowCount, tone: 'teal' },
        { label: 'Removed', value: chg.removedRowCount, tone: 'amber' },
      ],
      configurations: [
        { key: 'Engine operation', value: 'reconcile.match' },
        { key: 'Record key column', value: chg.keyColumnName },
        { key: 'Baseline dataset', value: chg.baselineLabel },
        { key: 'Updated dataset', value: chg.currentLabel },
      ],
      hashes: [
        { key: 'Baseline content hash', value: ctx.changePreviousVersion?.getContentHash() ?? '—' },
        { key: 'Updated content hash', value: ctx.changeCurrentVersion?.getContentHash() ?? '—' },
        { key: 'Ledger chain head', value: ctx.ledgerChainHead || '—' },
      ],
    };

    return { specs, preview: toPreviewModel('change-report', baseFilename, specs, pdfPayload) };
  }

  // workflow-run template
  const wf = ctx.workflow;
  if (!wf) {
    throw new Error('Select a saved workflow to generate a Workflow Run Report.');
  }
  const specs: ReconciliationSheetSpec[] = [];

  if (isSecIncluded(ctx, 'summary')) {
    const lr = wf.lastRun;
    specs.push({
      name: 'Summary',
      headers: ['Metric', 'Value', 'Notes'],
      rows: [
        ['Workflow Name', wf.name, wf.description || '—'],
        ['Workflow ID', wf.id, `Schema v${wf.schemaVersion}`],
        ['Step count', wf.steps.length, `${wf.inputSlots.length} input slot(s)`],
        ['Last run timestamp', lr ? new Date(lr.timestamp).toISOString() : 'Not run yet', lr ? `Run ${lr.runId}` : 'Draft'],
        ['Last output rows', lr ? lr.outputRowCount : 0, lr?.outputColumns.join(', ') ?? '—'],
        ['Output content hash', ctx.workflowOutputVersion?.getContentHash() ?? lr?.outputContentHash ?? '—', 'SHA-256 dataset digest'],
        ['Ledger chain head', ctx.ledgerChainHead || '—', `${ctx.ledgerEntryCount} committed runs`],
      ],
      textColumnIndices: [],
      columnWidths: [30, 32, 60],
    });
  }

  if (isSecIncluded(ctx, 'steps')) {
    specs.push({
      name: 'Workflow Steps',
      headers: ['Step #', 'Step ID', 'Operation', 'Label', 'Inputs', 'Config JSON'],
      rows: wf.steps.map((st, idx) => [
        idx + 1,
        st.id,
        st.operationId,
        st.label,
        Object.entries(st.inputs)
          .map(([slot, ref]) =>
            ref.kind === 'input-slot'
              ? `${slot}=slot:${ref.slotId}`
              : `${slot}=${ref.stepId}.${ref.outputSlot}`,
          )
          .join(', '),
        JSON.stringify(st.config),
      ]),
      textColumnIndices: [1, 5],
      columnWidths: [10, 18, 24, 28, 30, 58],
    });
  }

  if (isSecIncluded(ctx, 'drift') && ctx.workflowDrift) {
    specs.push({
      name: 'Workflow Drift',
      headers: ['Kind', 'Severity', 'Message'],
      rows: ctx.workflowDrift.alerts.map((a) => [a.kind, a.severity, a.message]),
      textColumnIndices: [],
      columnWidths: [20, 14, 68],
    });
  }

  if (isSecIncluded(ctx, 'issues')) {
    specs.push({
      name: 'Workspace Issues',
      headers: ['Issue ID', 'Source', 'Severity', 'State', 'Column', 'Row #', 'Reason', 'Note'],
      rows: ctx.issues.map((iss) => [
        iss.id,
        iss.source,
        iss.severity,
        iss.state,
        iss.recordRef.columnName,
        iss.recordRef.sourceRowNumber,
        iss.reason,
        iss.note,
      ]),
      textColumnIndices: [0],
      columnWidths: [24, 16, 12, 12, 22, 12, 48, 36],
    });
  }

  if (isSecIncluded(ctx, 'howThisWasMade')) {
    specs.push(
      buildHowThisWasMadeSheet([
        ['Engine Version', ENGINE_VERSION_LABEL],
        ['Workflow Name', wf.name],
        ['Executed At (UTC)', generatedAtIso],
        ['Output Hash', ctx.workflowOutputVersion?.getContentHash() ?? wf.lastRun?.outputContentHash ?? '—'],
        ['Ledger Chain Head', ctx.ledgerChainHead || '—'],
        ...(ctx.inputFileHashes ?? []).map((f): [string, string] => [`Input SHA-256 (${f.filename})`, f.sha256]),
      ]),
    );
  }

  const lr = wf.lastRun;
  const totalIn = lr ? Object.values(lr.inputRowCounts).reduce((a, b) => a + b, 0) : 0;
  const pdfPayload: PdfSummaryPayload = {
    title: `Workflow · ${wf.name}`,
    subtitle: ctx.workspaceName,
    templateLabel: 'Workflow Run Report',
    generatedAtIso,
    engineVersion: ENGINE_VERSION_LABEL,
    kpis: [
      { label: 'Steps executed', value: String(wf.steps.length), subtext: `${wf.inputSlots.length} input slots` },
      { label: 'Total input rows', value: totalIn.toLocaleString(), subtext: 'Across bound slots' },
      { label: 'Output rows', value: (lr?.outputRowCount ?? 0).toLocaleString(), subtext: `${lr?.outputColumns.length ?? 0} columns` },
      { label: 'Drift alerts', value: String(ctx.workflowDrift?.alerts.length ?? 0), subtext: ctx.workflowDrift?.hasDrift ? 'Review drift' : 'Within thresholds' },
      { label: 'Open issues', value: String(ctx.issues.filter((i) => i.state === 'open').length), subtext: 'Unified inbox' },
      { label: 'Ledger entries', value: String(ctx.ledgerEntryCount), subtext: 'Hash-chained audit log' },
    ],
    barTitle: 'Workflow step composition',
    barSegments: [
      { label: 'Clean', value: wf.steps.filter((s) => s.operationId.startsWith('prepare.')).length, tone: 'lime' },
      { label: 'Check/Compare', value: wf.steps.filter((s) => s.operationId.startsWith('validate.') || s.operationId.startsWith('reconcile.')).length, tone: 'teal' },
      { label: 'Transform/Combine', value: wf.steps.filter((s) => s.operationId.startsWith('transform.') || s.operationId.startsWith('combine.')).length, tone: 'amber' },
    ],
    configurations: wf.steps.slice(0, 6).map((st, idx) => ({
      key: `Step ${idx + 1}: ${st.operationId}`,
      value: `${st.label} (${Object.keys(st.config).length} config params)`,
    })),
    hashes: [
      { key: 'Output content hash', value: ctx.workflowOutputVersion?.getContentHash() ?? lr?.outputContentHash ?? '—' },
      ...inputHashRows,
      { key: 'Ledger chain head', value: ctx.ledgerChainHead || '—' },
    ],
  };

  return { specs, preview: toPreviewModel('workflow-run', baseFilename, specs, pdfPayload) };
}

function toPreviewModel(
  templateId: ReportTemplateId,
  filename: string,
  specs: readonly ReconciliationSheetSpec[],
  pdfPayload: PdfSummaryPayload,
): ReportPreviewModel {
  return {
    templateId,
    title: pdfPayload.title,
    subtitle: pdfPayload.subtitle,
    filename,
    kpis: pdfPayload.kpis,
    barTitle: pdfPayload.barTitle,
    barSegments: pdfPayload.barSegments,
    configurations: pdfPayload.configurations,
    hashes: pdfPayload.hashes,
    sheets: specs.map((s) => ({
      name: s.name,
      headers: s.headers,
      rowCount: s.rows.length,
      sampleRows: s.rows.slice(0, 6),
    })),
    pdfPayload,
  };
}

export function buildReportXlsxBytesFromSpecs(
  specs: ReconciliationSheetSpec[],
  onProgress?: (percent: number, detail: string) => void,
  shouldAbort?: () => boolean,
): Uint8Array {
  return buildStyledXlsxFromSpecs(specs, onProgress, shouldAbort);
}

export { neutralizeFormulaInjection, safeCellDisplay };
