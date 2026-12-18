import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  Flag,
  GitBranch,
  Info,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { countOpenIssuesBySeverity } from '../../../core/issues/issueBuilders';
import {
  ISSUE_STATES,
  type Issue,
  type IssueFixPreview,
  type IssueSeverity,
  type IssueSource,
  type IssueState,
} from '../../../core/issues/types';
import type { DatasetId } from '../../../engine/types';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Kbd,
  Select,
  Sheet,
  Textarea,
  toast,
} from '../../ui';

const STATE_LABEL: Record<IssueState, string> = {
  open: 'Open',
  reviewed: 'Reviewed',
  flagged: 'Flagged',
  resolved: 'Resolved',
  ignored: 'Ignored',
};

const SOURCE_LABEL: Record<IssueSource, string> = {
  validation: 'Check rule',
  reconciliation: 'Compare',
  cleaning: 'Cleaning',
};

function severityTone(severity: IssueSeverity): 'differs' | 'only-in-A' | 'neutral' {
  if (severity === 'error') return 'differs';
  if (severity === 'warning') return 'only-in-A';
  return 'neutral';
}

function stateTone(
  state: IssueState,
): 'match' | 'differs' | 'only-in-A' | 'accent' | 'neutral' {
  switch (state) {
    case 'resolved':
      return 'match';
    case 'flagged':
      return 'differs';
    case 'reviewed':
      return 'accent';
    case 'ignored':
      return 'neutral';
    default:
      return 'only-in-A';
  }
}

