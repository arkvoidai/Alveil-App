import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Download,
  Eraser,
  FileCheck2,
  FileSpreadsheet,
  FolderOpen,
  FolderUp,
  GitCompare,
  HardDrive,
  History,
  Lock,
  Merge,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Workflow,
} from 'lucide-react';
import { PLANS } from '../../config/plans';
import { buildDailyActivitySeries } from '../../core/engine/RunLogSummary';
import { countOpenIssuesBySeverity } from '../../core/issues/issueBuilders';
import { computeDatasetQualityScorecard } from '../../core/quality/scorecard';
import { WORKFLOW_TEMPLATES } from '../../core/workflows/templates';
import { useAccountStore } from '../../store/accountStore';
import {
  getPlatformExecutor,
  useWorkbenchStore,
} from '../../store/workbenchStore';
import { Badge, Button, Card, toast } from '../ui';
import {
  CapsuleBarChart,
  HatchedAccountingBar,
  SegmentedCapsuleMeter,
  type AccountingBreakdownCounts,
} from './charts';

export function HomeDashboardView() {
  const workspaceName = useWorkbenchStore((s) => s.workspaceName);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const profilesByKey = useWorkbenchStore((s) => s.profilesByKey);
  const cleaningByDatasetId = useWorkbenchStore((s) => s.cleaningByDatasetId);
  const savedRecipes = useWorkbenchStore((s) => s.savedRecipes);
  const savedWorkflows = useWorkbenchStore((s) => s.savedWorkflows);
  const savedProjects = useWorkbenchStore((s) => s.savedProjects);
  const lastWorkflowRunInfo = useWorkbenchStore((s) => s.lastWorkflowRunInfo);
  const compareRuns = useWorkbenchStore((s) => s.compareRuns);
  const activeCompareRunId = useWorkbenchStore((s) => s.activeCompareRunId);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const validationReportsByDatasetId = useWorkbenchStore((s) => s.validationReportsByDatasetId);
  const qualityWeights = useWorkbenchStore((s) => s.qualityWeights);
  const qualitySnapshotsByDatasetKey = useWorkbenchStore((s) => s.qualitySnapshotsByDatasetKey);
  const issues = useWorkbenchStore((s) => s.issues);
  const resolveDatasetVersionForDataset = useWorkbenchStore((s) => s.resolveDatasetVersionForDataset);
  const runLog = useWorkbenchStore((s) => s.runLog);
  const ledgerTick = useWorkbenchStore((s) => s.ledgerTick);

  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const setSelectedWorkflowId = useWorkbenchStore((s) => s.setSelectedWorkflowId);
  const setPendingTemplateId = useWorkbenchStore((s) => s.setPendingTemplateId);
  const openWorkflowTemplate = useWorkbenchStore((s) => s.openWorkflowTemplate);
  const refreshSavedProjects = useWorkbenchStore((s) => s.refreshSavedProjects);
  const openSavedProject = useWorkbenchStore((s) => s.openSavedProject);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const clearLocalActivityLog = useWorkbenchStore((s) => s.clearLocalActivityLog);
  const undoCleaning = useWorkbenchStore((s) => s.undoCleaning);
  const activePlanId = useAccountStore((s) => s.entitlement.plan);

  useEffect(() => {
    void refreshSavedProjects();
  }, [refreshSavedProjects]);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const totalRows = useMemo(
    () => loadedDatasets.reduce((sum, ds) => sum + ds.rowCount, 0),
    [loadedDatasets],
  );

  const hasProfiles = Object.keys(profilesByKey).length > 0;
  const activeCleanDataset = useMemo(
    () =>
      loadedDatasets.find((ds) => {
        const st = cleaningByDatasetId[ds.meta.id];
        return Boolean(st && st.pointer >= 0);
      }) ?? null,
    [loadedDatasets, cleaningByDatasetId],
  );
  const hasCleaned = Boolean(activeCleanDataset);

  const latestCompare = useMemo(() => {
    if (compareRuns.length === 0) {
      return null;
    }
    return (
      compareRuns.find((r) => r.id === activeCompareRunId) ??
      compareRuns[compareRuns.length - 1] ??
      null
    );
  }, [compareRuns, activeCompareRunId]);

  const breakdownCounts: AccountingBreakdownCounts | null = useMemo(() => {
    if (!latestCompare) {
      return null;
    }
    const s = latestCompare.summary;
    return {
      matched: s.exactMatchCount,
      differs: s.differencePairCount,
      onlyA: s.onlyInACount,
      onlyB: s.onlyInBCount,
      duplicates: s.duplicateRowCount,
      ambiguous: s.ambiguousRowCount,
      missingKey: s.missingOrInvalidCount,
    };
  }, [latestCompare]);

  const ledgerEntries = useMemo(() => {
    void ledgerTick;
    return getPlatformExecutor().ledger.getTimeline().slice().reverse();
  }, [ledgerTick]);

  const activityBuckets = useMemo(
    () => buildDailyActivitySeries(runLog, 14),
    [runLog],
  );

  const openIssuesSummary = useMemo(() => countOpenIssuesBySeverity(issues), [issues]);

  const homeQualityTile = useMemo(() => {
    const targetDs =
      (activeDatasetId ? datasets[activeDatasetId] : undefined) ?? loadedDatasets[0];
    if (!targetDs) return null;
    const dsVer = resolveDatasetVersionForDataset(targetDs.meta.id);
    if (!dsVer) return null;
    const valRep = validationReportsByDatasetId[targetDs.meta.id] ?? null;
    const scorecard = computeDatasetQualityScorecard({
      dataset: dsVer,
      weights: qualityWeights,
      validationReport: valRep,
    });
    const dsKey = targetDs.meta.sourceFilename.toLowerCase();
    const snaps = qualitySnapshotsByDatasetKey[dsKey] ?? [];
    const prevSnap = snaps.length >= 2 ? snaps[snaps.length - 2] : null;
    const delta = prevSnap
      ? Number((scorecard.overallScore - prevSnap.overallScore).toFixed(1))
      : null;
    return {
      datasetName: targetDs.meta.sourceFilename,
      score: scorecard.overallScore,
      delta,
      hasValidationRun: Boolean(valRep),
    };
  }, [
    activeDatasetId,
    datasets,
    loadedDatasets,
    qualitySnapshotsByDatasetKey,
    qualityWeights,
    resolveDatasetVersionForDataset,
    validationReportsByDatasetId,
  ]);

  const handleLoadSample = () => {
    loadSampleData();
    toast('Sample files loaded', {
      description: 'Sample data. Nothing is uploaded.',
      tone: 'success',
    });
  };

  // Dynamic status copy driven strictly by live workspace state
  const statusSubtitle =
    loadedDatasets.length === 0
      ? 'Start by adding your CSV or Excel files. Nothing leaves this browser tab.'
      : latestCompare
        ? `${loadedDatasets.length} ${loadedDatasets.length === 1 ? 'file' : 'files'} in tab RAM · Latest comparison found ${latestCompare.summary.differencePairCount.toLocaleString()} differing pairs.`
        : loadedDatasets.length >= 2
          ? `${loadedDatasets.length} files (${totalRows.toLocaleString()} rows) ready to clean or compare.`
          : `${loadedDatasets[0]!.meta.sourceFilename} (${totalRows.toLocaleString()} rows) ready in Explorer or Clean.`;

  const nextAction =
    loadedDatasets.length === 0
      ? { label: 'Add your files', nav: 'import' as const }
      : !hasCleaned && loadedDatasets.length === 1
        ? { label: 'Open in Clean', nav: 'clean' as const }
        : !latestCompare && loadedDatasets.length >= 2
          ? { label: 'Compare two files', nav: 'reconcile' as const }
          : latestCompare
            ? { label: 'Review results', nav: 'results' as const }
            : { label: 'Open Explorer', nav: 'explorer' as const };

  const checklist = [
    {
      label: 'Add CSV or Excel files',
      done: loadedDatasets.length > 0,
      nav: 'import' as const,
      detail:
        loadedDatasets.length > 0
          ? `${loadedDatasets.length} loaded`
          : 'Zero files yet',
    },
    {
      label: 'Inspect or clean columns',
      done: hasCleaned || hasProfiles,
      nav: loadedDatasets.length > 0 ? ('clean' as const) : ('import' as const),
      detail: hasCleaned
        ? 'Derived version active'
        : hasProfiles
          ? 'Profiles inspected'
          : 'Optional step',
    },
    {
      label: 'Compare two tables',
      done: Boolean(latestCompare),
      nav: loadedDatasets.length >= 2 ? ('reconcile' as const) : ('import' as const),
      detail: latestCompare
        ? `${latestCompare.summary.matchedPairCount.toLocaleString()} pairs matched`
        : loadedDatasets.length >= 2
          ? 'Ready to run'
          : 'Requires 2 tables',
    },
    {
      label: 'Export verified Excel report',
      done: ledgerEntries.some((e) => e.operationId.startsWith('export.')),
      nav: latestCompare ? ('export' as const) : ('reconcile' as const),
      detail: latestCompare ? 'Includes full audit tabs' : 'Run comparison first',
    },
  ];

  const proPlan = PLANS[1]!;

  return (
    <div className="space-y-6">
      {/* Header Greeting & Real Primary Actions */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-label-subtle">Home</p>
            {loadedDatasets.some((d) => d.meta.provenance.importedVia === 'sample') && (
              <Badge tone="accent" showIcon={false}>
                Sample data. Nothing is uploaded.
              </Badge>
            )}
          </div>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)] truncate">
            {workspaceName}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            {statusSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {loadedDatasets.length === 0 && (
            <Button
              variant="secondary"
              size="md"
              shape="pill"
              leadingIcon={<Sparkles className="h-4 w-4" />}
              onClick={handleLoadSample}
            >
              Use sample data
            </Button>
          )}
          <Button
            variant="primary"
            size="md"
            shape="pill"
            trailingIcon={<ArrowRight className="h-4 w-4" />}
            chipArrow
            onClick={() => setActiveNav(nextAction.nav)}
          >
            {nextAction.label}
          </Button>
        </div>
      </div>

      {/* Top 4 KPI Strip (All real state counters, tabular numerals) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card radius="md" surface="subtle" padding="md">
          <p className="text-label-subtle">Files loaded</p>
          <p className="mt-2 font-display text-[30px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
            {loadedDatasets.length}
          </p>
          <p className="mt-2 text-[13px] text-[var(--ink-2)]">
            Stored in tab memory
          </p>
        </Card>

        <Card radius="md" surface="subtle" padding="md">
          <p className="text-label-subtle">Rows processed</p>
          <p className="mt-2 font-display text-[30px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
            {totalRows.toLocaleString()}
          </p>
          <p className="mt-2 text-[13px] text-[var(--ink-2)]">
            Columnar in-RAM store
          </p>
        </Card>

        <Card radius="md" surface="subtle" padding="md">
          <p className="text-label-subtle">Runs logged</p>
          <p className="mt-2 font-display text-[30px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
            {runLog.length}
          </p>
          <p className="mt-2 text-[13px] text-[var(--ink-2)]">
            Counts only (30 days)
          </p>
        </Card>

        <Card radius="md" surface="subtle" padding="md">
          <p className="text-label-subtle">Version snapshots</p>
          <p className="mt-2 font-display text-[30px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
            {ledgerEntries.length}
          </p>
          <p className="mt-2 text-[13px] text-[var(--ink-2)]">
            SHA-256 hash chain
          </p>
        </Card>
      </div>

      {/* Trustworthy Results Row: Data Quality Tile (with trend) + Open Issues Tile (by severity) */}
      <div className="grid auto-rows-auto gap-4 md:grid-cols-2">
        <Card radius="lg" surface="subtle" padding="lg" className="flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-label-subtle">Data quality</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                {homeQualityTile ? homeQualityTile.datasetName : 'Scorecard ready'}
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav('validate')}
            >
              Open Check
            </Button>
          </div>

          {homeQualityTile ? (
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-[36px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
                  {homeQualityTile.score.toFixed(1)}%
                </span>
                {homeQualityTile.delta !== null && (
                  <span
                    className={[
                      'font-mono text-[13px] tabular-nums',
                      homeQualityTile.delta >= 0
                        ? 'text-[var(--lime)]'
                        : 'text-[var(--cat-differs-on-dark)]',
                    ].join(' ')}
                  >
                    {homeQualityTile.delta >= 0 ? `+${homeQualityTile.delta}` : homeQualityTile.delta} vs prior snapshot
                  </span>
                )}
              </div>
              <span className="text-[12px] text-[var(--ink-2)]">
                {homeQualityTile.hasValidationRun
                  ? 'Weighted completeness, uniqueness, rule validity & consistency'
                  : 'Baseline profile · Run Check rules to measure custom validity'}
              </span>
            </div>
          ) : (
            <p className="text-[13px] text-[var(--ink-2)]">
              Add files or load sample data to inspect column completeness, uniqueness, format packs, and snapshot drift.
            </p>
          )}
        </Card>

        <Card radius="lg" surface="subtle" padding="lg" className="flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-label-subtle">Open issues by severity</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                {openIssuesSummary.totalOpen === 0
                  ? 'No open exceptions'
                  : `${openIssuesSummary.totalOpen} open or flagged`}
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              leadingIcon={<AlertCircle className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav('issues')}
            >
              Open Issues
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-[13px] tabular-nums">
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5">
              <p className="text-[11px] text-[var(--ink-3)]">Errors</p>
              <p className="mt-1 font-display text-[22px] font-semibold text-[var(--cat-differs-on-dark)]">
                {openIssuesSummary.error}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5">
              <p className="text-[11px] text-[var(--ink-3)]">Warnings</p>
              <p className="mt-1 font-display text-[22px] font-semibold text-[var(--cat-only-a-on-dark)]">
                {openIssuesSummary.warning}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5">
              <p className="text-[11px] text-[var(--ink-3)]">Info</p>
              <p className="mt-1 font-display text-[22px] font-semibold text-[var(--ink)]">
                {openIssuesSummary.info}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Main Asymmetric Bento Row: Comparison Breakdown + Guided Checklist */}
      <div className="grid auto-rows-auto gap-4 lg:grid-cols-12">
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-label-subtle">Latest comparison</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                {latestCompare
                  ? `${latestCompare.config.leftDataset.filename} vs ${latestCompare.config.rightDataset.filename}`
                  : 'No comparison run yet'}
              </h2>
            </div>
            {latestCompare && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  shape="pill"
                  onClick={() => setActiveNav('results')}
                >
                  Inspect differences
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  shape="pill"
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => setActiveNav('export')}
                >
                  Export Excel
                </Button>
              </div>
            )}
          </div>

          <div className="mt-5">
            {breakdownCounts && latestCompare ? (
              <div className="space-y-4">
                <HatchedAccountingBar
                  counts={breakdownCounts}
                  onSelectCategory={() => setActiveNav('results')}
                />
                <p className="text-[13px] text-[var(--ink-2)]">
                  {latestCompare.summary.explicitRateStatement}
                </p>
              </div>
            ) : (
              <div className="rounded-[var(--radius-card-md)] border border-dashed border-[var(--line-strong)] bg-[var(--surface)] p-6">
                <p className="text-[15px] font-medium text-[var(--ink)]">
                  {loadedDatasets.length >= 2
                    ? 'Two or more tables are ready to compare.'
                    : 'Upload or select two tables to reconcile differences.'}
                </p>
                <p className="mt-1.5 text-[14px] text-[var(--ink-2)]">
                  Matches, differences, missing IDs, duplicates, and records needing review will appear here immediately after running a comparison.
                </p>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    size="sm"
                    shape="pill"
                    onClick={() =>
                      setActiveNav(loadedDatasets.length >= 2 ? 'reconcile' : 'import')
                    }
                  >
                    {loadedDatasets.length >= 2 ? 'Compare loaded files' : 'Add your files'}
                  </Button>
                  {loadedDatasets.length === 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      onClick={handleLoadSample}
                    >
                      Use sample data
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Dynamic Continue / Guided Checklist Card */}
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-label-subtle">Continue workflow</p>
            <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums">
              {checklist.filter((c) => c.done).length}/{checklist.length} done
            </span>
          </div>
          <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
            Step-by-step path
          </h2>

          <div className="mt-4 space-y-2">
            {checklist.map((step) => (
              <button
                key={step.label}
                type="button"
                onClick={() => setActiveNav(step.nav)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-3">
                  {step.done ? (
                    <CheckCircle2
                      className="h-4.5 w-4.5 shrink-0 text-[var(--lime)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="h-4.5 w-4.5 shrink-0 text-[var(--ink-3)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-[var(--ink)]">
                      {step.label}
                    </span>
                    <span className="block truncate text-[12px] text-[var(--ink-2)]">
                      {step.detail}
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Activity Chart & Version Ledger Row */}
      <div className="grid auto-rows-auto gap-4 lg:grid-cols-12">
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-label-subtle">Local run log</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                Recent activity
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-2)]">
                <Lock className="h-3.5 w-3.5 text-[var(--lime)]" aria-hidden="true" />
                Zero content logged
              </span>
              {runLog.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    clearLocalActivityLog();
                    toast('Local activity log cleared', { tone: 'info' });
                  }}
                >
                  Clear log
                </Button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <CapsuleBarChart buckets={activityBuckets} metric="runs" />
          </div>
        </Card>

        {/* Version History / Ledger Snapshot Card */}
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-label-subtle">Immutable ledger</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                Version history
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {ledgerEntries.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  shape="pill"
                  leadingIcon={<Workflow className="h-3.5 w-3.5" />}
                  onClick={() => setActiveNav('workflows')}
                >
                  Workflows
                </Button>
              )}
              {activeCleanDataset && (
                <Button
                  variant="secondary"
                  size="sm"
                  shape="pill"
                  leadingIcon={<Undo2 className="h-3.5 w-3.5" />}
                  onClick={() => void undoCleaning(activeCleanDataset.meta.id)}
                >
                  Undo clean
                </Button>
              )}
            </div>
          </div>

          {ledgerEntries.length === 0 ? (
            <div className="mt-4 rounded-[var(--radius-control)] border border-dashed border-[var(--line)] bg-[var(--surface)] p-5 text-[14px] text-[var(--ink-2)]">
              <div className="flex items-center gap-2 font-medium text-[var(--ink)]">
                <History className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />
                No versions recorded in this tab yet
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--ink-2)]">
                Every file import, clean step, comparison, and report export commits an immutable snapshot with full row lineage.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2 max-h-[220px] overflow-y-auto pr-1">
              {ledgerEntries.slice(0, 8).map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--ink)]">
                      {entry.summary}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                      {entry.operationId} · {entry.hash.slice(0, 8)}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[12px] text-[var(--ink-2)] tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Loaded Tables Strip (if any) */}
      {loadedDatasets.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-label-subtle">
              Active tables in memory ({loadedDatasets.length})
            </p>
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav('explorer')}
            >
              Open Explorer
            </Button>
          </div>
          <div className="grid auto-rows-auto gap-3 md:grid-cols-2">
            {loadedDatasets.map((ds) => {
              const cleanState = cleaningByDatasetId[ds.meta.id];
              const cleanStepCount = cleanState ? Math.max(0, cleanState.pointer + 1) : 0;
              return (
                <Card key={ds.meta.id} radius="md" surface="subtle" padding="md">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
                        <span className="truncate text-[15px] font-medium text-[var(--ink)]">
                          {ds.meta.sourceFilename}
                        </span>
                        {cleanStepCount > 0 && (
                          <Badge tone="accent" showIcon={false}>
                            {cleanStepCount} clean {cleanStepCount === 1 ? 'step' : 'steps'}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[13px] text-[var(--ink-2)] tabular-nums">
                        {ds.meta.sheetName ? `${ds.meta.sheetName} · ` : ''}
                        {ds.rowCount.toLocaleString()} rows · {ds.meta.columns.length} columns
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      onClick={() => {
                        setActiveDatasetId(ds.meta.id);
                        setActiveNav('explorer');
                      }}
                    >
                      Explore
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Workflows & Recent Local Projects Row */}
      <div className="grid auto-rows-auto gap-4 lg:grid-cols-12">
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-label-subtle">Automation</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                Saved workflows
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                shape="pill"
                leadingIcon={<Sparkles className="h-3.5 w-3.5" />}
                onClick={() => openWorkflowTemplate(WORKFLOW_TEMPLATES[0]!.workflow.id, { loadSample: true })}
              >
                Run a template
              </Button>
              <Button
                variant="ghost"
                size="sm"
                trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
                onClick={() => setActiveNav('workflows')}
              >
                Open Workflows
              </Button>
            </div>
          </div>

          {savedWorkflows.length === 0 ? (
            <div className="rounded-[var(--radius-control)] border border-dashed border-[var(--line)] bg-[var(--surface)] p-5 text-[13px] text-[var(--ink-2)]">
              <p className="font-medium text-[var(--ink)]">No saved workflows yet</p>
              <p className="mt-1">
                Start from any of the 4 built-in templates or extract your active Ledger steps into a one-click recurring job.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {savedWorkflows.slice(0, 4).map((wf) => {
                const driftForWf =
                  lastWorkflowRunInfo?.workflowId === wf.id
                    ? lastWorkflowRunInfo.driftReport
                    : null;
                return (
                  <div
                    key={wf.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[14px] font-medium text-[var(--ink)]">
                          {wf.name}
                        </span>
                        {driftForWf?.hasDrift && (
                          <Badge tone="differs" showIcon={false}>
                            <AlertTriangle className="mr-1 h-3 w-3" />
                            Drift alert
                          </Badge>
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--ink-3)] tabular-nums">
                        {wf.steps.length} steps ·{' '}
                        {wf.lastRun
                          ? `Last run ${new Date(wf.lastRun.timestamp).toLocaleDateString()}`
                          : 'Not run yet'}
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<Play className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setSelectedWorkflowId(wf.id);
                        setPendingTemplateId(wf.id);
                        setActiveNav('workflows');
                      }}
                    >
                      Run
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-label-subtle">Local encrypted storage</p>
              <h2 className="mt-1 font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                Recent projects
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav('projects')}
            >
              Manage
            </Button>
          </div>

          {savedProjects.length === 0 ? (
            <div className="rounded-[var(--radius-control)] border border-dashed border-[var(--line)] bg-[var(--surface)] p-5 text-[13px] text-[var(--ink-2)]">
              <div className="flex items-center gap-2 font-medium text-[var(--ink)]">
                <HardDrive className="h-4 w-4 text-[var(--ink-3)]" />
                Autosave is OFF
              </div>
              <p className="mt-1">
                Explicitly save a workspace to IndexedDB (optionally AES-256 encrypted) or export a .alveil archive anytime.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {savedProjects.slice(0, 4).map((proj) => (
                <div
                  key={proj.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {proj.encrypted && (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
                      )}
                      <span className="truncate text-[14px] font-medium text-[var(--ink)]">
                        {proj.name}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--ink-3)] tabular-nums">
                      {proj.datasetCount} tables · {new Date(proj.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    shape="pill"
                    leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}
                    onClick={() => {
                      if (proj.encrypted) {
                        setActiveNav('projects');
                      } else {
                        void openSavedProject(proj.id).then(() => {
                          toast('Project loaded', { tone: 'success' });
                        });
                      }
                    }}
                  >
                    Open
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Row: Plan Allowance Meter + Single Subtle Lime Pro Callout + Quick Actions */}
      <div className="grid auto-rows-auto gap-4 lg:grid-cols-12">
        <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-8 space-y-5">
          <SegmentedCapsuleMeter
            currentPlanId={activePlanId}
            activeRows={totalRows}
            activeFiles={loadedDatasets.length}
            savedRecipesCount={savedRecipes.length}
            savedWorkflowsCount={savedWorkflows.length}
            savedProjectsCount={savedProjects.length}
          />

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 pt-2 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={() => setActiveNav('import')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <FolderUp className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
              <span className="truncate">Add files</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('combine')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <Merge className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
              <span className="truncate">Combine tables</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('transform')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
              <span className="truncate">Transform</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('clean')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <Eraser className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
              <span className="truncate">Clean table</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('reconcile')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <GitCompare className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
              <span className="truncate">Compare files</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('reports')}
              className="flex min-h-[48px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <FileCheck2 className="h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
              <span className="truncate">Report centre</span>
            </button>
          </div>
        </Card>

        {/* Single subtle lime-accented upgrade card */}
        <Card
          radius="lg"
          padding="lg"
          className="lg:col-span-4 border-[var(--lime)]/35 bg-[var(--surface-2)] flex flex-col justify-between gap-4"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--lime-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--lime)]">
                {proPlan.badge ?? 'Early access'}
              </span>
              <span className="font-mono text-[13px] text-[var(--ink-2)] tabular-nums">
                {proPlan.monthlyPriceLabel}/mo
              </span>
            </div>
            <h2 className="mt-3 font-display text-[19px] font-medium tracking-tight text-[var(--ink)]">
              ALVEIL {proPlan.name}
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-2)]">
              {proPlan.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
            <Link
              to="/pricing"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-pill)] bg-[var(--lime)] px-4 text-[13px] font-semibold text-[var(--lime-ink)] hover:brightness-95"
            >
              <span>{activePlanId === 'free' ? 'View plans' : 'Manage plan'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setActiveNav(activePlanId === 'free' ? 'reports' : 'billing')}
              className="text-[12px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              {activePlanId === 'free' ? 'Audit packs & verification' : 'Open Billing'}
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
