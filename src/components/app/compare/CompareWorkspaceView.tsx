import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  GitCompare,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { DatasetId } from '../../../engine/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import { cellToDisplayString } from '../../../engine/reconciliation/normalize';
import { suggestColumnMappings } from '../../../engine/reconciliation/suggestions';
import type {
  ColumnMappingSuggestion,
  ComparisonColumnRule,
  KeyPartConfig,
  MappedColumnPair,
  ReconciliationConfig,
} from '../../../engine/reconciliation/types';
import { SPRING_SOFT, usePrefersReducedMotion } from '../../../design/motion';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ProgressBar,
  Segmented,
  Select,
  toast,
} from '../../ui';
import { CompareRulesStep } from './CompareRulesStep';
import { FieldMappingStep } from './FieldMappingStep';
import { IdConfigStep } from './IdConfigStep';
import { ResultsDashboardView } from './ResultsDashboardView';
import {
  createDefaultComparisonRule,
  createKeyPartFromPair,
  estimateComparisonDurationLabel,
  findColumnById,
  pickDefaultIdPair,
  resolveEffectiveDataset,
  type EffectiveDatasetResolution,
} from './utils';

type StepId = 'pick' | 'map' | 'id' | 'compare' | 'review' | 'run';

const STEPS: Array<{ id: StepId; label: string }> = [
  { id: 'pick', label: 'Pick files' },
  { id: 'map', label: 'Match columns' },
  { id: 'id', label: 'Choose the ID' },
  { id: 'compare', label: 'Choose what to compare' },
  { id: 'review', label: 'Review' },
  { id: 'run', label: 'Run' },
];

