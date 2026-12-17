import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArchiveRestore,
  ChevronRight,
  Download,
  Eraser,
  FolderUp,
  History,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { ColumnId, DatasetId } from '../../../engine/types';
import type {
  CleaningOperationType,
  CleaningPreviewResult,
  SuggestedFix,
} from '../../../engine/cleaning/types';
import { buildRecipeFromPipeline } from '../../../engine/cleaning/recipes';
import {
  createEmptyCleaningState,
  useWorkbenchStore,
} from '../../../store/workbenchStore';
import { workerManager } from '../../../workers/workerManager';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Segmented,
  Select,
  Sheet,
  Switch,
  toast,
} from '../../ui';
import {
  buildDefaultConfigForOperation,
  getOperationMeta,
  OPERATION_CATALOG,
  OPERATION_GROUPS,
} from './operationCatalog';
import { OperationConfigForm } from './OperationConfigForm';
import { PreviewPanel } from './PreviewPanel';
import {
  ExportCleanModal,
  RemovedRowsModal,
  SaveRecipeModal,
} from './CleanModals';

const ROW_HEIGHT = 38;
const COL_WIDTH = 168;
const ROW_NUM_WIDTH = 66;

type TabletTab = 'operations' | 'grid' | 'configure' | 'history';
type MobileSheetStage = 'choose' | 'configure' | 'preview';

