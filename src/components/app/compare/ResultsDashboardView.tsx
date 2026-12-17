import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Flag,
  Plus,
  Search,
} from 'lucide-react';
import type { ReconciliationCategory } from '../../../engine/types';
import type {
  ReconciliationResultRow,
  ReconciliationRun,
  ReviewAnnotation,
  SideAccountingSummary,
} from '../../../engine/reconciliation/types';
import { SPRING_SOFT, usePrefersReducedMotion } from '../../../design/motion';
import { CountUp } from '../../motion';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Segmented,
  Select,
} from '../../ui';
import { CATEGORY_META, CATEGORY_ORDER } from './utils';
import { ResultInspector } from './ResultInspector';
import { ExportReportDialog } from './ExportReportDialog';

export interface ResultsDashboardViewProps {
  runs: ReconciliationRun[];
  activeRun: ReconciliationRun;
  annotationsByRunId: Record<string, Record<string, ReviewAnnotation>>;
  initialExportOpen?: boolean;
  onSelectRun: (runId: string) => void;
  onNewComparison: () => void;
  onSaveAnnotation: (
    runId: string,
    resultId: string,
    annotation: ReviewAnnotation,
  ) => void;
}

type CategoryFilter = 'all' | ReconciliationCategory;
type ReviewFilter = 'all' | 'unreviewed' | 'reviewed' | 'flagged';
type SortField = 'category' | 'id' | 'rowA' | 'rowB';

function getCategoryCountForRun(
  run: ReconciliationRun,
  cat: ReconciliationCategory,
): number {
  switch (cat) {
    case 'match':
      return run.summary.exactMatchCount;
    case 'differs':
      return run.summary.differencePairCount;
    case 'only-in-A':
      return run.summary.onlyInACount;
    case 'only-in-B':
      return run.summary.onlyInBCount;
    case 'duplicate':
      return run.summary.duplicateGroupCount;
    case 'ambiguous':
      return run.summary.ambiguousGroupCount;
    case 'missing-key':
      return run.summary.missingOrInvalidCount;
  }
}

function AccountingStackedBar({
  label,
  filename,
  summary,
}: {
  label: string;
  filename: string;
  summary: SideAccountingSummary;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const total = Math.max(1, summary.totalInputRows);

  const segments: Array<{
    key: ReconciliationCategory;
    count: number;
    label: string;
    bgVar: string;
    hatchClass: string;
  }> = [
    {
      key: 'match',
      count: summary.matches,
      label: 'Matches',
      bgVar: CATEGORY_META.match.barBgVar,
      hatchClass: CATEGORY_META.match.hatchClass,
    },
    {
      key: 'differs',
      count: summary.different,
      label: 'Different',
      bgVar: CATEGORY_META.differs.barBgVar,
      hatchClass: CATEGORY_META.differs.hatchClass,
    },
    {
      key: summary.onlyInSide > 0 ? 'only-in-A' : 'only-in-B',
      count: summary.onlyInSide,
      label: label.includes('A') ? 'Only in file A' : 'Only in file B',
      bgVar: label.includes('A')
        ? CATEGORY_META['only-in-A'].barBgVar
        : CATEGORY_META['only-in-B'].barBgVar,
      hatchClass: label.includes('A')
        ? CATEGORY_META['only-in-A'].hatchClass
        : CATEGORY_META['only-in-B'].hatchClass,
    },
    {
      key: 'duplicate',
      count: summary.duplicates,
      label: 'Duplicates',
      bgVar: CATEGORY_META.duplicate.barBgVar,
      hatchClass: CATEGORY_META.duplicate.hatchClass,
    },
    {
      key: 'ambiguous',
      count: summary.ambiguous,
      label: 'Needs review',
      bgVar: CATEGORY_META.ambiguous.barBgVar,
      hatchClass: CATEGORY_META.ambiguous.hatchClass,
    },
    {
      key: 'missing-key',
      count: summary.missingKey + summary.invalidKey,
      label: 'Missing ID',
      bgVar: CATEGORY_META['missing-key'].barBgVar,
      hatchClass: CATEGORY_META['missing-key'].hatchClass,
    },
  ];

  const accountSum = segments.reduce((acc, s) => acc + s.count, 0);

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[14px] font-medium text-[var(--ink)]">
            {label}
          </span>
          <span className="ml-2 truncate text-[13px] text-[var(--text-2)]">
            {filename}
          </span>
        </div>
        <span className="font-mono text-[12px] text-[var(--text-2)] tabular-nums">
          {accountSum.toLocaleString()} / {summary.totalInputRows.toLocaleString()} rows accounted for
        </span>
      </div>

      <div
        role="img"
        aria-label={`${label} breakdown across ${summary.totalInputRows} rows`}
        className="flex h-4 w-full overflow-hidden rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)]"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) {
            return null;
          }
          const pct = (seg.count / total) * 100;
          return (
            <motion.div
              key={`${seg.label}-${seg.key}`}
              title={`${seg.label}: ${seg.count.toLocaleString()} rows (${pct.toFixed(1)}%)`}
              initial={reducedMotion ? false : { width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={reducedMotion ? { duration: 0 } : SPRING_SOFT}
              className={`h-full border-r border-[var(--white)] last:border-r-0 ${seg.hatchClass}`}
              style={{ backgroundColor: seg.bgVar }}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--text-2)]">
        {segments
          .filter((s) => s.count > 0)
          .map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 tabular-nums">
              <span
                aria-hidden="true"
                className={`inline-block h-2.5 w-2.5 rounded-full border border-[var(--ink)]/20 ${s.hatchClass}`}
              />
              <span>
                {s.label}: <strong className="font-medium text-[var(--ink)]">{s.count.toLocaleString()}</strong>
              </span>
            </span>
          ))}
      </div>
    </div>
  );
}