function MiniFilePreview({
  title,
  resolution,
}: {
  title: string;
  resolution: EffectiveDatasetResolution;
}) {
  const { dataset, usedCleaned, cleaningStepSummaries } = resolution;
  const cols = dataset.meta.columns.slice(0, 4);
  const previewCount = Math.min(5, dataset.rowCount);

  return (
    <Card radius="md" elevation={1} surface="subtle" padding="md">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
            <p className="text-[13px] font-medium text-[var(--text-2)]">{title}</p>
            <Badge tone={usedCleaned ? 'accent' : 'neutral'} showIcon={false}>
              {usedCleaned
                ? `Cleaned (${cleaningStepSummaries.length} step${cleaningStepSummaries.length === 1 ? '' : 's'})`
                : 'Original'}
            </Badge>
          </div>
          <p className="mt-1 truncate text-[15px] font-medium text-[var(--ink)]">
            {dataset.meta.sourceFilename}
          </p>
          <p className="text-[13px] text-[var(--text-2)]">
            {dataset.meta.sheetName ? `Sheet: ${dataset.meta.sheetName} · ` : ''}
            {dataset.rowCount.toLocaleString()} rows · {dataset.meta.columns.length} columns
          </p>
        </div>
      </div>

      <div className="mt-3 scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
        <div className="scroll-fade-x-inner">
          <table className="w-full min-w-[340px] border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                {cols.map((col) => (
                  <th key={col.id} className="px-2.5 py-2 font-medium truncate max-w-[140px]">
                    {col.displayName}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewCount === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, cols.length)} className="px-3 py-4 text-center text-[var(--text-3)]">
                    This table has 0 data rows.
                  </td>
                </tr>
              ) : (
                Array.from({ length: previewCount }).map((_, rowIdx) => (
                  <tr key={rowIdx} className="border-b border-[var(--line)] last:border-b-0">
                    {cols.map((col) => {
                      const storage = dataset.columnsById[col.id];
                      const text = cellToDisplayString(
                        storage?.raw[rowIdx] ?? null,
                        storage?.displayText?.[rowIdx],
                      );
                      return (
                        <td
                          key={col.id}
                          className="px-2.5 py-1.5 font-mono text-[var(--ink)] truncate max-w-[140px]"
                        >
                          {text || '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

export function CompareWorkspaceView({
  initialTab,
  initialOpenExport = false,
}: {
  initialTab?: 'setup' | 'results';
  initialOpenExport?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();

  const datasets = useWorkbenchStore((s) => s.datasets);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const cleaningByDatasetId = useWorkbenchStore((s) => s.cleaningByDatasetId);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const leftDatasetId = useWorkbenchStore((s) => s.leftDatasetId);
  const rightDatasetId = useWorkbenchStore((s) => s.rightDatasetId);
  const setLeftDataset = useWorkbenchStore((s) => s.setLeftDataset);
  const setRightDataset = useWorkbenchStore((s) => s.setRightDataset);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const compareRuns = useWorkbenchStore((s) => s.compareRuns);
  const activeCompareRunId = useWorkbenchStore((s) => s.activeCompareRunId);
  const runCompareOperation = useWorkbenchStore((s) => s.runCompareOperation);
  const cancelCompareOperation = useWorkbenchStore((s) => s.cancelCompareOperation);
  const setActiveCompareRunId = useWorkbenchStore((s) => s.setActiveCompareRunId);
  const reviewAnnotationsByRunId = useWorkbenchStore(
    (s) => s.reviewAnnotationsByRunId,
  );
  const setReviewAnnotation = useWorkbenchStore((s) => s.setReviewAnnotation);

  const activeRun = useMemo(() => {
    if (compareRuns.length === 0) {
      return null;
    }
    return (
      compareRuns.find((r) => r.id === activeCompareRunId) ?? compareRuns[0] ?? null
    );
  }, [activeCompareRunId, compareRuns]);

  const [viewTab, setViewTab] = useState<'setup' | 'results'>(() =>
    initialTab === 'results' && activeRun ? 'results' : 'setup',
  );
  const [stepIndex, setStepIndex] = useState(0);
  const [suggestions, setSuggestions] = useState<ColumnMappingSuggestion[]>([]);
  const [mappings, setMappings] = useState<MappedColumnPair[]>([]);
  const [keyParts, setKeyParts] = useState<KeyPartConfig[]>([]);
  const [comparisons, setComparisons] = useState<ComparisonColumnRule[]>([]);

  const [running, setRunning] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [progressDetail, setProgressDetail] = useState('');
  const [runError, setRunError] = useState<{
    whatHappened: string;
    context: string;
    nextStep: string;
  } | null>(null);

  const sectionRefs = useRef<Record<StepId, HTMLDivElement | null>>({
    pick: null,
    map: null,
    id: null,
    compare: null,
    review: null,
    run: null,
  });

  useEffect(() => {
    if (initialTab === 'results' && activeRun) {
      setViewTab('results');
    } else if (initialTab === 'setup') {
      setViewTab('setup');
    }
  }, [initialTab, activeRun]);

  // Auto-select two loaded files when none picked yet
  useEffect(() => {
    if (datasetOrder.length > 0 && !leftDatasetId) {
      setLeftDataset(datasetOrder[0] ?? null);
    }
    if (datasetOrder.length > 1 && !rightDatasetId) {
      const candidate =
        datasetOrder.find((id) => id !== (leftDatasetId ?? datasetOrder[0])) ??
        datasetOrder[1] ??
        null;
      setRightDataset(candidate);
    }
  }, [datasetOrder, leftDatasetId, rightDatasetId, setLeftDataset, setRightDataset]);

  const leftResolution = useMemo(
    () => resolveEffectiveDataset(datasets, cleaningByDatasetId, leftDatasetId),
    [cleaningByDatasetId, datasets, leftDatasetId],
  );
  const rightResolution = useMemo(
    () => resolveEffectiveDataset(datasets, cleaningByDatasetId, rightDatasetId),
    [cleaningByDatasetId, datasets, rightDatasetId],
  );

  const initializeDefaultsForPair = useCallback(
    (leftDs: ColumnarDataset, rightDs: ColumnarDataset) => {
      const { suggestions: sugs, initialPairs } = suggestColumnMappings(
        leftDs,
        rightDs,
      );
      setSuggestions(sugs);
      setMappings(initialPairs);

      const defaultIdPair = pickDefaultIdPair(initialPairs, leftDs);
      const nextKeyParts = defaultIdPair ? [createKeyPartFromPair(defaultIdPair)] : [];
      setKeyParts(nextKeyParts);

      const keyIds = new Set(nextKeyParts.map((k) => k.mappingId));
      const nextComparisons: ComparisonColumnRule[] = [];
      for (const pair of initialPairs) {
        if (keyIds.has(pair.id)) {
          continue;
        }
        const lCol = findColumnById(leftDs, pair.leftColumnId);
        const rCol = findColumnById(rightDs, pair.rightColumnId);
        if (lCol && rCol) {
          nextComparisons.push(createDefaultComparisonRule(pair, lCol, rCol));
        }
      }
      setComparisons(nextComparisons);
    },
    [],
  );

  // Re-seed suggestions whenever the selected datasets or their cleaned versions change
  const pairSignature = leftResolution && rightResolution
    ? `${leftResolution.dataset.meta.id}:${leftResolution.dataset.meta.columns.map((c) => c.id).join(',')}|${rightResolution.dataset.meta.id}:${rightResolution.dataset.meta.columns.map((c) => c.id).join(',')}`
    : '';

  useEffect(() => {
    if (leftResolution && rightResolution) {
      initializeDefaultsForPair(leftResolution.dataset, rightResolution.dataset);
      setRunError(null);
    }
  }, [pairSignature, initializeDefaultsForPair]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep keyParts and comparisons synced when user edits column mappings
  const handleMappingsChange = useCallback(
    (nextMappings: MappedColumnPair[]) => {
      setMappings(nextMappings);
      const validIds = new Set(nextMappings.map((m) => m.id));

      setKeyParts((prev) => {
        const kept = prev.filter((k) => validIds.has(k.mappingId));
        if (kept.length > 0 || !leftResolution) {
          return kept;
        }
        const fallback = pickDefaultIdPair(nextMappings, leftResolution.dataset);
        return fallback ? [createKeyPartFromPair(fallback)] : [];
      });

      setComparisons((prev) => prev.filter((c) => validIds.has(c.mappingId)));
    },
    [leftResolution],
  );

  const handleKeyPartsChange = useCallback(
    (nextKeyParts: KeyPartConfig[]) => {
      setKeyParts(nextKeyParts);
      const keyMappingIds = new Set(nextKeyParts.map((k) => k.mappingId));
      setComparisons((prev) => prev.filter((c) => !keyMappingIds.has(c.mappingId)));
    },
    [],
  );

  const jumpToStep = (target: StepId) => {
    if (uiMode === 'guided') {
      const idx = STEPS.findIndex((s) => s.id === target);
      if (idx >= 0) {
        setStepIndex(idx);
      }
      return;
    }
    sectionRefs.current[target]?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const datasetSelectOptions = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is ColumnarDataset => Boolean(d))
        .map((ds) => ({
          value: ds.meta.id,
          label: `${ds.meta.sourceFilename}${ds.meta.sheetName ? ` (${ds.meta.sheetName})` : ''} · ${ds.rowCount.toLocaleString()} rows`,
        })),
    [datasetOrder, datasets],
  );

  const handleRunComparison = async () => {
    if (!leftResolution || !rightResolution) {
      setRunError({
        whatHappened: 'Two files must be selected before running a comparison.',
        context: 'File A or File B is missing.',
        nextStep: 'Pick both File A and File B above, or load the sample pair.',
      });
      return;
    }
    if (keyParts.length === 0) {
      setRunError({
        whatHappened: 'At least one ID column must be chosen to align records.',
        context: 'No ID columns selected in Choose the ID.',
        nextStep: 'Go to Choose the ID and pick one or more linked ID columns.',
      });
      return;
    }

    setRunError(null);
    setRunning(true);
    setProgressPercent(4);
    setProgressStage('preparing');
    setProgressDetail('Starting deterministic comparison worker...');

    const config: ReconciliationConfig = {
      leftDataset: {
        datasetId: leftResolution.dataset.meta.id,
        filename: leftResolution.dataset.meta.sourceFilename,
        sheetName: leftResolution.dataset.meta.sheetName,
        rowCount: leftResolution.dataset.rowCount,
        usedCleanedDataset: leftResolution.usedCleaned,
        cleaningStepSummaries: leftResolution.cleaningStepSummaries,
      },
      rightDataset: {
        datasetId: rightResolution.dataset.meta.id,
        filename: rightResolution.dataset.meta.sourceFilename,
        sheetName: rightResolution.dataset.meta.sheetName,
        rowCount: rightResolution.dataset.rowCount,
        usedCleanedDataset: rightResolution.usedCleaned,
        cleaningStepSummaries: rightResolution.cleaningStepSummaries,
      },
      mappings,
      keyParts,
      comparisons,
    };

    try {
      const completedRun = await runCompareOperation(
        {
          leftDatasetId: leftResolution.dataset.meta.id,
          rightDatasetId: rightResolution.dataset.meta.id,
          leftDataset: leftResolution.dataset,
          rightDataset: rightResolution.dataset,
          leftRowOriginIndices: leftResolution.rowOriginIndices,
          rightRowOriginIndices: rightResolution.rowOriginIndices,
          config,
        },
        (p) => {
          setProgressPercent(p.percent);
          setProgressStage(p.stage);
          setProgressDetail(p.detail);
        },
      );

      setRunning(false);
      setViewTab('results');
      setActiveNav('results');
      toast('Comparison complete', {
        description: `${completedRun.summary.exactMatchCount.toLocaleString()} matches · ${completedRun.summary.differencePairCount.toLocaleString()} differences`,
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Comparison failed.';
      setRunning(false);
      if (msg.toLowerCase().includes('cancel')) {
        toast('Comparison cancelled', {
          description: 'Previous results remain intact.',
          tone: 'info',
        });
        return;
      }
      setRunError({
        whatHappened: msg,
        context: `${leftResolution.dataset.meta.sourceFilename} vs ${rightResolution.dataset.meta.sourceFilename}`,
        nextStep:
          'Check that both selected ID columns are valid, then try running again.',
      });
    }
  };

  const handleCancelRun = () => {
    cancelCompareOperation();
    setRunning(false);
    setProgressPercent(0);
    setProgressDetail('');
  };

  // Empty state when < 2 files exist in workspace (still allow comparing a file against itself if 1 exists, or encourage loading 2nd/sample)
  if (datasetOrder.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <h1 className="text-h2 text-[var(--ink)]">Compare Two Files</h1>
          <p className="mt-1.5 max-w-[60ch] text-[15px] text-[var(--text-2)]">
            Match records across two spreadsheets by exact or normalised IDs, inspect every difference side by side, and export an audit-ready Excel report.
          </p>
        </div>

        <EmptyState
          icon={<GitCompare className="h-6 w-6 text-[var(--ink)]" />}
          title="Load two spreadsheets to compare"
          description="Add your own CSV, TSV, or Excel files, or load the synthetic 300-row sample invoice ledger and bank export."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  loadSampleData();
                  toast('Sample files loaded', {
                    description: 'Sample data. Nothing is uploaded.',
                    tone: 'success',
                  });
                }}
              >
                Load sample pair
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setActiveNav('import')}
              >
                Go to Add files
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if ((initialTab === 'results' || viewTab === 'results') && !activeRun) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <h1 className="text-h2 text-[var(--ink)]">
            {initialOpenExport ? 'Export Comparison Report' : 'Comparison Results'}
          </h1>
          <p className="mt-1.5 max-w-[60ch] text-[15px] text-[var(--text-2)]">
            Run a two-file comparison first to inspect matches, differences, duplicates, and download your Excel report.
          </p>
        </div>

        <EmptyState
          icon={<GitCompare className="h-6 w-6 text-[var(--ink)]" />}
          title="No comparison runs yet"
          description="Set up your two files, match their columns, choose the record ID, and run a local comparison."
          action={
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setViewTab('setup');
                setActiveNav('reconcile');
              }}
            >
              Set up comparison
            </Button>
          }
        />
      </div>
    );
  }

  // If Results tab is active and a run exists, render ResultsDashboardView
  if (viewTab === 'results' && activeRun) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            ariaLabel="Compare workspace screen"
            value={viewTab}
            onChange={(val) => {
              setViewTab(val);
              setActiveNav(val === 'results' ? 'results' : 'reconcile');
            }}
            options={[
              { value: 'setup', label: 'Setup' },
              { value: 'results', label: `Results (${compareRuns.length})` },
            ]}
          />
        </div>

        <ResultsDashboardView
          runs={compareRuns}
          activeRun={activeRun}
          annotationsByRunId={reviewAnnotationsByRunId}
          initialExportOpen={initialOpenExport}
          onSelectRun={(id) => setActiveCompareRunId(id)}
          onNewComparison={() => {
            setViewTab('setup');
            setStepIndex(0);
            setActiveNav('reconcile');
          }}
          onSaveAnnotation={setReviewAnnotation}
        />
      </div>
    );
  }

  const currentStep = STEPS[stepIndex] ?? STEPS[0]!;
  const progressFraction = ((stepIndex + 1) / STEPS.length) * 100;

  const canGoNext =
    (currentStep.id === 'pick' && Boolean(leftResolution && rightResolution)) ||
    (currentStep.id === 'map' && mappings.length > 0) ||
    (currentStep.id === 'id' && keyParts.length > 0) ||
    currentStep.id === 'compare' ||
    currentStep.id === 'review';

  const sameDatasetSelected =
    leftDatasetId && rightDatasetId && leftDatasetId === rightDatasetId;

  const renderPickSection = () => (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[20px] font-medium tracking-tight text-[var(--ink)]">
            Pick files to compare
          </h2>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            When you have cleaned a file in Clean, Compare automatically uses your cleaned version and keeps original row numbers intact.
          </p>
        </div>
        {datasetOrder.length < 2 && (
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Sparkles className="h-3.5 w-3.5" />}
            onClick={() => {
              loadSampleData();
              toast('Sample pair loaded', { tone: 'success' });
            }}
          >
            Load sample pair
          </Button>
        )}
      </div>

      <div className="grid auto-rows-auto gap-4 lg:grid-cols-2">
        <div className="space-y-3 min-w-0">
          <Select
            label="File A (left side)"
            value={leftDatasetId ?? ''}
            onChange={(e) => setLeftDataset(e.target.value as DatasetId)}
            options={datasetSelectOptions}
          />
          {leftResolution && (
            <MiniFilePreview title="File A" resolution={leftResolution} />
          )}
        </div>

        <div className="space-y-3 min-w-0">
          <Select
            label="File B (right side)"
            value={rightDatasetId ?? ''}
            onChange={(e) => setRightDataset(e.target.value as DatasetId)}
            options={datasetSelectOptions}
          />
          {rightResolution && (
            <MiniFilePreview title="File B" resolution={rightResolution} />
          )}
        </div>
      </div>

      {sameDatasetSelected && (
        <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/25 bg-[var(--cat-differs-bg)] px-3.5 py-2.5 text-[13px] text-[var(--cat-differs-ink)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            File A and File B currently point to the same table. You can still run a self-check, or add a second file.
          </span>
        </div>
      )}
    </div>
  );

  const renderReviewAndRunSection = (mode: 'review' | 'run' | 'combined') => (
    <div className="space-y-5">
      <div>
        <h2 className="text-[20px] font-medium tracking-tight text-[var(--ink)]">
          {mode === 'run' ? 'Run comparison' : 'Review setup'}
        </h2>
        <p className="mt-1 text-[14px] text-[var(--text-2)]">
          Confirm files, ID columns, and comparison rules before starting the local worker.
        </p>
      </div>

      {mode !== 'run' && (
        <div className="grid auto-rows-auto gap-3 md:grid-cols-2">
          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">Files</p>
                <p className="mt-1 text-[14px] font-medium text-[var(--ink)] truncate">
                  A: {leftResolution?.dataset.meta.sourceFilename ?? '—'} (
                  {leftResolution?.dataset.rowCount.toLocaleString() ?? 0} rows)
                </p>
                <p className="mt-0.5 text-[14px] font-medium text-[var(--ink)] truncate">
                  B: {rightResolution?.dataset.meta.sourceFilename ?? '—'} (
                  {rightResolution?.dataset.rowCount.toLocaleString() ?? 0} rows)
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => jumpToStep('pick')}>
                Edit
              </Button>
            </div>
          </Card>

          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">
                  Linked columns
                </p>
                <p className="mt-1 text-[14px] font-medium text-[var(--ink)]">
                  {mappings.length} column pairs connected
                </p>
                <p className="mt-0.5 text-[13px] text-[var(--text-2)] wrap-anywhere">
                  {mappings.map((m) => `${m.leftColumnName} ↔ ${m.rightColumnName}`).join(', ') || 'None'}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => jumpToStep('map')}>
                Edit
              </Button>
            </div>
          </Card>

          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">
                  Record ID
                </p>
                <p className="mt-1 text-[14px] font-medium text-[var(--ink)] wrap-anywhere">
                  {keyParts.map((k) => `${k.leftColumnName} ↔ ${k.rightColumnName}`).join(' + ') || 'None selected'}
                </p>
                <p className="mt-0.5 text-[13px] text-[var(--text-2)]">
                  {keyParts.some(
                    (k) =>
                      k.normalisation.trimSpaces ||
                      k.normalisation.collapseSpaces ||
                      k.normalisation.ignoreCapitals ||
                      k.normalisation.removeLeadingZeros ||
                      k.normalisation.standardizeNumbers.enabled ||
                      k.normalisation.standardizeDates.enabled,
                  )
                    ? 'Custom ID clean-up enabled'
                    : 'Exact matching (no ID normalisation)'}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => jumpToStep('id')}>
                Edit
              </Button>
            </div>
          </Card>

          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">
                  Columns compared
                </p>
                <p className="mt-1 text-[14px] font-medium text-[var(--ink)]">
                  {comparisons.length === 0
                    ? 'ID presence only'
                    : `${comparisons.length} column${comparisons.length === 1 ? '' : 's'} checked`}
                </p>
                <p className="mt-0.5 text-[13px] text-[var(--text-2)] wrap-anywhere">
                  {comparisons
                    .map(
                      (c) =>
                        `${c.leftColumnName} (${c.rule === 'number-tolerance' ? `${c.toleranceKind} ±${c.toleranceValue}` : c.rule})`,
                    )
                    .join(', ') || 'No extra value columns selected'}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => jumpToStep('compare')}>
                Edit
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Run Box with Estimated Time, Progress & Cancel */}
      {(mode === 'run' || mode === 'combined') && (
        <Card radius="md" elevation={1} surface="subtle" padding="lg">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[16px] font-medium text-[var(--ink)]">
                Ready to run in local worker
              </p>
              <p className="mt-1 text-[14px] text-[var(--text-2)]">
                Estimated time:{' '}
                <strong className="font-medium text-[var(--ink)]">
                  {leftResolution && rightResolution
                    ? estimateComparisonDurationLabel(
                        leftResolution.dataset.rowCount,
                        rightResolution.dataset.rowCount,
                      )
                    : '—'}
                </strong>
                . Every input row is accounted for with zero silent drops.
              </p>
            </div>

            {!running ? (
              <Button
                variant="primary"
                size="lg"
                disabled={!leftResolution || !rightResolution || keyParts.length === 0}
                leadingIcon={<Play className="h-4 w-4" />}
                onClick={handleRunComparison}
              >
                Run comparison
              </Button>
            ) : (
              <Button
                variant="quiet-danger"
                size="md"
                leadingIcon={<XCircle className="h-4 w-4" />}
                onClick={handleCancelRun}
              >
                Cancel run
              </Button>
            )}
          </div>

          {running && (
            <div className="mt-4 space-y-2 border-t border-[var(--line)] pt-4">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-medium text-[var(--ink)]">
                  {progressDetail || `Running (${progressStage})...`}
                </span>
                <span className="font-mono text-[var(--text-2)] tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <ProgressBar value={progressPercent} label="Comparison progress" />
            </div>
          )}

          {runError && (
            <div
              role="alert"
              className="mt-4 space-y-1.5 rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/30 bg-[var(--cat-only-a-bg)] p-4 text-[13px] text-[var(--cat-only-a-ink)]"
            >
              <p className="font-semibold">{runError.whatHappened}</p>
              <p>Context: {runError.context}</p>
              <p>Source files in browser memory and on disk remain unchanged.</p>
              <p className="font-medium">Next step: {runError.nextStep}</p>
            </div>
          )}
        </Card>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header + Setup/Results Switch */}
      <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-h2 text-[var(--ink)]">Compare Two Files</h1>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Deterministic local reconciliation. Every record is accounted for.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeRun && (
            <Segmented
              ariaLabel="Compare workspace screen"
              value={viewTab}
              onChange={(val) => {
                setViewTab(val);
                setActiveNav(val === 'results' ? 'results' : 'reconcile');
              }}
              options={[
                { value: 'setup', label: 'Setup' },
                { value: 'results', label: `Results (${compareRuns.length})` },
              ]}
            />
          )}
        </div>
      </div>

      {uiMode === 'guided' ? (
        <div className="space-y-5">
          {/* Guided Word Stepper + Slim Lime Progress Line (No numbered labels) */}
          <Card radius="md" elevation={1} padding="sm">
            {/* Desktop Stepper Words */}
            <div className="hidden md:flex items-center justify-between gap-2 px-2 pb-2.5">
              {STEPS.map((st, idx) => {
                const isActive = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      if (idx <= stepIndex || canGoNext) {
                        setStepIndex(idx);
                      }
                    }}
                    className={[
                      'min-h-[40px] flex items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                      isActive
                        ? 'bg-[var(--ink)] text-[var(--paper)]'
                        : isDone
                          ? 'text-[var(--ink)] hover:bg-[var(--paper-2)]'
                          : 'text-[var(--text-3)] hover:text-[var(--ink)]',
                    ].join(' ')}
                  >
                    {isDone && (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0 text-[var(--lime-deep)]"
                        aria-hidden="true"
                      />
                    )}
                    <span>{st.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Mobile Compact Header Bar */}
            <div className="flex md:hidden items-center justify-between gap-2 pb-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={stepIndex === 0}
                leadingIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                Back
              </Button>
              <span className="text-[14px] font-medium text-[var(--ink)] truncate">
                {currentStep.label}
              </span>
              <span className="font-mono text-[12px] text-[var(--text-2)] tabular-nums px-2">
                {stepIndex + 1}/{STEPS.length}
              </span>
            </div>

            {/* Slim Lime Progress Line */}
            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--paper-2)]">
              <motion.div
                className="h-full bg-[var(--lime)]"
                initial={false}
                animate={{ width: `${progressFraction}%` }}
                transition={reducedMotion ? { duration: 0 } : SPRING_SOFT}
              />
            </div>
          </Card>

          {/* Active Step Body */}
          {currentStep.id === 'pick' && renderPickSection()}

          {currentStep.id === 'map' && leftResolution && rightResolution && (
            <FieldMappingStep
              leftDataset={leftResolution.dataset}
              rightDataset={rightResolution.dataset}
              suggestions={suggestions}
              mappings={mappings}
              advancedMode={false}
              onChangeMappings={handleMappingsChange}
              onResetSuggestions={() =>
                initializeDefaultsForPair(
                  leftResolution.dataset,
                  rightResolution.dataset,
                )
              }
            />
          )}

          {currentStep.id === 'id' && leftResolution && rightResolution && (
            <IdConfigStep
              leftDataset={leftResolution.dataset}
              rightDataset={rightResolution.dataset}
              mappings={mappings}
              keyParts={keyParts}
              advancedMode={false}
              onChangeKeyParts={handleKeyPartsChange}
            />
          )}

          {currentStep.id === 'compare' && leftResolution && rightResolution && (
            <CompareRulesStep
              leftDataset={leftResolution.dataset}
              rightDataset={rightResolution.dataset}
              mappings={mappings}
              keyParts={keyParts}
              comparisons={comparisons}
              advancedMode={false}
              onChangeComparisons={setComparisons}
            />
          )}

          {currentStep.id === 'review' && renderReviewAndRunSection('review')}
          {currentStep.id === 'run' && renderReviewAndRunSection('run')}

          {/* Guided Step Navigation Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
            <Button
              variant="secondary"
              size="md"
              disabled={stepIndex === 0}
              leadingIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            >
              Previous step
            </Button>

            {currentStep.id !== 'run' && (
              <Button
                variant="primary"
                size="md"
                disabled={!canGoNext}
                trailingIcon={<ArrowRight className="h-4 w-4" />}
                onClick={() =>
                  setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))
                }
              >
                {currentStep.id === 'review' ? 'Continue to Run' : 'Next step'}
              </Button>
            )}
          </div>
        </div>
      ) : (
        /* Advanced Mode: Single Scrollable Page with Jump Links */
        <div className="space-y-8">
          <div className="flex flex-wrap gap-2">
            {STEPS.map((st) => (
              <Button
                key={st.id}
                variant="secondary"
                size="sm"
                onClick={() => jumpToStep(st.id)}
              >
                {st.label}
              </Button>
            ))}
          </div>

          <div
            ref={(el) => {
              sectionRefs.current.pick = el;
            }}
          >
            {renderPickSection()}
          </div>

          {leftResolution && rightResolution && (
            <>
              <div
                ref={(el) => {
                  sectionRefs.current.map = el;
                }}
              >
                <FieldMappingStep
                  leftDataset={leftResolution.dataset}
                  rightDataset={rightResolution.dataset}
                  suggestions={suggestions}
                  mappings={mappings}
                  advancedMode
                  onChangeMappings={handleMappingsChange}
                  onResetSuggestions={() =>
                    initializeDefaultsForPair(
                      leftResolution.dataset,
                      rightResolution.dataset,
                    )
                  }
                />
              </div>

              <div
                ref={(el) => {
                  sectionRefs.current.id = el;
                }}
              >
                <IdConfigStep
                  leftDataset={leftResolution.dataset}
                  rightDataset={rightResolution.dataset}
                  mappings={mappings}
                  keyParts={keyParts}
                  advancedMode
                  onChangeKeyParts={handleKeyPartsChange}
                />
              </div>

              <div
                ref={(el) => {
                  sectionRefs.current.compare = el;
                }}
              >
                <CompareRulesStep
                  leftDataset={leftResolution.dataset}
                  rightDataset={rightResolution.dataset}
                  mappings={mappings}
                  keyParts={keyParts}
                  comparisons={comparisons}
                  advancedMode
                  onChangeComparisons={setComparisons}
                />
              </div>
            </>
          )}

          <div
            ref={(el) => {
              sectionRefs.current.review = el;
              sectionRefs.current.run = el;
            }}
          >
            {renderReviewAndRunSection('combined')}
          </div>
        </div>
      )}
    </div>
  );
}