export function CleanWorkspaceView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const cleaningByDatasetId = useWorkbenchStore((s) => s.cleaningByDatasetId);

  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const applyCleaningStep = useWorkbenchStore((s) => s.applyCleaningStep);
  const undoCleaning = useWorkbenchStore((s) => s.undoCleaning);
  const redoCleaning = useWorkbenchStore((s) => s.redoCleaning);
  const jumpToCleaningStep = useWorkbenchStore((s) => s.jumpToCleaningStep);
  const resetCleaningToOriginal = useWorkbenchStore((s) => s.resetCleaningToOriginal);
  const setShowOriginal = useWorkbenchStore((s) => s.setShowOriginal);
  const refreshCleaningSuggestions = useWorkbenchStore(
    (s) => s.refreshCleaningSuggestions,
  );
  const saveRecipe = useWorkbenchStore((s) => s.saveRecipe);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const originalDataset = useMemo(() => {
    if (activeDatasetId && datasets[activeDatasetId]) {
      return datasets[activeDatasetId];
    }
    return loadedDatasets[0] ?? null;
  }, [activeDatasetId, datasets, loadedDatasets]);

  const cleaningState = useMemo(() => {
    if (!originalDataset) {
      return createEmptyCleaningState();
    }
    return (
      cleaningByDatasetId[originalDataset.meta.id] ?? createEmptyCleaningState()
    );
  }, [cleaningByDatasetId, originalDataset]);

  const currentDerivedDataset = cleaningState.derived?.dataset ?? originalDataset;
  const displayedDataset = cleaningState.showOriginal
    ? originalDataset
    : currentDerivedDataset;

  const currentRowOriginIndices = useMemo(() => {
    if (cleaningState.derived?.rowOriginIndices) {
      return cleaningState.derived.rowOriginIndices;
    }
    if (!originalDataset) {
      return [];
    }
    return Array.from({ length: originalDataset.rowCount }, (_, i) => i);
  }, [cleaningState.derived, originalDataset]);

  const changedKeySet = useMemo(
    () => new Set(cleaningState.derived?.changedCellKeys ?? []),
    [cleaningState.derived],
  );

  const lastFlashKeySet = useMemo(
    () => new Set(cleaningState.derived?.lastAppliedCellKeys ?? []),
    [cleaningState.derived],
  );

  const [flashActive, setFlashActive] = useState(false);
  useEffect(() => {
    if (cleaningState.flashTrigger === 0) {
      return;
    }
    setFlashActive(true);
    const timer = window.setTimeout(() => setFlashActive(false), 600);
    return () => window.clearTimeout(timer);
  }, [cleaningState.flashTrigger]);

  useEffect(() => {
    if (originalDataset && cleaningState.suggestions.length === 0) {
      void refreshCleaningSuggestions(originalDataset.meta.id);
    }
  }, [originalDataset, cleaningState.suggestions.length, refreshCleaningSuggestions]);

  const [opSearch, setOpSearch] = useState('');
  const [selectedOp, setSelectedOp] = useState<CleaningOperationType>('trim');
  const [targetColumnIds, setTargetColumnIds] = useState<ColumnId[]>([]);
  const [config, setConfig] = useState<Record<string, unknown>>({ mode: 'both' });
  const [emptyColsConfirmed, setEmptyColsConfirmed] = useState(false);

  const [preview, setPreview] = useState<CleaningPreviewResult | null>(null);
  const [previewComputing, setPreviewComputing] = useState(false);
  const [applyingStep, setApplyingStep] = useState(false);

  const [tabletTab, setTabletTab] = useState<TabletTab>('grid');
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileStage, setMobileStage] = useState<MobileSheetStage>('choose');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [saveRecipeOpen, setSaveRecipeOpen] = useState(false);
  const [removedTrayOpen, setRemovedTrayOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    if (!currentDerivedDataset) {
      setTargetColumnIds([]);
      return;
    }
    const validIds = targetColumnIds.filter((id) =>
      Boolean(currentDerivedDataset.columnsById[id]),
    );
    if (validIds.length === 0 && currentDerivedDataset.meta.columns[0]) {
      const firstId = currentDerivedDataset.meta.columns[0].id;
      setTargetColumnIds([firstId]);
      setConfig(
        buildDefaultConfigForOperation(selectedOp, currentDerivedDataset, [firstId]),
      );
    } else if (validIds.length !== targetColumnIds.length) {
      setTargetColumnIds(validIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentDerivedDataset?.meta.id, currentDerivedDataset?.meta.columns.length]);

  const selectOperation = useCallback(
    (
      nextOp: CleaningOperationType,
      overrideCols?: ColumnId[],
      overrideConfig?: Record<string, unknown>,
    ) => {
      if (!currentDerivedDataset) {
        return;
      }
      const meta = getOperationMeta(nextOp);
      let cols = overrideCols ?? targetColumnIds;
      if (cols.length === 0 && currentDerivedDataset.meta.columns[0]) {
        cols = [currentDerivedDataset.meta.columns[0].id];
      }
      if (meta.targetMode === 'single-column' && cols.length > 1) {
        cols = [cols[0]!];
      }
      setSelectedOp(nextOp);
      setTargetColumnIds(cols);
      setConfig(
        overrideConfig ??
          buildDefaultConfigForOperation(nextOp, currentDerivedDataset, cols),
      );
      setEmptyColsConfirmed(false);
      setTabletTab('configure');
    },
    [currentDerivedDataset, targetColumnIds],
  );

  const handleApplySuggestion = (suggestion: SuggestedFix) => {
    selectOperation(
      suggestion.operationType,
      suggestion.targetColumnIds,
      suggestion.config,
    );
    setMobileStage('configure');
    setMobileSheetOpen(true);
    toast('Loaded suggested fix for preview', {
      description: 'Review the sample changes and click Apply step when ready.',
      tone: 'info',
    });
  };

  useEffect(() => {
    if (!currentDerivedDataset) {
      setPreview(null);
      return;
    }

    let cancelled = false;
    setPreviewComputing(true);

    const timer = window.setTimeout(() => {
      void workerManager
        .previewCleaningOperation({
          dataset: currentDerivedDataset,
          rowOriginIndices: currentRowOriginIndices,
          operationType: selectedOp,
          targetColumnIds,
          config,
        })
        .then((res) => {
          if (!cancelled) {
            setPreview(res);
            setPreviewComputing(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreviewComputing(false);
          }
        });
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      workerManager.cancelCleaningPreview();
    };
  }, [
    currentDerivedDataset,
    currentRowOriginIndices,
    selectedOp,
    targetColumnIds,
    config,
  ]);

  useEffect(() => {
    if (!originalDataset) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          void redoCleaning(originalDataset.meta.id);
        } else {
          void undoCleaning(originalDataset.meta.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [originalDataset, redoCleaning, undoCleaning]);

  const handleApplyStep = async () => {
    if (!originalDataset || !preview || preview.error) {
      return;
    }
    setApplyingStep(true);
    try {
      await applyCleaningStep(originalDataset.meta.id, {
        operationType: selectedOp,
        targetColumnIds,
        config,
        summary: preview.summary,
        stats: preview.stats,
      });
      setMobileSheetOpen(false);
      setEmptyColsConfirmed(false);
      toast('Cleaning step applied', {
        description: preview.summary,
        tone: 'success',
        action: {
          label: 'Undo',
          onClick: () => {
            void undoCleaning(originalDataset.meta.id);
          },
        },
      });
    } finally {
      setApplyingStep(false);
    }
  };

  const handleCancelEdit = () => {
    if (!currentDerivedDataset) {
      return;
    }
    setConfig(
      buildDefaultConfigForOperation(
        selectedOp,
        currentDerivedDataset,
        targetColumnIds,
      ),
    );
    setEmptyColsConfirmed(false);
    setMobileSheetOpen(false);
  };

  const gridParentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: displayedDataset?.rowCount ?? 0,
    getScrollElement: () => gridParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const filteredCatalog = useMemo(() => {
    const q = opSearch.trim().toLowerCase();
    return OPERATION_CATALOG.filter((op) => {
      if (uiMode === 'guided' && op.expertOnly && !q) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        op.label.toLowerCase().includes(q) ||
        op.group.toLowerCase().includes(q) ||
        op.keywords.toLowerCase().includes(q) ||
        op.shortDesc.toLowerCase().includes(q)
      );
    });
  }, [opSearch, uiMode]);

  const confirmDisabledReason = useMemo(() => {
    if (selectedOp === 'remove-empty-columns' && !emptyColsConfirmed) {
      return 'Check the confirmation box above before removing empty columns.';
    }
    return null;
  }, [emptyColsConfirmed, selectedOp]);

  if (!originalDataset || !displayedDataset || !currentDerivedDataset) {
    return (
      <div className="py-10">
        <EmptyState
          icon={<Eraser className="h-6 w-6" />}
          title="No file to clean yet"
          description="Add a CSV, TSV, or XLSX file—or load the sample invoice and bank export files to try non-destructive cleaning steps."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="primary"
                size="md"
                leadingIcon={<FolderUp className="h-4 w-4" />}
                onClick={() => setActiveNav('import')}
              >
                Add files
              </Button>
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => {
                  const { invoices } = loadSampleData();
                  void refreshCleaningSuggestions(invoices.meta.id);
                }}
              >
                Load sample data
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const canUndo = cleaningState.pointer >= 0;
  const canRedo = cleaningState.pointer < cleaningState.steps.length - 1;
  const appliedSteps = cleaningState.steps.slice(0, cleaningState.pointer + 1);
  const removedCount = cleaningState.derived?.removedRows.length ?? 0;

  const renderPalette = () => (
    <div className="space-y-4">
      {uiMode === 'guided' && cleaningState.suggestions.length > 0 && (
        <div className="rounded-[var(--radius-card-md)] border border-[var(--line)] bg-[var(--lime-soft)] p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--ink)]">
            <Wand2 className="h-3.5 w-3.5 shrink-0 text-[var(--lime-deep)]" aria-hidden="true" />
            <span>Suggested fixes ({cleaningState.suggestions.length})</span>
          </div>
          <div className="space-y-1.5">
            {cleaningState.suggestions.slice(0, 5).map((sug) => (
              <button
                key={sug.id}
                type="button"
                onClick={() => handleApplySuggestion(sug)}
                className="w-full min-h-[44px] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] px-3 py-2 text-left transition-colors hover:border-[var(--ink)] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--ink)]">
                  <span className="truncate">{sug.title}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink)]" />
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--text-2)] leading-snug">
                  {sug.detail}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]"
          aria-hidden="true"
        />
        <Input
          aria-label="Search cleaning operations"
          placeholder="Search operations..."
          value={opSearch}
          onChange={(e) => setOpSearch(e.target.value)}
          className="pl-9 text-[14px] sm:text-[13px] min-h-[44px] sm:min-h-[38px]"
        />
      </div>

      <div className="space-y-3 max-h-[540px] overflow-y-auto pr-0.5">
        {OPERATION_GROUPS.map((group) => {
          const ops = filteredCatalog.filter((o) => o.group === group);
          if (ops.length === 0) {
            return null;
          }
          return (
            <div key={group} className="space-y-1">
              <div className="px-1 text-[12px] font-medium text-[var(--text-3)]">
                {group}
              </div>
              <div className="space-y-1">
                {ops.map((op) => {
                  const active = selectedOp === op.type;
                  return (
                    <button
                      key={op.type}
                      type="button"
                      onClick={() => {
                        selectOperation(op.type);
                        setMobileStage('configure');
                      }}
                      className={[
                        'flex min-h-[44px] w-full flex-col rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors cursor-pointer',
                        active
                          ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                          : 'border-transparent bg-[var(--paper-2)] text-[var(--ink)] hover:border-[var(--line)] hover:bg-[var(--white)]',
                      ].join(' ')}
                    >
                      <span className="text-[14px] sm:text-[13px] font-medium">{op.label}</span>
                      <span className="text-[12px] text-[var(--text-2)] line-clamp-1">
                        {op.shortDesc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderGrid = () => {
    const cols = displayedDataset.meta.columns;
    const totalTableWidth = ROW_NUM_WIDTH + cols.length * COL_WIDTH;
    const originList = cleaningState.showOriginal
      ? Array.from({ length: originalDataset.rowCount }, (_, i) => i)
      : currentRowOriginIndices;

    return (
      <div className="flex flex-col rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2.5 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] text-[var(--text-2)] tabular-nums">
              {displayedDataset.rowCount.toLocaleString()} rows × {cols.length} cols
            </span>
            {cleaningState.showOriginal ? (
              <Badge tone="neutral" showIcon={false}>Viewing original</Badge>
            ) : appliedSteps.length > 0 ? (
              <Badge tone="accent" showIcon={false}>
                Cleaned · {appliedSteps.length} step{appliedSteps.length === 1 ? '' : 's'}
              </Badge>
            ) : (
              <Badge tone="neutral" showIcon={false}>Original state</Badge>
            )}
          </div>

          <Switch
            label="Show original"
            checked={cleaningState.showOriginal}
            onCheckedChange={(checked) =>
              setShowOriginal(originalDataset.meta.id, checked)
            }
          />
        </div>

        <div className="scroll-fade-x">
          <div
            ref={gridParentRef}
            className="relative h-[56dvh] min-h-[360px] max-h-[600px] overflow-auto bg-[var(--white)]"
          >
            <div style={{ minWidth: `${totalTableWidth}px` }}>
              {/* Sticky Column Header */}
              <div className="sticky top-0 z-10 flex border-b border-[var(--line-strong)] bg-[var(--paper-2)] text-[13px] font-medium text-[var(--ink)]">
                <div
                  style={{ width: ROW_NUM_WIDTH }}
                  className="shrink-0 border-r border-[var(--line)] px-2 py-2.5 font-mono text-[12px] text-[var(--text-3)]"
                >
                  Row
                </div>
                {cols.map((col) => {
                  const targeted = targetColumnIds.includes(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      style={{ width: COL_WIDTH }}
                      onClick={() => {
                        const meta = getOperationMeta(selectedOp);
                        if (meta.targetMode === 'single-column') {
                          setTargetColumnIds([col.id]);
                          if (selectedOp === 'rename-column') {
                            setConfig({ ...config, newName: col.displayName });
                          }
                        } else {
                          setTargetColumnIds([col.id]);
                        }
                      }}
                      className={[
                        'flex shrink-0 items-center justify-between gap-1.5 border-r border-[var(--line)] px-3 py-2.5 text-left transition-colors cursor-pointer',
                        targeted
                          ? 'bg-[var(--lime-soft)] text-[var(--ink)] font-semibold'
                          : 'hover:bg-[var(--row-hover)]',
                      ].join(' ')}
                      title={`Target "${col.displayName}"`}
                    >
                      <span className="truncate">{col.displayName}</span>
                      <span className="shrink-0 rounded-[4px] border border-[var(--line)] bg-[var(--white)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-3)]">
                        {col.confirmedType ?? col.inferredType}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Virtualized Rows */}
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const r = vRow.index;
                  const origRowIdx = originList[r] ?? r;
                  return (
                    <div
                      key={vRow.key}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${ROW_HEIGHT}px`,
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      className="flex border-b border-[var(--line)] text-[13px] hover:bg-[var(--row-hover)]"
                    >
                      <div
                        style={{ width: ROW_NUM_WIDTH }}
                        className="shrink-0 border-r border-[var(--line)] bg-[var(--paper-2)] px-2 flex items-center font-mono text-[12px] text-[var(--text-3)] tabular-nums"
                      >
                        {origRowIdx + 1}
                      </div>
                      {cols.map((col) => {
                        const storage = displayedDataset.columnsById[col.id];
                        const raw = storage?.raw[r] ?? null;
                        const display =
                          storage?.displayText?.[r] ??
                          (raw === null || raw === undefined ? '' : String(raw));
                        const cellKey = `${origRowIdx}:${col.id}`;
                        const isChanged =
                          !cleaningState.showOriginal && changedKeySet.has(cellKey);
                        const isFlashing =
                          !cleaningState.showOriginal &&
                          flashActive &&
                          lastFlashKeySet.has(cellKey);

                        return (
                          <div
                            key={col.id}
                            style={{ width: COL_WIDTH }}
                            className={[
                              'shrink-0 border-r border-[var(--line)] px-3 flex items-center truncate transition-colors duration-300',
                              isFlashing
                                ? 'bg-[var(--lime-soft)] text-[var(--ink)] font-medium'
                                : isChanged
                                  ? 'bg-[var(--lime-soft)]/50 text-[var(--ink)]'
                                  : display === ''
                                    ? 'text-[var(--text-3)] italic'
                                    : 'text-[var(--ink)]',
                            ].join(' ')}
                            title={display || '(empty)'}
                          >
                            {display === '' ? 'empty' : display}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderConfigureAndPreview = () => (
    <div className="space-y-5 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-4">
      <OperationConfigForm
        dataset={currentDerivedDataset}
        operationType={selectedOp}
        targetColumnIds={targetColumnIds}
        onChangeTargetColumnIds={setTargetColumnIds}
        config={config}
        onChangeConfig={setConfig}
        preview={preview}
        emptyColumnsConfirmed={emptyColsConfirmed}
        onChangeEmptyColumnsConfirmed={setEmptyColsConfirmed}
      />

      <div className="border-t border-[var(--line)] pt-4">
        <PreviewPanel
          preview={preview}
          computing={previewComputing || cleaningState.computing}
          applying={applyingStep}
          confirmDisabledReason={confirmDisabledReason}
          onApply={() => void handleApplyStep()}
          onCancel={handleCancelEdit}
        />
      </div>
    </div>
  );

  const renderHistoryTimeline = () => (
    <div className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-[var(--ink)]">
          <History className="h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
          <span>Step History ({cleaningState.steps.length})</span>
          <span className="hidden sm:inline text-[13px] font-normal text-[var(--text-3)]">
            Click any step to jump backward or forward
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={!canUndo}
            leadingIcon={<Undo2 className="h-3.5 w-3.5" />}
            onClick={() => void undoCleaning(originalDataset.meta.id)}
          >
            Undo
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!canRedo}
            leadingIcon={<Redo2 className="h-3.5 w-3.5" />}
            onClick={() => void redoCleaning(originalDataset.meta.id)}
          >
            Redo
          </Button>
          <Button
            variant="quiet-danger"
            size="sm"
            disabled={cleaningState.steps.length === 0}
            leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
            onClick={() => setResetConfirmOpen(true)}
          >
            Reset
          </Button>
        </div>
      </div>

      <div className="scroll-fade-x">
        <div className="scroll-fade-x-inner flex items-stretch gap-2 pb-1">
          <button
            type="button"
            onClick={() => void jumpToCleaningStep(originalDataset.meta.id, -1)}
            className={[
              'shrink-0 rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors cursor-pointer min-w-[144px] min-h-[48px]',
              cleaningState.pointer === -1
                ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)] hover:border-[var(--line-strong)]',
            ].join(' ')}
          >
            <div className="text-[12px] font-medium text-[var(--text-3)]">Original</div>
            <div className="text-[13px] font-medium truncate">Imported snapshot</div>
          </button>

          {cleaningState.steps.map((step, idx) => {
            const isCurrent = idx === cleaningState.pointer;
            const isUndone = idx > cleaningState.pointer;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => void jumpToCleaningStep(originalDataset.meta.id, idx)}
                className={[
                  'shrink-0 rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors cursor-pointer max-w-[240px] min-w-[180px] min-h-[48px]',
                  isCurrent
                    ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                    : isUndone
                      ? 'border-dashed border-[var(--line)] bg-[var(--white)] text-[var(--text-3)] opacity-65 hover:opacity-100'
                      : 'border-[var(--line)] bg-[var(--paper-2)] text-[var(--ink)] hover:border-[var(--line-strong)]',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-3)]">
                  <span>
                    Step {idx + 1} · {step.operationType}
                  </span>
                  {isUndone && <span>undone</span>}
                </div>
                <div className="mt-0.5 text-[13px] font-medium truncate">
                  {step.summary}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {uiMode === 'guided' && (
        <Card padding="sm" surface="subtle">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[13px] font-medium text-[var(--ink)]">
                Non-destructive cleaning
              </div>
              <p className="text-[14px] text-[var(--text-2)]">
                Your original imported file stays untouched. Every step runs in a background worker—inspect the live preview first, or click any step in History to jump backward and forward.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {loadedDatasets.length > 1 ? (
            <div className="w-full sm:w-[260px]">
              <Select
                aria-label="Active file to clean"
                value={originalDataset.meta.id}
                onChange={(e) => setActiveDatasetId(e.target.value as DatasetId)}
                options={loadedDatasets.map((ds) => ({
                  value: ds.meta.id,
                  label: `${ds.meta.sourceFilename}${ds.meta.sheetName ? ` (${ds.meta.sheetName})` : ''}`,
                }))}
              />
            </div>
          ) : (
            <div className="min-w-0">
              <h1 className="truncate font-display text-[22px] font-semibold tracking-tight text-[var(--ink)]">
                Clean · {originalDataset.meta.sourceFilename}
              </h1>
              <p className="text-[14px] text-[var(--text-2)]">
                Non-destructive cleaning steps
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<ArchiveRestore className="h-3.5 w-3.5" />}
            onClick={() => setRemovedTrayOpen(true)}
          >
            Removed rows ({removedCount})
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={appliedSteps.length === 0}
            leadingIcon={<Save className="h-3.5 w-3.5" />}
            onClick={() => setSaveRecipeOpen(true)}
          >
            Save steps
          </Button>
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<Download className="h-3.5 w-3.5" />}
            onClick={() => setExportModalOpen(true)}
          >
            Download cleaned
          </Button>
        </div>
      </div>

      {/* MOBILE VIEW (< 768px): Single column Grid + History + Bottom Sheet flow */}
      <div className="space-y-4 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="primary"
            size="md"
            className="flex-1"
            leadingIcon={<Eraser className="h-4 w-4" />}
            onClick={() => {
              setMobileStage('choose');
              setMobileSheetOpen(true);
            }}
          >
            Clean & transform
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUndo}
            aria-label="Undo"
            onClick={() => void undoCleaning(originalDataset.meta.id)}
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canRedo}
            aria-label="Redo"
            onClick={() => void redoCleaning(originalDataset.meta.id)}
          >
            <Redo2 className="h-4 w-4" />
          </Button>
        </div>

        {renderGrid()}
        {renderHistoryTimeline()}
      </div>

      {/* TABLET VIEW (768px – 1279px) */}
      <div className="hidden md:block xl:hidden space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Segmented
            ariaLabel="Cleaning workspace panels"
            value={tabletTab}
            onChange={setTabletTab}
            options={[
              { value: 'grid', label: 'Data Grid' },
              { value: 'operations', label: 'Operations' },
              { value: 'configure', label: 'Configure & Preview' },
              { value: 'history', label: `History (${cleaningState.steps.length})` },
            ]}
          />
        </div>

        {tabletTab === 'grid' && renderGrid()}
        {tabletTab === 'operations' && (
          <div className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-4">
            {renderPalette()}
          </div>
        )}
        {tabletTab === 'configure' && renderConfigureAndPreview()}
        {tabletTab === 'history' && renderHistoryTimeline()}
      </div>

      {/* DESKTOP 3-PANE VIEW (>= 1280px) */}
      <div className="hidden xl:grid xl:grid-cols-[260px_minmax(0,1fr)_355px] xl:gap-4 xl:items-start">
        <aside
          aria-label="Cleaning operations palette"
          className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-3.5"
        >
          {renderPalette()}
        </aside>

        <div className="min-w-0 space-y-4">
          {renderGrid()}
          {renderHistoryTimeline()}
        </div>

        <aside aria-label="Operation configuration and live preview" className="min-w-0">
          {renderConfigureAndPreview()}
        </aside>
      </div>

      {/* Mobile Multi-Stage Bottom Sheet */}
      <Sheet
        open={mobileSheetOpen}
        onClose={() => setMobileSheetOpen(false)}
        title={
          mobileStage === 'choose'
            ? 'Choose cleaning operation'
            : mobileStage === 'configure'
              ? getOperationMeta(selectedOp).label
              : 'Preview & apply step'
        }
      >
        <div className="space-y-4">
          <Segmented
            ariaLabel="Mobile cleaning flow step"
            value={mobileStage}
            onChange={setMobileStage}
            options={[
              { value: 'choose', label: '1. Choose' },
              { value: 'configure', label: '2. Configure' },
              { value: 'preview', label: '3. Preview' },
            ]}
          />

          {mobileStage === 'choose' && renderPalette()}

          {mobileStage === 'configure' && (
            <div className="space-y-4">
              <OperationConfigForm
                dataset={currentDerivedDataset}
                operationType={selectedOp}
                targetColumnIds={targetColumnIds}
                onChangeTargetColumnIds={setTargetColumnIds}
                config={config}
                onChangeConfig={setConfig}
                preview={preview}
                emptyColumnsConfirmed={emptyColsConfirmed}
                onChangeEmptyColumnsConfirmed={setEmptyColsConfirmed}
              />
              <Button
                variant="primary"
                size="md"
                className="w-full"
                onClick={() => setMobileStage('preview')}
              >
                Continue to Preview
              </Button>
            </div>
          )}

          {mobileStage === 'preview' && (
            <PreviewPanel
              preview={preview}
              computing={previewComputing || cleaningState.computing}
              applying={applyingStep}
              confirmDisabledReason={confirmDisabledReason}
              onApply={() => void handleApplyStep()}
              onCancel={handleCancelEdit}
            />
          )}
        </div>
      </Sheet>

      {/* Modals */}
      <ExportCleanModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        dataset={originalDataset}
        derived={
          cleaningState.derived ?? {
            dataset: originalDataset,
            rowOriginIndices: currentRowOriginIndices,
            removedRows: [],
            rowsRequiringReview: [],
            changedCellKeys: [],
            lastAppliedCellKeys: [],
            stepStatsByStepId: {},
          }
        }
        appliedSteps={appliedSteps}
      />

      <SaveRecipeModal
        open={saveRecipeOpen}
        onClose={() => setSaveRecipeOpen(false)}
        defaultName={`${originalDataset.meta.sourceFilename.replace(/\.[^.]+$/, '')} cleanup`}
        stepCount={appliedSteps.length}
        onSave={(name, notes) => {
          const recipe = buildRecipeFromPipeline({
            name,
            compatibilityNotes: notes,
            originalDataset,
            appliedSteps,
          });
          saveRecipe(recipe);
          toast('Cleaning steps saved', {
            description: `"${recipe.name}" saved locally as configuration only.`,
            tone: 'success',
          });
        }}
      />

      <RemovedRowsModal
        open={removedTrayOpen}
        onClose={() => setRemovedTrayOpen(false)}
        removedRows={cleaningState.derived?.removedRows ?? []}
      />

      <Modal
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset to original file?"
        description="This clears every cleaning step in the timeline and restores the unmodified imported snapshot."
      >
        <div className="flex justify-end gap-2.5 pt-2">
          <Button
            variant="ghost"
            size="md"
            onClick={() => setResetConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button
            variant="quiet-danger"
            size="md"
            leadingIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => {
              void resetCleaningToOriginal(originalDataset.meta.id);
              setResetConfirmOpen(false);
              toast('Reset to original snapshot', { tone: 'info' });
            }}
          >
            Reset steps
          </Button>
        </div>
      </Modal>
    </div>
  );
}