export function ResultsDashboardView({
  runs,
  activeRun,
  annotationsByRunId,
  initialExportOpen = false,
  onSelectRun,
  onNewComparison,
  onSaveAnnotation,
}: ResultsDashboardViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('category');
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(initialExportOpen);

  const tableScrollRef = useRef<HTMLDivElement | null>(null);

  const runAnnotations = annotationsByRunId[activeRun.id] ?? {};

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const orderRank = new Map<ReconciliationCategory, number>(
      CATEGORY_ORDER.map((cat, idx) => [cat, idx]),
    );

    const list = activeRun.results.filter((row) => {
      if (categoryFilter !== 'all' && row.category !== categoryFilter) {
        return false;
      }
      const annState = runAnnotations[row.id]?.state ?? 'unreviewed';
      if (reviewFilter !== 'all' && annState !== reviewFilter) {
        return false;
      }
      if (q) {
        const hay = `${row.displayKey} ${row.primaryColumnLabel} ${row.leftValuePreview} ${row.rightValuePreview} ${row.reasonText}`.toLowerCase();
        if (!hay.includes(q)) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'id') {
        return a.displayKey.localeCompare(b.displayKey);
      }
      if (sortBy === 'rowA') {
        return (a.leftRowNumbers[0] ?? Number.MAX_SAFE_INTEGER) - (b.leftRowNumbers[0] ?? Number.MAX_SAFE_INTEGER);
      }
      if (sortBy === 'rowB') {
        return (a.rightRowNumbers[0] ?? Number.MAX_SAFE_INTEGER) - (b.rightRowNumbers[0] ?? Number.MAX_SAFE_INTEGER);
      }
      const ra = orderRank.get(a.category) ?? 99;
      const rb = orderRank.get(b.category) ?? 99;
      if (ra !== rb) {
        return ra - rb;
      }
      return (a.leftRowNumbers[0] ?? a.rightRowNumbers[0] ?? 0) - (b.leftRowNumbers[0] ?? b.rightRowNumbers[0] ?? 0);
    });

    return sorted;
  }, [activeRun.results, categoryFilter, reviewFilter, runAnnotations, searchQuery, sortBy]);

  const rowVirtualizer = useVirtualizer({
    count: filteredResults.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => 56,
    overscan: 12,
  });

  const inspectedIndex = useMemo(
    () => (inspectedId ? filteredResults.findIndex((r) => r.id === inspectedId) : -1),
    [filteredResults, inspectedId],
  );

  const inspectedRow: ReconciliationResultRow | null =
    inspectedIndex >= 0 ? filteredResults[inspectedIndex] ?? null : null;

  const handleStepInspector = (delta: -1 | 1) => {
    if (inspectedIndex < 0) {
      return;
    }
    const nextIdx = inspectedIndex + delta;
    const nextRow = filteredResults[nextIdx];
    if (nextRow) {
      setInspectedId(nextRow.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-h2 text-[var(--ink)]">Comparison Results</h1>
          <p className="mt-1.5 max-w-[68ch] text-[14px] text-[var(--text-2)]">
            {activeRun.summary.explicitRateStatement}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {runs.length > 1 && (
            <div className="min-w-[210px]">
              <Select
                aria-label="Select completed comparison run"
                value={activeRun.id}
                onChange={(e) => {
                  setInspectedId(null);
                  onSelectRun(e.target.value);
                }}
                options={runs.map((r, idx) => ({
                  value: r.id,
                  label: `Run ${runs.length - idx} · ${new Date(r.completedAt).toLocaleTimeString()} (${r.summary.matchedPairCount} matched)`,
                }))}
              />
            </div>
          )}

          <Button
            variant="secondary"
            size="md"
            leadingIcon={<Plus className="h-4 w-4" />}
            onClick={onNewComparison}
          >
            New comparison
          </Button>

          <Button
            variant="primary"
            size="md"
            leadingIcon={<Download className="h-4 w-4" />}
            onClick={() => setExportOpen(true)}
          >
            Export report
          </Button>
        </div>
      </div>

      {/* 7 Stat Tiles (Colour + Hatch + CountUp, Auto-Height) */}
      <div className="grid auto-rows-auto gap-3 grid-cols-2 sm:grid-cols-4 xl:grid-cols-7">
        {CATEGORY_ORDER.map((cat) => {
          const meta = CATEGORY_META[cat];
          const count = getCategoryCountForRun(activeRun, cat);
          const selected = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(selected ? 'all' : cat)}
              aria-pressed={selected}
              className={[
                'min-w-0 rounded-[var(--radius-card-md)] border p-3.5 text-left transition-all cursor-pointer',
                selected
                  ? 'border-[var(--ink)] bg-[var(--white)] shadow-[var(--shadow-2)]'
                  : 'border-[var(--line)] bg-[var(--white)] hover:border-[var(--line-strong)]',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  aria-hidden="true"
                  className={`inline-block h-3 w-5 rounded-[6px] border border-[var(--ink)]/15 ${meta.hatchClass}`}
                />
                {selected && (
                  <span className="font-mono text-[11px] font-medium text-[var(--ink)]">
                    Filtered
                  </span>
                )}
              </div>
              <p className="mt-2.5 font-display text-[26px] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
                <CountUp value={count} />
              </p>
              <p className="mt-0.5 text-[14px] font-medium text-[var(--ink)]">
                {meta.label}
              </p>
              <p className="mt-1 text-[12px] leading-snug text-[var(--text-2)]">
                {meta.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Stacked Full-Row Accounting Bars */}
      <Card radius="md" elevation={1} padding="md">
        <div className="grid auto-rows-auto gap-5 lg:grid-cols-2">
          <AccountingStackedBar
            label="File A"
            filename={activeRun.config.leftDataset.filename}
            summary={activeRun.summary.left}
          />
          <AccountingStackedBar
            label="File B"
            filename={activeRun.config.rightDataset.filename}
            summary={activeRun.summary.right}
          />
        </div>
      </Card>

      {/* Filter, Search, and Sort Toolbar */}
      <Card radius="md" elevation={1} padding="md">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              ariaLabel="Filter results by category"
              value={categoryFilter}
              onChange={(val) => setCategoryFilter(val)}
              wrap
              options={[
                { value: 'all', label: `All (${activeRun.results.length})` },
                ...CATEGORY_ORDER.map((cat) => ({
                  value: cat,
                  label: `${CATEGORY_META[cat].label} (${getCategoryCountForRun(activeRun, cat)})`,
                })),
              ]}
            />
          </div>

          <div className="grid auto-rows-auto gap-3 sm:grid-cols-[minmax(0,1fr)_190px_190px]">
            <Input
              aria-label="Search comparison results"
              placeholder="Search ID, column name, value, or reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leadingIcon={<Search className="h-4 w-4" />}
            />

            <Select
              aria-label="Filter by review status"
              value={reviewFilter}
              onChange={(e) => setReviewFilter(e.target.value as ReviewFilter)}
              options={[
                { value: 'all', label: 'Review: All rows' },
                { value: 'unreviewed', label: 'Review: Unreviewed' },
                { value: 'reviewed', label: 'Review: Reviewed' },
                { value: 'flagged', label: 'Review: Flagged' },
              ]}
            />

            <Select
              aria-label="Sort results"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortField)}
              options={[
                { value: 'category', label: 'Sort: Outcome' },
                { value: 'id', label: 'Sort: ID' },
                { value: 'rowA', label: 'Sort: File A row' },
                { value: 'rowB', label: 'Sort: File B row' },
              ]}
            />
          </div>
        </div>
      </Card>

      {/* Virtualized Results Table */}
      {filteredResults.length === 0 ? (
        <EmptyState
          title="No rows match your current filter"
          description="Clear the search text or choose All categories to view every comparison result."
          action={
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setCategoryFilter('all');
                setReviewFilter('all');
                setSearchQuery('');
              }}
            >
              Show all results
            </Button>
          }
        />
      ) : (
        <Card radius="md" elevation={1} padding="none" className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--paper-2)] px-4 py-2.5 text-[13px] text-[var(--text-2)]">
            <span>
              Showing <strong className="font-medium text-[var(--ink)]">{filteredResults.length.toLocaleString()}</strong> results
            </span>
            <span>Click any row to inspect side-by-side</span>
          </div>

          <div className="scroll-fade-x">
            <div
              ref={tableScrollRef}
              className="scroll-fade-x-inner max-h-[540px] overflow-y-auto"
            >
              {/* Sticky Column Headers on md+ */}
              <div className="hidden md:grid min-w-[780px] sticky top-0 z-10 grid-cols-[150px_170px_150px_minmax(0,1fr)_minmax(0,1fr)_120px] gap-3 border-b border-[var(--line)] bg-[var(--white)] px-4 py-2.5 text-[12px] font-medium text-[var(--text-2)]">
                <span>Outcome</span>
                <span>ID</span>
                <span>Column</span>
                <span>File A value</span>
                <span>File B value</span>
                <span className="text-right">Rows</span>
              </div>

              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const row = filteredResults[vRow.index]!;
                  const meta = CATEGORY_META[row.category];
                  const ann = runAnnotations[row.id];
                  const isInspected = inspectedId === row.id;

                  return (
                    <div
                      key={row.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vRow.start}px)`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setInspectedId(row.id)}
                        className={[
                          'w-full text-left border-b border-[var(--line)] px-4 py-2.5 transition-colors cursor-pointer min-h-[56px]',
                          isInspected
                            ? 'bg-[var(--lime-soft)]'
                            : 'bg-[var(--white)] hover:bg-[var(--row-hover)]',
                        ].join(' ')}
                      >
                        {/* Desktop Row Grid */}
                        <div className="hidden md:grid min-w-[780px] grid-cols-[150px_170px_150px_minmax(0,1fr)_minmax(0,1fr)_120px] items-center gap-3">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Badge tone={meta.badgeTone} hatched>
                              {meta.label}
                            </Badge>
                            {ann?.state === 'reviewed' && (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-[var(--cat-match-ink)]"
                                aria-label="Reviewed"
                              />
                            )}
                            {ann?.state === 'flagged' && (
                              <Flag
                                className="h-3.5 w-3.5 shrink-0 text-[var(--cat-differs-ink)]"
                                aria-label="Flagged"
                              />
                            )}
                          </div>

                          <span className="truncate font-mono text-[13px] font-medium text-[var(--ink)]">
                            {row.displayKey}
                          </span>

                          <span className="truncate text-[13px] text-[var(--text-2)]">
                            {row.primaryColumnLabel}
                          </span>

                          <span className="truncate font-mono text-[13px] text-[var(--ink)]">
                            {row.leftValuePreview}
                          </span>

                          <span className="truncate font-mono text-[13px] text-[var(--ink)]">
                            {row.rightValuePreview}
                          </span>

                          <span className="text-right font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                            {row.leftRowNumbers.length > 0 ? `A:${row.leftRowNumbers[0]}` : 'A:—'}{' '}
                            {row.rightRowNumbers.length > 0 ? `B:${row.rightRowNumbers[0]}` : 'B:—'}
                          </span>
                        </div>

                        {/* Mobile Card Row */}
                        <div className="md:hidden space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <Badge tone={meta.badgeTone} hatched>
                              {meta.label}
                            </Badge>
                            <span className="font-mono text-[12px] text-[var(--text-3)]">
                              {row.leftRowNumbers[0] ? `A:${row.leftRowNumbers[0]} ` : ''}
                              {row.rightRowNumbers[0] ? `B:${row.rightRowNumbers[0]}` : ''}
                            </span>
                          </div>
                          <p className="font-mono text-[14px] font-medium text-[var(--ink)] truncate">
                            {row.displayKey}
                          </p>
                          <p className="text-[13px] text-[var(--text-2)] truncate">
                            {row.primaryColumnLabel}: {row.leftValuePreview} ↔ {row.rightValuePreview}
                          </p>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Side-by-Side Result Inspector */}
      <ResultInspector
        open={Boolean(inspectedRow)}
        run={activeRun}
        row={inspectedRow}
        annotation={inspectedRow ? runAnnotations[inspectedRow.id] : undefined}
        currentIndex={inspectedIndex}
        totalFilteredCount={filteredResults.length}
        onClose={() => setInspectedId(null)}
        onStep={handleStepInspector}
        onSaveAnnotation={(ann) => {
          if (inspectedRow) {
            onSaveAnnotation(activeRun.id, inspectedRow.id, ann);
          }
        }}
      />

      {/* Export Dialog */}
      <ExportReportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        run={activeRun}
        annotations={runAnnotations}
      />
    </div>
  );
}
