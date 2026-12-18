import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  GitMerge,
  Layers,
  Link2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { OperationPlan, OperationPreview } from '../../../core/engine/Operation';
import {
  CombineJoinConfigSchema,
  estimateJoinOutcome,
  type CombineJoinConfig,
} from '../../../core/ops/combineJoinOp';
import type { MergeConflictRecord } from '../../../core/ops/combineMergeOp';
import { DEFAULT_KEY_NORMALISATION } from '../../../core/ops/shared';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import type { DatasetId } from '../../../engine/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Segmented,
  Select,
  Switch,
  toast,
} from '../../ui';
import { PreviewTableCard } from '../PreviewTableCard';

type CombineMode = 'join' | 'append' | 'merge';
type JoinMode = CombineJoinConfig['joinType'];
type JoinDuplicatePolicy = CombineJoinConfig['duplicatePolicy'];

function JoinDiagramSvg({
  leftTitle,
  rightTitle,
  joinMode,
  keyPairs,
}: {
  leftTitle: string;
  rightTitle: string;
  joinMode: JoinMode;
  keyPairs: readonly { leftColumn: string; rightColumn: string }[];
}) {
  const modeLabel =
    joinMode === 'inner'
      ? 'Inner Match'
      : joinMode === 'left'
        ? 'Left Keep All'
        : joinMode === 'right'
          ? 'Right Keep All'
          : 'Full Outer';

  const rowHeight = 26;
  const pairRows = Math.max(1, Math.min(3, keyPairs.length));
  const svgHeight = 56 + pairRows * rowHeight;

  return (
    <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3">
      <svg
        viewBox={`0 0 640 ${svgHeight}`}
        role="img"
        aria-label={`Join diagram connecting ${leftTitle} to ${rightTitle} using ${modeLabel}`}
        className="w-full h-auto"
      >
        <rect
          x="8"
          y="10"
          width="210"
          height={svgHeight - 20}
          rx="12"
          fill="var(--surface)"
          stroke="var(--line-strong)"
        />
        <text
          x="22"
          y="32"
          fill="var(--ink)"
          fontSize="12"
          fontWeight="600"
        >
          {leftTitle.slice(0, 24)}
        </text>

        <rect
          x="422"
          y="10"
          width="210"
          height={svgHeight - 20}
          rx="12"
          fill="var(--surface)"
          stroke="var(--line-strong)"
        />
        <text
          x="436"
          y="32"
          fill="var(--ink)"
          fontSize="12"
          fontWeight="600"
        >
          {rightTitle.slice(0, 24)}
        </text>

        <rect
          x="252"
          y={svgHeight / 2 - 14}
          width="136"
          height="28"
          rx="14"
          fill="var(--lime-soft)"
          stroke="var(--lime)"
        />
        <text
          x="320"
          y={svgHeight / 2 + 4}
          textAnchor="middle"
          fill="var(--lime)"
          fontSize="11"
          fontWeight="600"
        >
          {modeLabel}
        </text>

        {keyPairs.slice(0, 3).map((pair, idx) => {
          const y = 52 + idx * rowHeight;
          return (
            <g key={idx}>
              <text x="22" y={y} fill="var(--ink-2)" fontSize="11">
                {pair.leftColumn || 'Pick column'}
              </text>
              <line
                x1="218"
                y1={y - 4}
                x2="252"
                y2={svgHeight / 2}
                stroke="var(--lime)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <line
                x1="388"
                y1={svgHeight / 2}
                x2="422"
                y2={y - 4}
                stroke="var(--lime)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <text x="436" y={y} fill="var(--ink-2)" fontSize="11">
                {pair.rightColumn || 'Pick column'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CombineWorkspaceView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const resolveDatasetVersionForDataset = useWorkbenchStore(
    (s) => s.resolveDatasetVersionForDataset,
  );
  const previewCoreOperation = useWorkbenchStore((s) => s.previewCoreOperation);
  const planCoreOperation = useWorkbenchStore((s) => s.planCoreOperation);
  const executeCoreOperation = useWorkbenchStore((s) => s.executeCoreOperation);

  const loadedList = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const [mode, setMode] = useState<CombineMode>('join');
  const [leftId, setLeftId] = useState<DatasetId | ''>('');
  const [rightId, setRightId] = useState<DatasetId | ''>('');

  // Join config
  const [joinMode, setJoinMode] = useState<JoinMode>('left');
  const [duplicatePolicy, setDuplicatePolicy] =
    useState<JoinDuplicatePolicy>('flag-duplicates');
  const [rightPrefix, setRightPrefix] = useState('Right');
  const [keyPairs, setKeyPairs] = useState<{ leftColumn: string; rightColumn: string }[]>([
    { leftColumn: '', rightColumn: '' },
  ]);
  const [confirmedExplosion, setConfirmedExplosion] = useState(false);

  // Append config
  const [appendIds, setAppendIds] = useState<DatasetId[]>([]);
  const [headerMatching, setHeaderMatching] = useState<'exact' | 'case-insensitive'>(
    'case-insensitive',
  );
  const [columnMode, setColumnMode] = useState<'union' | 'intersection'>('union');
  const [includeSourceCol, setIncludeSourceCol] = useState(true);

  // Merge config
  const [mergePriority, setMergePriority] = useState<'prefer-left' | 'prefer-right'>(
    'prefer-left',
  );
  const [treatBlankAsMissing, setTreatBlankAsMissing] = useState(true);
  const [conflictsModalOpen, setConflictsModalOpen] = useState(false);
  const [lastMergeConflicts, setLastMergeConflicts] = useState<MergeConflictRecord[]>([]);

  // Output / Preview / Run state
  const [outputName, setOutputName] = useState('');
  const [preview, setPreview] = useState<OperationPreview | null>(null);
  const [plan, setPlan] = useState<OperationPlan | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (loadedList.length > 0 && (!leftId || !datasets[leftId])) {
      setLeftId(loadedList[0]!.meta.id);
    }
    if (loadedList.length > 1 && (!rightId || !datasets[rightId])) {
      setRightId(loadedList[1]!.meta.id);
    } else if (loadedList.length === 1 && !rightId) {
      setRightId(loadedList[0]!.meta.id);
    }
    if (appendIds.length === 0 && loadedList.length >= 2) {
      setAppendIds([loadedList[0]!.meta.id, loadedList[1]!.meta.id]);
    }
  }, [appendIds.length, datasets, leftId, loadedList, rightId]);

  const leftDs = leftId ? datasets[leftId] : undefined;
  const rightDs = rightId ? datasets[rightId] : undefined;

  useEffect(() => {
    if (!leftDs || !rightDs) return;
    const validLeftCols = new Set(leftDs.meta.columns.map((c) => c.displayName));
    const validRightCols = new Set(rightDs.meta.columns.map((c) => c.displayName));

    setKeyPairs((prev) =>
      prev.map((p, idx) => {
        if (validLeftCols.has(p.leftColumn) && validRightCols.has(p.rightColumn)) {
          return p;
        }
        // Smart initial pairing on common key name
        let guessLeft = leftDs.meta.columns[idx]?.displayName ?? leftDs.meta.columns[0]?.displayName ?? '';
        let guessRight = rightDs.meta.columns[idx]?.displayName ?? rightDs.meta.columns[0]?.displayName ?? '';
        for (const lc of leftDs.meta.columns) {
          const match = rightDs.meta.columns.find(
            (rc) => rc.displayName.toLowerCase() === lc.displayName.toLowerCase(),
          );
          if (match) {
            guessLeft = lc.displayName;
            guessRight = match.displayName;
            break;
          }
        }
        return { leftColumn: guessLeft, rightColumn: guessRight };
      }),
    );
  }, [leftDs, rightDs]);

  const joinEstimate = useMemo(() => {
    if (mode !== 'join' || !leftId || !rightId) {
      return null;
    }
    const leftVer = resolveDatasetVersionForDataset(leftId);
    const rightVer = resolveDatasetVersionForDataset(rightId);
    if (!leftVer || !rightVer) return null;
    const validPairs = keyPairs.filter((p) => p.leftColumn && p.rightColumn);
    if (validPairs.length === 0) return null;
    try {
      const cfg = CombineJoinConfigSchema.parse({
        joinType: joinMode,
        keyPairs: validPairs.map((p) => ({
          leftColumnId: p.leftColumn,
          rightColumnId: p.rightColumn,
          normalisation: DEFAULT_KEY_NORMALISATION,
        })),
        duplicatePolicy,
        confirmedExplosion,
        rightColumnPrefix: rightPrefix,
      });
      return estimateJoinOutcome({ left: leftVer, right: rightVer, cfg }).estimate;
    } catch {
      return null;
    }
  }, [
    confirmedExplosion,
    duplicatePolicy,
    joinMode,
    keyPairs,
    leftId,
    mode,
    resolveDatasetVersionForDataset,
    rightId,
    rightPrefix,
  ]);

  useEffect(() => {
    setConfirmedExplosion(false);
  }, [leftId, rightId, joinMode, keyPairs]);

  const buildCurrentOperationSpec = (): {
    operationId: string;
    inputsBySlot: Record<string, DatasetId>;
    config: Record<string, unknown>;
  } | null => {
    if (mode === 'append') {
      if (appendIds.length < 2) return null;
      const inputsBySlot: Record<string, DatasetId> = {};
      const inputSlotOrder: string[] = [];
      appendIds.forEach((id, idx) => {
        const slot = idx === 0 ? 'primary' : `source_${idx + 1}`;
        inputsBySlot[slot] = id;
        inputSlotOrder.push(slot);
      });
      let columnMappings:
        | Array<{ targetName: string; sourceColumnsBySlot: Record<string, string> }>
        | undefined;
      if (headerMatching === 'exact') {
        const allCols = new Map<string, Record<string, string>>();
        appendIds.forEach((id, idx) => {
          const slot = inputSlotOrder[idx]!;
          const ds = datasets[id];
          if (!ds) return;
          for (const col of ds.meta.columns) {
            const name = col.displayName.trim();
            const map = allCols.get(name) ?? {};
            map[slot] = col.displayName;
            allCols.set(name, map);
          }
        });
        columnMappings = Array.from(allCols.entries()).map(
          ([targetName, sourceColumnsBySlot]) => ({
            targetName,
            sourceColumnsBySlot,
          }),
        );
      }
      return {
        operationId: 'combine.append',
        inputsBySlot,
        config: {
          inputSlotOrder,
          columnMappings,
          createMissingColumns: columnMode === 'union',
          addSourceColumn: includeSourceCol,
          sourceColumnName: '_source_table',
        },
      };
    }

    if (!leftId || !rightId) return null;
    const validPairs = keyPairs.filter((p) => p.leftColumn && p.rightColumn);
    if (validPairs.length === 0) return null;

    if (mode === 'join') {
      return {
        operationId: 'combine.join',
        inputsBySlot: { left: leftId, right: rightId },
        config: {
          joinType: joinMode,
          keyPairs: validPairs.map((p) => ({
            leftColumnId: p.leftColumn,
            rightColumnId: p.rightColumn,
            normalisation: DEFAULT_KEY_NORMALISATION,
          })),
          rightColumnPrefix: rightPrefix,
          duplicatePolicy,
          confirmedExplosion,
        },
      };
    }

    return {
      operationId: 'combine.merge',
      inputsBySlot: { left: leftId, right: rightId },
      config: {
        keyColumnsBySlot: {
          left: validPairs.map((p) => p.leftColumn),
          right: validPairs.map((p) => p.rightColumn),
        },
        keyNormalisation: DEFAULT_KEY_NORMALISATION,
        sourceOrder: mergePriority === 'prefer-right' ? ['right', 'left'] : ['left', 'right'],
        treatBlankAsMissing,
        includeConflictCountColumn: true,
      },
    };
  };

  const handleRefreshPreview = async () => {
    const spec = buildCurrentOperationSpec();
    if (!spec) {
      setPreviewError('Select valid tables and key column pairs first.');
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const [planRes, prevRes] = await Promise.all([
        planCoreOperation({
          operationId: spec.operationId,
          inputsBySlot: spec.inputsBySlot,
          config: spec.config,
        }),
        previewCoreOperation({
          operationId: spec.operationId,
          inputsBySlot: spec.inputsBySlot,
          config: spec.config,
          maxRows: 50,
        }),
      ]);
      setPlan(planRes);
      setPreview(prevRes);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleApply = async () => {
    const spec = buildCurrentOperationSpec();
    if (!spec) {
      toast('Select tables and key columns first', { tone: 'error' });
      return;
    }
    if (mode === 'join' && joinEstimate?.requiresConfirmation && !confirmedExplosion) {
      toast('Confirm large join output above before applying', { tone: 'error' });
      return;
    }
    setApplying(true);
    try {
      const res = await executeCoreOperation({
        operationId: spec.operationId,
        inputsBySlot: spec.inputsBySlot,
        config: spec.config,
        outputFilename:
          outputName.trim() ||
          (mode === 'join'
            ? `${leftDs?.meta.sourceFilename ?? 'Left'} ⋈ ${rightDs?.meta.sourceFilename ?? 'Right'}`
            : mode === 'append'
              ? 'Stacked combined table'
              : `${leftDs?.meta.sourceFilename ?? 'Left'} + ${rightDs?.meta.sourceFilename ?? 'Right'} (Merged)`),
      });

      if (mode === 'merge' && res.report && typeof res.report === 'object') {
        const rep = res.report as { conflicts?: MergeConflictRecord[] };
        setLastMergeConflicts(rep.conflicts ?? []);
      } else {
        setLastMergeConflicts([]);
      }

      toast('Combined table created', {
        description: `${res.dataset.rowCount.toLocaleString()} rows committed to Ledger and opened in Explorer.`,
        tone: 'success',
        action: {
          label: 'View in Explorer',
          onClick: () => setActiveNav('explorer'),
        },
      });
    } catch (err) {
      toast('Combine operation failed', {
        description: err instanceof Error ? err.message : 'Check key columns or duplicate policy.',
        tone: 'error',
      });
    } finally {
      setApplying(false);
    }
  };

  if (loadedList.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <p className="text-label-subtle">Combine</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">Join, stack & merge tables</h1>
          <p className="mt-1.5 max-w-[60ch] text-[15px] text-[var(--ink-2)]">
            Combine multiple CSV or Excel spreadsheets locally with deterministic key matching, join cardinality protection, and conflict inspection.
          </p>
        </div>
        <EmptyState
          title="Load two spreadsheets to start combining"
          description="Add your own files or load the sample invoices and bank export pair."
          action={
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary" size="md" onClick={() => setActiveNav('import')}>
                Add files
              </Button>
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => {
                  loadSampleData();
                  toast('Sample files loaded', { tone: 'success' });
                }}
              >
                Use sample data
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Combine tables</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            {mode === 'join'
              ? 'Deterministic Key Join'
              : mode === 'append'
                ? 'Stack Rows (Append)'
                : 'Conflict-Aware Record Merge'}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            {mode === 'join'
              ? 'Match rows across two tables by normalized keys with real-time row count prediction before running.'
              : mode === 'append'
                ? 'Stack compatible spreadsheets vertically by column name, keeping optional source tracking.'
                : 'Consolidate columns from two sources by key, choosing per-source precedence and inspecting every value conflict.'}
          </p>
        </div>

        <Segmented<CombineMode>
          ariaLabel="Combine mode"
          surface="dark"
          value={mode}
          onChange={(v) => {
            setMode(v);
            setPreview(null);
            setPlan(null);
            setPreviewError(null);
          }}
          options={[
            { value: 'join', label: 'Join tables' },
            { value: 'append', label: 'Stack (Append)' },
            { value: 'merge', label: 'Merge records' },
          ]}
        />
      </div>

      {/* Mode Builders */}
      {mode === 'append' ? (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-label-subtle">Step 1 · Select tables to stack</p>
              <p className="text-[13px] text-[var(--ink-2)]">
                Choose two or more loaded spreadsheets to stack vertically.
              </p>
            </div>
            <Badge tone="neutral" showIcon={false}>
              {appendIds.length} selected
            </Badge>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {loadedList.map((ds) => {
              const selected = appendIds.includes(ds.meta.id);
              return (
                <button
                  key={ds.meta.id}
                  type="button"
                  onClick={() => {
                    setAppendIds((prev) =>
                      prev.includes(ds.meta.id)
                        ? prev.filter((id) => id !== ds.meta.id)
                        : [...prev, ds.meta.id],
                    );
                  }}
                  className={[
                    'flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                    selected
                      ? 'border-[var(--lime)] bg-[var(--surface)]'
                      : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]',
                  ].join(' ')}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--ink)]">
                      {ds.meta.sourceFilename}
                    </p>
                    <p className="text-[12px] text-[var(--ink-2)] tabular-nums">
                      {ds.rowCount.toLocaleString()} rows · {ds.meta.columns.length} cols
                    </p>
                  </div>
                  <span
                    className={[
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                      selected
                        ? 'border-[var(--lime)] bg-[var(--lime)] text-[var(--lime-ink)]'
                        : 'border-[var(--line-strong)]',
                    ].join(' ')}
                  >
                    {selected && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 border-t border-[var(--line)] pt-4 sm:grid-cols-3">
            <Select
              label="Header matching"
              value={headerMatching}
              onChange={(e) =>
                setHeaderMatching(e.target.value as 'exact' | 'case-insensitive')
              }
              options={[
                { value: 'case-insensitive', label: 'Case-insensitive (ignore capitalization)' },
                { value: 'exact', label: 'Exact match' },
              ]}
            />
            <Select
              label="Column handling"
              value={columnMode}
              onChange={(e) => setColumnMode(e.target.value as 'union' | 'intersection')}
              options={[
                { value: 'union', label: 'Keep all columns (fill blanks)' },
                { value: 'intersection', label: 'Only columns present in all tables' },
              ]}
            />
            <div className="flex items-end pb-1">
              <Switch
                surface="dark"
                checked={includeSourceCol}
                onCheckedChange={setIncludeSourceCol}
                label="Add _source_table column"
              />
            </div>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Select
                label="Table A (Left)"
                value={leftId}
                onChange={(e) => setLeftId(e.target.value as DatasetId)}
                options={loadedList.map((d) => ({
                  value: d.meta.id,
                  label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
                }))}
              />
              <Select
                label="Table B (Right)"
                value={rightId}
                onChange={(e) => setRightId(e.target.value as DatasetId)}
                options={loadedList.map((d) => ({
                  value: d.meta.id,
                  label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
                }))}
              />
            </div>

            {mode === 'join' && leftDs && rightDs && (
              <JoinDiagramSvg
                leftTitle={leftDs.meta.sourceFilename}
                rightTitle={rightDs.meta.sourceFilename}
                joinMode={joinMode}
                keyPairs={keyPairs}
              />
            )}

            {/* Key Pairs Builder */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-label-subtle">Matching key pairs</p>
                <Button
                  variant="secondary"
                  size="sm"
                  shape="pill"
                  leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() =>
                    setKeyPairs((prev) => [
                      ...prev,
                      {
                        leftColumn: leftDs?.meta.columns[0]?.displayName ?? '',
                        rightColumn: rightDs?.meta.columns[0]?.displayName ?? '',
                      },
                    ])
                  }
                >
                  Add key column
                </Button>
              </div>

              <div className="space-y-2.5">
                {keyPairs.map((pair, idx) => (
                  <div
                    key={idx}
                    className="grid items-end gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3 sm:grid-cols-[1fr_auto_1fr_auto]"
                  >
                    <Select
                      label={`Table A key ${idx + 1}`}
                      value={pair.leftColumn}
                      onChange={(e) => {
                        const val = e.target.value;
                        setKeyPairs((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, leftColumn: val } : item,
                          ),
                        );
                      }}
                      options={(leftDs?.meta.columns ?? []).map((c) => ({
                        value: c.displayName,
                        label: `${c.displayName} (${c.inferredType})`,
                      }))}
                    />
                    <div className="hidden pb-3 text-[var(--ink-3)] sm:block">
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <Select
                      label={`Table B key ${idx + 1}`}
                      value={pair.rightColumn}
                      onChange={(e) => {
                        const val = e.target.value;
                        setKeyPairs((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, rightColumn: val } : item,
                          ),
                        );
                      }}
                      options={(rightDs?.meta.columns ?? []).map((c) => ({
                        value: c.displayName,
                        label: `${c.displayName} (${c.inferredType})`,
                      }))}
                    />
                    {keyPairs.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove key pair ${idx + 1}`}
                        onClick={() =>
                          setKeyPairs((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {mode === 'join' ? (
              <div className="grid gap-4 border-t border-[var(--line)] pt-4 sm:grid-cols-3">
                <Select
                  label="Join mode"
                  value={joinMode}
                  onChange={(e) => setJoinMode(e.target.value as JoinMode)}
                  options={[
                    { value: 'left', label: 'Left join (keep all of Table A)' },
                    { value: 'inner', label: 'Inner join (matched only)' },
                    { value: 'right', label: 'Right join (keep all of Table B)' },
                    { value: 'full', label: 'Full outer join (keep both)' },
                  ]}
                />
                <Select
                  label="Duplicate key handling"
                  value={duplicatePolicy}
                  onChange={(e) =>
                    setDuplicatePolicy(e.target.value as JoinDuplicatePolicy)
                  }
                  options={[
                    { value: 'flag-duplicates', label: 'Flag duplicate rows (_join_duplicate)' },
                    { value: 'allow-cartesian', label: 'Expand matches silently' },
                    { value: 'reject-duplicates', label: 'Stop if any key repeats' },
                  ]}
                />
                <Input
                  label="Table B column prefix"
                  value={rightPrefix}
                  onChange={(e) => setRightPrefix(e.target.value)}
                  placeholder="Right"
                />
              </div>
            ) : (
              <div className="grid gap-4 border-t border-[var(--line)] pt-4 sm:grid-cols-2">
                <Select
                  label="Conflict preference"
                  value={mergePriority}
                  onChange={(e) =>
                    setMergePriority(
                      e.target.value as 'prefer-left' | 'prefer-right',
                    )
                  }
                  options={[
                    { value: 'prefer-left', label: 'Prefer Table A values' },
                    { value: 'prefer-right', label: 'Prefer Table B values' },
                  ]}
                />
                <div className="flex items-end pb-1">
                  <Switch
                    surface="dark"
                    checked={treatBlankAsMissing}
                    onCheckedChange={setTreatBlankAsMissing}
                    label="Fill blank cells from other table"
                  />
                </div>
              </div>
            )}
          </Card>

          {/* Join Cardinality & Explosion Prediction Card */}
          {mode === 'join' && joinEstimate && (
            <Card
              radius="lg"
              padding="md"
              className={
                joinEstimate.requiresConfirmation
                  ? 'border-[var(--cat-differs-ink)]/55 bg-[var(--cat-differs-bg)]'
                  : 'border-[var(--line)] bg-[var(--surface-2)]'
              }
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p
                    className={[
                      'text-[12px] font-medium uppercase tracking-wider',
                      joinEstimate.requiresConfirmation
                        ? 'text-[var(--cat-differs-ink)]'
                        : 'text-[var(--ink-3)]',
                    ].join(' ')}
                  >
                    Estimated join output
                  </p>
                  <p
                    className={[
                      'mt-1 font-display text-[34px] font-semibold leading-none tracking-tight tabular-nums',
                      joinEstimate.requiresConfirmation
                        ? 'text-[var(--cat-differs-ink)]'
                        : 'text-[var(--ink)]',
                    ].join(' ')}
                  >
                    {joinEstimate.predictedOutputRows.toLocaleString()} rows
                  </p>
                  <p className="mt-1.5 text-[13px] text-[var(--ink-2)] tabular-nums">
                    {joinEstimate.explosionFactor}× baseline ({Math.max(joinEstimate.leftRows, joinEstimate.rightRows).toLocaleString()} input rows) ·{' '}
                    {joinEstimate.matchedOutputRows.toLocaleString()} matched rows
                  </p>
                </div>

                {joinEstimate.topOffendingKeys.length > 0 && (
                  <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[12px]">
                    <p className="font-medium text-[var(--ink)]">
                      Top repeating keys
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[var(--ink-2)] tabular-nums">
                      {joinEstimate.topOffendingKeys.slice(0, 3).map((item) => (
                        <li key={item.displayKey} className="truncate max-w-[240px]">
                          {item.displayKey}: {item.leftCount}×{item.rightCount} = {item.outputPairs.toLocaleString()} rows
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {joinEstimate.requiresConfirmation && (
                <label className="mt-4 flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/40 bg-[var(--surface)] px-3.5 py-2 text-[13px] text-[var(--ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmedExplosion}
                    onChange={(e) => setConfirmedExplosion(e.target.checked)}
                    className="h-4 w-4 accent-[var(--lime)]"
                  />
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[var(--cat-differs-ink)] shrink-0" />
                    Duplicate keys will expand rows ({joinEstimate.explosionFactor}×). Confirm to allow Apply.
                  </span>
                </label>
              )}
            </Card>
          )}
        </div>
      )}

      {/* Output Name + Preview & Apply Action Strip */}
      <Card radius="md" surface="subtle" padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1 max-w-[360px]">
            <Input
              label="Output table name"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              placeholder={
                mode === 'join'
                  ? 'Joined dataset'
                  : mode === 'append'
                    ? 'Stacked dataset'
                    : 'Merged records'
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {lastMergeConflicts.length > 0 && mode === 'merge' && (
              <Button
                variant="secondary"
                size="md"
                shape="pill"
                onClick={() => setConflictsModalOpen(true)}
              >
                Inspect {lastMergeConflicts.length} conflicts
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              shape="pill"
              leadingIcon={<Layers className="h-4 w-4" />}
              disabled={previewLoading}
              onClick={() => void handleRefreshPreview()}
            >
              Preview 50 rows
            </Button>
            <Button
              variant="primary"
              size="md"
              shape="pill"
              trailingIcon={<ArrowRight className="h-4 w-4" />}
              chipArrow
              disabled={
                applying ||
                (mode === 'join' &&
                  Boolean(joinEstimate?.requiresConfirmation) &&
                  !confirmedExplosion)
              }
              onClick={() => void handleApply()}
            >
              {applying ? 'Combining…' : 'Create combined table'}
            </Button>
          </div>
        </div>
      </Card>

      <PreviewTableCard
        preview={preview}
        loading={previewLoading}
        error={previewError}
        warnings={plan?.warnings ?? []}
        emptyMessage="Click Preview 50 rows to verify columns, matching keys, and duplicate flags before creating the table."
      />

      <Modal
        open={conflictsModalOpen}
        onClose={() => setConflictsModalOpen(false)}
        title="Merge field conflicts resolved"
        description={`${lastMergeConflicts.length.toLocaleString()} differing fields encountered between Table A and Table B.`}
        maxWidthClass="max-w-[700px]"
      >
        <div className="max-h-[55dvh] overflow-y-auto overflow-x-auto rounded-[var(--radius-control)] border border-[var(--line)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface-2)]">
                <th className="px-3 py-2 font-medium text-[var(--ink)]">Key</th>
                <th className="px-3 py-2 font-medium text-[var(--ink)]">Column</th>
                <th className="px-3 py-2 font-medium text-[var(--ink)]">Table A</th>
                <th className="px-3 py-2 font-medium text-[var(--ink)]">Table B</th>
                <th className="px-3 py-2 font-medium text-[var(--ink)]">Chosen</th>
              </tr>
            </thead>
            <tbody>
              {lastMergeConflicts.slice(0, 200).map((c, idx) => {
                const leftCand = c.candidates.find((cand) => cand.sourceSlot === 'left');
                const rightCand = c.candidates.find((cand) => cand.sourceSlot === 'right');
                return (
                  <tr key={idx} className="border-b border-[var(--line)] last:border-b-0">
                    <td className="px-3 py-2 font-mono text-[12px] text-[var(--ink-2)]">{c.keyDisplay}</td>
                    <td className="px-3 py-2 font-medium text-[var(--ink)]">{c.columnName}</td>
                    <td className="px-3 py-2 text-[var(--ink-2)]">
                      {leftCand?.value === null || leftCand?.value === undefined ? '—' : String(leftCand.value)}
                    </td>
                    <td className="px-3 py-2 text-[var(--ink-2)]">
                      {rightCand?.value === null || rightCand?.value === undefined ? '—' : String(rightCand.value)}
                    </td>
                    <td className="px-3 py-2 font-medium text-[var(--lime)]">
                      <span className="inline-flex items-center gap-1">
                        <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                        {c.chosenSourceSlot === 'left' ? 'Table A' : 'Table B'} ({String(c.chosenValue)})
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}