export function IssuesInboxView() {
  const issues = useWorkbenchStore((s) => s.issues);
  const setIssueState = useWorkbenchStore((s) => s.setIssueState);
  const bulkSetIssueState = useWorkbenchStore((s) => s.bulkSetIssueState);
  const setIssueNote = useWorkbenchStore((s) => s.setIssueNote);
  const previewIssueFix = useWorkbenchStore((s) => s.previewIssueFix);
  const applyIssueFix = useWorkbenchStore((s) => s.applyIssueFix);
  const traceDatasetRow = useWorkbenchStore((s) => s.traceDatasetRow);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const [stateFilter, setStateFilter] = useState<'all' | IssueState>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | IssueSeverity>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | IssueSource>('all');
  const [columnFilter, setColumnFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const [fixPreview, setFixPreview] = useState<IssueFixPreview | null>(null);
  const [fixBusy, setFixBusy] = useState(false);

  const openCounts = useMemo(() => countOpenIssuesBySeverity(issues), [issues]);

  const distinctColumns = useMemo(() => {
    const set = new Set<string>();
    for (const iss of issues) {
      if (iss.recordRef.columnName) {
        set.add(iss.recordRef.columnName);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issues.filter((iss) => {
      if (stateFilter !== 'all' && iss.state !== stateFilter) return false;
      if (severityFilter !== 'all' && iss.severity !== severityFilter) return false;
      if (sourceFilter !== 'all' && iss.source !== sourceFilter) return false;
      if (columnFilter !== 'all' && iss.recordRef.columnName !== columnFilter) return false;
      if (q) {
        const hay = `${iss.ruleLabel} ${iss.recordRef.columnName} ${iss.recordRef.sourceFilename} ${iss.leftValue ?? ''} ${iss.rightValue ?? ''} ${iss.reason} ${iss.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [columnFilter, issues, searchQuery, severityFilter, sourceFilter, stateFilter]);

  useEffect(() => {
    if (filteredIssues.length === 0) {
      setSelectedIssueId(null);
      return;
    }
    if (!selectedIssueId || !filteredIssues.some((i) => i.id === selectedIssueId)) {
      setSelectedIssueId(filteredIssues[0]!.id);
    }
  }, [filteredIssues, selectedIssueId]);

  const selectedIssue = useMemo(
    () =>
      filteredIssues.find((i) => i.id === selectedIssueId) ??
      issues.find((i) => i.id === selectedIssueId) ??
      null,
    [filteredIssues, issues, selectedIssueId],
  );

  useEffect(() => {
    setFixPreview(null);
  }, [selectedIssue?.id]);

  const lineageTrace = useMemo(() => {
    if (!selectedIssue?.recordRef.datasetId) return null;
    return traceDatasetRow(
      selectedIssue.recordRef.datasetId as DatasetId,
      selectedIssue.recordRef.rowIndex,
    );
  }, [selectedIssue, traceDatasetRow]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (filteredIssues.length === 0) return;
      const idx = filteredIssues.findIndex((i) => i.id === selectedIssueId);
      const nextIdx =
        idx === -1
          ? 0
          : Math.max(0, Math.min(filteredIssues.length - 1, idx + delta));
      const next = filteredIssues[nextIdx];
      if (next) {
        setSelectedIssueId(next.id);
      }
    },
    [filteredIssues, selectedIssueId],
  );

  // Keyboard-first triage shortcuts (ArrowUp/Down, j/k, r=reviewed, f=flagged, x=resolved, i=ignored, o=open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (filteredIssues.length === 0) return;

      const key = e.key.toLowerCase();
      if (e.key === 'ArrowDown' || key === 'j') {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === 'ArrowUp' || key === 'k') {
        e.preventDefault();
        moveSelection(-1);
      } else if (key === 'r' && selectedIssue) {
        e.preventDefault();
        setIssueState(selectedIssue.id, 'reviewed');
        toast('Marked as reviewed', { tone: 'success' });
      } else if (key === 'f' && selectedIssue) {
        e.preventDefault();
        setIssueState(selectedIssue.id, 'flagged');
        toast('Issue flagged', { tone: 'info' });
      } else if (key === 'x' && selectedIssue) {
        e.preventDefault();
        setIssueState(selectedIssue.id, 'resolved');
        toast('Marked as resolved', { tone: 'success' });
      } else if (key === 'i' && selectedIssue) {
        e.preventDefault();
        setIssueState(selectedIssue.id, 'ignored');
        toast('Issue ignored', { tone: 'info' });
      } else if (key === 'o' && selectedIssue) {
        e.preventDefault();
        setIssueState(selectedIssue.id, 'open');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredIssues.length, moveSelection, selectedIssue, setIssueState]);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkState = (nextState: IssueState) => {
    if (checkedIds.size === 0) return;
    bulkSetIssueState([...checkedIds], nextState);
    toast(`Updated ${checkedIds.size} issue(s) to ${STATE_LABEL[nextState]}`, {
      tone: 'success',
    });
    setCheckedIds(new Set());
  };

  const handlePreviewFix = async (iss: Issue) => {
    setFixBusy(true);
    try {
      const preview = await previewIssueFix(iss);
      setFixPreview(preview);
    } catch (err) {
      toast('Could not preview fix', {
        description: err instanceof Error ? err.message : 'Unable to preview fix.',
        tone: 'error',
      });
    } finally {
      setFixBusy(false);
    }
  };

  const handleApplyFix = async (iss: Issue) => {
    setFixBusy(true);
    try {
      const res = await applyIssueFix(iss);
      setFixPreview(null);
      toast('Fix applied locally', {
        description: `${res.summary} (Ledger ${res.runId}).`,
        tone: 'success',
      });
    } catch (err) {
      toast('Could not apply fix', {
        description: err instanceof Error ? err.message : 'Execution failed.',
        tone: 'error',
      });
    } finally {
      setFixBusy(false);
    }
  };

  const inspectorContent = selectedIssue ? (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge surface="dark" tone={severityTone(selectedIssue.severity)}>
            {selectedIssue.severity.toUpperCase()}
          </Badge>
          <Badge surface="dark" tone={stateTone(selectedIssue.state)} showIcon={false}>
            {STATE_LABEL[selectedIssue.state]}
          </Badge>
          <span className="font-mono text-[11px] text-[var(--ink-3)]">
            {SOURCE_LABEL[selectedIssue.source]} · {selectedIssue.ruleId}
          </span>
        </div>
      </div>

      <div>
        <h3 className="font-display text-[18px] font-medium text-[var(--ink)]">
          {selectedIssue.ruleLabel}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-2)]">
          {selectedIssue.reason}
        </p>
      </div>

      {/* Both source values */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-[11px] font-mono text-[var(--ink-3)]">
            {selectedIssue.recordRef.sourceFilename} · Row{' '}
            {selectedIssue.recordRef.sourceRowNumber} · {selectedIssue.recordRef.columnName}
          </p>
          <p className="mt-1 break-all font-mono text-[13px] text-[var(--ink)]">
            {selectedIssue.leftValue !== undefined && selectedIssue.leftValue !== ''
              ? selectedIssue.leftValue
              : '(blank)'}
          </p>
        </div>

        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-[11px] font-mono text-[var(--ink-3)]">
            {selectedIssue.recordRef.secondaryFilename
              ? `${selectedIssue.recordRef.secondaryFilename} · Row ${selectedIssue.recordRef.secondaryRowNumber ?? '?'}`
              : 'Expected / Suggested action'}
          </p>
          <p className="mt-1 break-words font-mono text-[13px] text-[var(--ink-2)]">
            {selectedIssue.rightValue !== undefined && selectedIssue.rightValue !== ''
              ? selectedIssue.rightValue
              : selectedIssue.suggestedAction}
          </p>
        </div>
      </div>

      {/* Lineage Trail */}
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink)]">
          <GitBranch className="h-3.5 w-3.5 text-[var(--lime)]" aria-hidden="true" />
          <span>Row lineage trail</span>
        </div>
        <p className="text-[12px] text-[var(--ink-2)]">
          Origin: <span className="font-mono text-[var(--ink)]">{selectedIssue.recordRef.sourceFilename}</span> · Source row #{selectedIssue.recordRef.sourceRowNumber}
          {selectedIssue.recordRef.secondaryFilename
            ? ` · Counterpart: ${selectedIssue.recordRef.secondaryFilename} #${selectedIssue.recordRef.secondaryRowNumber ?? '?'}`
            : ''}
        </p>
        {lineageTrace && lineageTrace.hops.length > 0 && (
          <ul className="space-y-1 text-[11px] text-[var(--ink-3)]">
            {lineageTrace.hops.map((hop, i) => (
              <li key={`${hop.versionId}_${i}`} className="flex items-center gap-1.5">
                <span className="font-mono text-[var(--lime)]">{i + 1}.</span>
                <span>{hop.label}</span>
                <span>·</span>
                <span className="font-mono">row {hop.rowIndex + 1}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Triage State Controls */}
      <div className="space-y-2">
        <p className="text-label-subtle">Review status</p>
        <div className="flex flex-wrap gap-1.5">
          {ISSUE_STATES.map((st) => {
            const active = selectedIssue.state === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setIssueState(selectedIssue.id, st)}
                className={[
                  'min-h-[38px] rounded-[var(--radius-pill)] border px-3 text-[12px] font-medium cursor-pointer transition-colors',
                  active
                    ? 'border-[var(--lime)] bg-[var(--lime-soft)] text-[var(--lime)]'
                    : 'border-[var(--line)] bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]',
                ].join(' ')}
              >
                {STATE_LABEL[st]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Review Note */}
      <Textarea
        label="Review note"
        placeholder="Explain your review decision or exception approval (saved locally and included in audit exports)…"
        value={selectedIssue.note}
        onChange={(e) => setIssueNote(selectedIssue.id, e.target.value)}
      />

      {/* Preview-First Automated Fix Action */}
      {selectedIssue.fixSpec && (
        <div className="rounded-[12px] border border-[var(--lime)]/35 bg-[var(--surface-2)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-medium text-[var(--ink)] flex items-center gap-1.5">
                <Wrench className="h-3.5 w-3.5 text-[var(--lime)]" aria-hidden="true" />
                {selectedIssue.fixSpec.label}
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Generates a real reversible step in your Ledger. Nothing changes until you apply.
              </p>
            </div>
            {!fixPreview && (
              <Button
                variant="secondary"
                size="sm"
                shape="pill"
                disabled={fixBusy}
                onClick={() => void handlePreviewFix(selectedIssue)}
              >
                Preview fix
              </Button>
            )}
          </div>

          {fixPreview && (
            <div className="space-y-3 border-t border-[var(--line)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--lime)]">
                  {fixPreview.summary}
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                  {fixPreview.operationId}
                </span>
              </div>

              {fixPreview.sampleDiffs.length > 0 && (
                <div className="max-h-[180px] overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--surface)]">
                  <table className="w-full text-left text-[12px]">
                    <thead className="border-b border-[var(--line)] text-[11px] text-[var(--ink-3)]">
                      <tr>
                        <th className="px-2.5 py-1.5">Row</th>
                        <th className="px-2.5 py-1.5">Before</th>
                        <th className="px-2.5 py-1.5">After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)] font-mono">
                      {fixPreview.sampleDiffs.slice(0, 12).map((d) => (
                        <tr key={`${d.rowIndex}_${d.columnName}`}>
                          <td className="px-2.5 py-1.5 tabular-nums text-[var(--ink-3)]">
                            #{d.sourceRowNumber}
                          </td>
                          <td className="px-2.5 py-1.5 text-[var(--cat-differs-ink)]">
                            {JSON.stringify(d.before)}
                          </td>
                          <td className="px-2.5 py-1.5 text-[var(--lime)]">
                            {JSON.stringify(d.after)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFixPreview(null)}
                >
                  Dismiss preview
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  shape="pill"
                  disabled={fixBusy}
                  onClick={() => void handleApplyFix(selectedIssue)}
                >
                  Apply fix ({fixPreview.affectedRowCount} row
                  {fixPreview.affectedRowCount === 1 ? '' : 's'})
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Issues inbox</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Review every exception in one place
          </h1>
          <p className="mt-1.5 max-w-[66ch] text-[15px] text-[var(--ink-2)]">
            Validation failures, comparison differences, and skipped cleaning values appear here with full row lineage, notes, and previewable fixes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[13px] text-[var(--ink-2)] tabular-nums shrink-0">
          <span>
            <strong className="text-[var(--ink)]">{openCounts.totalOpen}</strong> open
          </span>
          <span>·</span>
          <span className="text-[var(--cat-differs-on-dark)]">
            {openCounts.error} errors
          </span>
          <span>·</span>
          <span className="text-[var(--cat-only-a-on-dark)]">
            {openCounts.warning} warnings
          </span>
          <span>·</span>
          <span>{openCounts.info} info</span>
        </div>
      </div>

      {issues.length === 0 ? (
        <EmptyState
          title="No open or historical issues yet"
          description="Run Check rules, compare two tables, or apply cleaning steps to collect exceptions and review notes here."
          action={
            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="primary"
                size="md"
                leadingIcon={<ShieldCheck className="h-4 w-4" />}
                onClick={() => setActiveNav('validate')}
              >
                Open Check
              </Button>
              <Button
                variant="secondary"
                size="md"
                trailingIcon={<ArrowRight className="h-4 w-4" />}
                onClick={() => setActiveNav('reconcile')}
              >
                Compare files
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {/* Filter Toolbar */}
          <Card radius="md" surface="subtle" padding="md" className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Select
                label="State"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value as 'all' | IssueState)}
                options={[
                  { value: 'all', label: `All states (${issues.length})` },
                  ...ISSUE_STATES.map((st) => ({
                    value: st,
                    label: `${STATE_LABEL[st]} (${issues.filter((i) => i.state === st).length})`,
                  })),
                ]}
              />
              <Select
                label="Severity"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as 'all' | IssueSeverity)}
                options={[
                  { value: 'all', label: 'All severities' },
                  { value: 'error', label: 'Error' },
                  { value: 'warning', label: 'Warning' },
                  { value: 'info', label: 'Info' },
                ]}
              />
              <Select
                label="Source"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as 'all' | IssueSource)}
                options={[
                  { value: 'all', label: 'All sources' },
                  { value: 'validation', label: 'Check rules' },
                  { value: 'reconciliation', label: 'Comparison' },
                  { value: 'cleaning', label: 'Cleaning rejects' },
                ]}
              />
              <Select
                label="Column"
                value={columnFilter}
                onChange={(e) => setColumnFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All columns' },
                  ...distinctColumns.map((c) => ({ value: c, label: c })),
                ]}
              />
              <Input
                label="Search issues"
                placeholder="Value, rule, or note…"
                leadingIcon={<Search className="h-4 w-4 text-[var(--ink-3)]" />}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {/* Bulk Actions & Keyboard Shortcuts Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setCheckedIds(new Set(filteredIssues.map((i) => i.id)))
                  }
                >
                  Select all ({filteredIssues.length})
                </Button>
                {checkedIds.size > 0 && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCheckedIds(new Set())}
                    >
                      Clear ({checkedIds.size})
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<CheckCheck className="h-3.5 w-3.5" />}
                      onClick={() => handleBulkState('reviewed')}
                    >
                      Mark reviewed
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<Flag className="h-3.5 w-3.5" />}
                      onClick={() => handleBulkState('flagged')}
                    >
                      Flag
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={() => handleBulkState('resolved')}
                    >
                      Resolve
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={<XCircle className="h-3.5 w-3.5" />}
                      onClick={() => handleBulkState('ignored')}
                    >
                      Ignore
                    </Button>
                  </>
                )}
              </div>

              <div className="hidden sm:flex items-center gap-2 text-[12px] text-[var(--ink-3)]">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <span>Move</span>
                <Kbd>R</Kbd>
                <span>Review</span>
                <Kbd>F</Kbd>
                <span>Flag</span>
                <Kbd>X</Kbd>
                <span>Resolve</span>
                <Kbd>I</Kbd>
                <span>Ignore</span>
              </div>
            </div>
          </Card>

          {/* Main Split View: Issue List + Sticky Inspector */}
          {filteredIssues.length === 0 ? (
            <EmptyState
              title="No issues match these filters"
              description="Adjust your filters or search query to inspect other exceptions."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setStateFilter('all');
                    setSeverityFilter('all');
                    setSourceFilter('all');
                    setColumnFilter('all');
                    setSearchQuery('');
                  }}
                >
                  Reset filters
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-12">
              <div
                role="list"
                aria-label="Issues inbox list"
                className="space-y-2 lg:col-span-6"
              >
                {filteredIssues.map((iss) => {
                  const isSelected = selectedIssue?.id === iss.id;
                  const isChecked = checkedIds.has(iss.id);
                  const SevIcon =
                    iss.severity === 'error'
                      ? AlertCircle
                      : iss.severity === 'warning'
                        ? AlertTriangle
                        : Info;

                  return (
                    <div
                      key={iss.id}
                      role="listitem"
                      className={[
                        'flex items-start gap-2.5 rounded-[var(--radius-control)] border p-3 transition-colors',
                        isSelected
                          ? 'border-[var(--lime)] bg-[var(--surface-2)]'
                          : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]',
                      ].join(' ')}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleChecked(iss.id)}
                        aria-label={`Select issue ${iss.ruleLabel} row ${iss.recordRef.sourceRowNumber}`}
                        className="mt-1 h-4 w-4 shrink-0 rounded accent-[var(--lime)] cursor-pointer"
                      />
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedIssueId(iss.id);
                          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                            setMobileSheetOpen(true);
                          }
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--ink)]">
                            <SevIcon
                              className={[
                                'h-4 w-4 shrink-0',
                                iss.severity === 'error'
                                  ? 'text-[var(--cat-differs-on-dark)]'
                                  : iss.severity === 'warning'
                                    ? 'text-[var(--cat-only-a-on-dark)]'
                                    : 'text-[var(--ink-2)]',
                              ].join(' ')}
                              aria-hidden="true"
                            />
                            <span className="truncate">{iss.ruleLabel}</span>
                          </span>
                          <Badge surface="dark" tone={stateTone(iss.state)} showIcon={false}>
                            {STATE_LABEL[iss.state]}
                          </Badge>
                        </div>

                        <p className="mt-1 text-[12px] text-[var(--ink-2)] tabular-nums">
                          {iss.recordRef.columnName} · Row #{iss.recordRef.sourceRowNumber} · {SOURCE_LABEL[iss.source]}
                          {iss.fixSpec ? ' · Fix available' : ''}
                        </p>
                        <p className="mt-1 truncate text-[12px] text-[var(--ink-3)]">
                          {iss.leftValue ? `${iss.leftValue} — ` : ''}
                          {iss.reason}
                        </p>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Sticky Inspector */}
              <div className="hidden lg:block lg:col-span-6">
                {selectedIssue && (
                  <Card
                    radius="lg"
                    surface="subtle"
                    padding="lg"
                    className="sticky top-4"
                  >
                    {inspectorContent}
                  </Card>
                )}
              </div>
            </div>
          )}

          {/* Mobile Bottom Sheet Inspector (< 1024px) */}
          <Sheet
            open={mobileSheetOpen && Boolean(selectedIssue)}
            onClose={() => setMobileSheetOpen(false)}
            title={selectedIssue?.ruleLabel ?? 'Issue details'}
            description={
              selectedIssue
                ? `${selectedIssue.recordRef.sourceFilename} · Row #${selectedIssue.recordRef.sourceRowNumber}`
                : undefined
            }
          >
            {inspectorContent}
          </Sheet>
        </>
      )}

      {/* Subtle footer shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[12px] text-[var(--ink-3)]">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[var(--lime)]" aria-hidden="true" />
          All review states and notes persist in saved projects and appear in Excel, PDF, and Audit Pack exports.
        </span>
        <Button
          variant="ghost"
          size="sm"
          trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
          onClick={() => setActiveNav('reports')}
        >
          Open Report Centre
        </Button>
      </div>
    </div>
  );
}
