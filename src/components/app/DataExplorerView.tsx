import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  BarChart3,
  Copy,
  FileSpreadsheet,
  FolderOpen,
  GitBranch,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { RowTraceResult } from '../../core/model/Lineage';
import type { Column, ColumnId, ColumnType } from '../../engine/types';
import { classifyScalar } from '../../engine/import/warnings';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { workerManager } from '../../workers/workerManager';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  toast,
} from '../ui';
import {
  ColumnProfileContent,
  ColumnProfileMobileSheet,
} from './ColumnProfilePanel';

type RowFilterKind = 'all' | 'empty' | 'duplicate' | 'type-conflict';

const TYPE_CHIP: Record<ColumnType, string> = {
  identifier: 'ID',
  string: 'TEXT',
  number: 'NUM',
  integer: 'INT',
  currency: 'CURR',
  date: 'DATE',
  boolean: 'BOOL',
  email: 'EMAIL',
  unknown: 'EMPTY',
};

const ROW_HEIGHT = 38;
const ROW_NUM_WIDTH = 64;

function isCellBlank(raw: unknown): boolean {
  return raw === null || raw === undefined || (typeof raw === 'string' && raw.trim().length === 0);
}

function getCellText(
  raw: string | number | boolean | null,
  displayText?: string,
): string {
  if (displayText !== undefined) {
    return displayText;
  }
  if (raw === null || raw === undefined) {
    return '';
  }
  return String(raw);
}

function scalarMatchesColumnType(raw: string | number | boolean | null, expected: ColumnType): boolean {
  if (isCellBlank(raw) || expected === 'unknown' || expected === 'string') {
    return true;
  }
  const actual = classifyScalar(raw);
  if (actual === expected) {
    return true;
  }
  if (expected === 'number' && (actual === 'integer' || actual === 'number')) {
    return true;
  }
  if (expected === 'identifier' && (actual === 'integer' || actual === 'identifier' || actual === 'string')) {
    return true;
  }
  return false;
}

export function DataExplorerView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const selectedColumnId = useWorkbenchStore((s) => s.selectedColumnId);
  const profilesByKey = useWorkbenchStore((s) => s.profilesByKey);
  const uiMode = useWorkbenchStore((s) => s.uiMode);

  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const setSelectedColumnId = useWorkbenchStore((s) => s.setSelectedColumnId);
  const setColumnProfile = useWorkbenchStore((s) => s.setColumnProfile);
  const removeDataset = useWorkbenchStore((s) => s.removeDataset);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const traceDatasetRow = useWorkbenchStore((s) => s.traceDatasetRow);

  const [searchQuery, setSearchQuery] = useState('');
  const [rowFilter, setRowFilter] = useState<RowFilterKind>('all');
  const [colWidths, setColWidths] = useState<Record<ColumnId, number>>({} as Record<ColumnId, number>);
  const [activeCell, setActiveCell] = useState<{ visualRow: number; colIdx: number }>({
    visualRow: 0,
    colIdx: 0,
  });
  const [desktopProfileOpen, setDesktopProfileOpen] = useState(true);
  const [mobileProfileOpen, setMobileProfileOpen] = useState(false);
  const [profilingKey, setProfilingKey] = useState<string | null>(null);
  const [showWarnings, setShowWarnings] = useState(false);
  const [rowTraceResult, setRowTraceResult] = useState<RowTraceResult | null>(null);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const activeDataset = useMemo(() => {
    if (activeDatasetId && datasets[activeDatasetId]) {
      return datasets[activeDatasetId];
    }
    return loadedDatasets[0] ?? null;
  }, [activeDatasetId, datasets, loadedDatasets]);

  const activeColumn: Column | null = useMemo(() => {
    if (!activeDataset) {
      return null;
    }
    return (
      activeDataset.meta.columns.find((c) => c.id === selectedColumnId) ??
      activeDataset.meta.columns[0] ??
      null
    );
  }, [activeDataset, selectedColumnId]);

  useEffect(() => {
    if (!activeDataset || !activeColumn) {
      return;
    }
    const key = `${activeDataset.meta.id}:${activeColumn.id}`;
    if (profilesByKey[key]) {
      return;
    }
    const storage = activeDataset.columnsById[activeColumn.id];
    if (!storage) {
      return;
    }

    let cancelled = false;
    setProfilingKey(key);
    workerManager
      .profileColumn(activeDataset.meta.id, activeColumn.id, storage)
      .then((profile) => {
        if (!cancelled) {
          setColumnProfile(profile);
          setProfilingKey((cur) => (cur === key ? null : cur));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfilingKey((cur) => (cur === key ? null : cur));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeDataset, activeColumn, profilesByKey, setColumnProfile]);

  const duplicateValueSet = useMemo(() => {
    if (rowFilter !== 'duplicate' || !activeDataset || !activeColumn) {
      return null;
    }
    const raw = activeDataset.columnsById[activeColumn.id]?.raw ?? [];
    const seen = new Set<string>();
    const dups = new Set<string>();
    for (let i = 0; i < raw.length; i += 1) {
      const cell = raw[i];
      if (isCellBlank(cell)) {
        continue;
      }
      const key = String(cell).trim();
      if (seen.has(key)) {
        dups.add(key);
      } else {
        seen.add(key);
      }
    }
    return dups;
  }, [rowFilter, activeDataset, activeColumn]);

  const filteredRowIndices = useMemo<number[]>(() => {
    if (!activeDataset) {
      return [];
    }
    const rowCount = activeDataset.rowCount;
    const cols = activeDataset.meta.columns;
    const q = searchQuery.trim().toLowerCase();
    const targetColId = activeColumn?.id ?? cols[0]?.id;
    const targetType = activeColumn?.confirmedType ?? activeColumn?.inferredType ?? 'string';

    if (!q && rowFilter === 'all') {
      const all = new Array<number>(rowCount);
      for (let i = 0; i < rowCount; i += 1) {
        all[i] = i;
      }
      return all;
    }

    const result: number[] = [];
    for (let r = 0; r < rowCount; r += 1) {
      if (rowFilter === 'empty' && targetColId) {
        const val = activeDataset.columnsById[targetColId]?.raw[r] ?? null;
        if (!isCellBlank(val)) {
          continue;
        }
      } else if (rowFilter === 'duplicate' && targetColId && duplicateValueSet) {
        const val = activeDataset.columnsById[targetColId]?.raw[r] ?? null;
        if (isCellBlank(val) || !duplicateValueSet.has(String(val).trim())) {
          continue;
        }
      } else if (rowFilter === 'type-conflict' && targetColId) {
        const val = activeDataset.columnsById[targetColId]?.raw[r] ?? null;
        if (scalarMatchesColumnType(val, targetType)) {
          continue;
        }
      }

      if (q) {
        let matched = false;
        for (let c = 0; c < cols.length; c += 1) {
          const storage = activeDataset.columnsById[cols[c]!.id];
          const text = getCellText(
            storage?.raw[r] ?? null,
            storage?.displayText?.[r],
          );
          if (text.toLowerCase().includes(q)) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          continue;
        }
      }

      result.push(r);
    }

    return result;
  }, [activeDataset, activeColumn, searchQuery, rowFilter, duplicateValueSet]);

  useEffect(() => {
    setActiveCell({ visualRow: 0, colIdx: 0 });
  }, [activeDataset?.meta.id, searchQuery, rowFilter]);

  const rowVirtualizer = useVirtualizer({
    count: filteredRowIndices.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 14,
  });

  const getColWidth = useCallback(
    (colId: ColumnId) => colWidths[colId] ?? 172,
    [colWidths],
  );

  const totalGridWidth = useMemo(() => {
    if (!activeDataset) {
      return 600;
    }
    return (
      ROW_NUM_WIDTH +
      activeDataset.meta.columns.reduce((sum, col) => sum + getColWidth(col.id), 0)
    );
  }, [activeDataset, getColWidth]);

  const startResize = (colId: ColumnId, e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = getColWidth(colId);

    const onMove = (moveEv: PointerEvent) => {
      const nextWidth = Math.max(110, Math.min(480, startWidth + (moveEv.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [colId]: nextWidth }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const inspectedCellInfo = useMemo(() => {
    if (!activeDataset || filteredRowIndices.length === 0) {
      return null;
    }
    const clampedVisualRow = Math.min(activeCell.visualRow, filteredRowIndices.length - 1);
    const sourceRowIdx = filteredRowIndices[clampedVisualRow];
    const col = activeDataset.meta.columns[activeCell.colIdx];
    if (sourceRowIdx === undefined || !col) {
      return null;
    }
    const storage = activeDataset.columnsById[col.id];
    const raw = storage?.raw[sourceRowIdx] ?? null;
    const displayText = storage?.displayText?.[sourceRowIdx];
    const formula = storage?.formula?.[sourceRowIdx];
    return {
      sourceRowIdx,
      col,
      raw,
      displayText,
      formula,
      text: getCellText(raw, displayText),
    };
  }, [activeDataset, filteredRowIndices, activeCell]);

  const copyCellValue = useCallback(() => {
    if (!inspectedCellInfo) {
      return;
    }
    const val = inspectedCellInfo.text || '';
    void navigator.clipboard?.writeText(val).then(() => {
      toast('Cell copied', {
        description: val.length > 0 ? `"${val.slice(0, 60)}"` : '(empty cell)',
        tone: 'info',
      });
    });
  }, [inspectedCellInfo]);

  const copyActiveRow = useCallback(() => {
    if (!activeDataset || !inspectedCellInfo) {
      return;
    }
    const rowIdx = inspectedCellInfo.sourceRowIdx;
    const values = activeDataset.meta.columns.map((c) => {
      const s = activeDataset.columnsById[c.id];
      return getCellText(s?.raw[rowIdx] ?? null, s?.displayText?.[rowIdx]);
    });
    const tsv = values.join('\t');
    void navigator.clipboard?.writeText(tsv).then(() => {
      toast(`Row ${rowIdx + 1} copied`, {
        description: `${values.length} columns copied as tab-separated values.`,
        tone: 'info',
      });
    });
  }, [activeDataset, inspectedCellInfo]);

  const handleGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!activeDataset || filteredRowIndices.length === 0) {
      return;
    }
    const maxRow = filteredRowIndices.length - 1;
    const maxCol = Math.max(0, activeDataset.meta.columns.length - 1);

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copyCellValue();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextRow = Math.min(maxRow, activeCell.visualRow + 1);
      setActiveCell((prev) => ({ ...prev, visualRow: nextRow }));
      rowVirtualizer.scrollToIndex(nextRow, { align: 'auto' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextRow = Math.max(0, activeCell.visualRow - 1);
      setActiveCell((prev) => ({ ...prev, visualRow: nextRow }));
      rowVirtualizer.scrollToIndex(nextRow, { align: 'auto' });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextCol = Math.min(maxCol, activeCell.colIdx + 1);
      setActiveCell((prev) => ({ ...prev, colIdx: nextCol }));
      const nextColumnObj = activeDataset.meta.columns[nextCol];
      if (nextColumnObj) {
        setSelectedColumnId(nextColumnObj.id);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextCol = Math.max(0, activeCell.colIdx - 1);
      setActiveCell((prev) => ({ ...prev, colIdx: nextCol }));
      const nextColumnObj = activeDataset.meta.columns[nextCol];
      if (nextColumnObj) {
        setSelectedColumnId(nextColumnObj.id);
      }
    }
  };

  if (!activeDataset) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <p className="text-label-subtle">Explorer</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">Data Explorer</h1>
        </div>
        <EmptyState
          icon={<FileSpreadsheet className="h-5 w-5" />}
          title="No file loaded in memory"
          description="Add a CSV, TSV, or XLSX spreadsheet—or load our 300-row sample datasets—to inspect rows and column profiles."
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <Button
                variant="primary"
                size="md"
                leadingIcon={<FolderOpen className="h-4 w-4" />}
                onClick={() => setActiveNav('import')}
              >
                Add files
              </Button>
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => {
                  loadSampleData();
                  toast('Sample files loaded', {
                    description: 'Sample data. Nothing is uploaded.',
                    tone: 'success',
                  });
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

  const profileKey = activeColumn ? `${activeDataset.meta.id}:${activeColumn.id}` : '';
  const activeProfile = profileKey ? profilesByKey[profileKey] : undefined;
  const virtualRows = rowVirtualizer.getVirtualItems();

  return (
    <div className="flex flex-col gap-4">
      {/* Header & File Switcher Tabs */}
      <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-label-subtle">Explorer</p>
            <h1 className="mt-1 truncate font-display text-[22px] font-semibold tracking-tight text-[var(--ink)]">
              {activeDataset.meta.sourceFilename}
              {activeDataset.meta.sheetName ? ` · ${activeDataset.meta.sheetName}` : ''}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeDataset.meta.provenance.importedVia === 'sample' && (
              <Badge tone="accent" showIcon={false}>
                Sample data. Nothing is uploaded.
              </Badge>
            )}
            {activeDataset.meta.warnings.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<AlertTriangle className="h-3.5 w-3.5 text-[var(--cat-differs-ink)]" />}
                onClick={() => setShowWarnings((w) => !w)}
              >
                {activeDataset.meta.warnings.length} notice
                {activeDataset.meta.warnings.length === 1 ? '' : 's'}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="lg:hidden"
              leadingIcon={<BarChart3 className="h-3.5 w-3.5" />}
              onClick={() => setMobileProfileOpen(true)}
            >
              Column profile
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="hidden lg:inline-flex"
              leadingIcon={<BarChart3 className="h-3.5 w-3.5" />}
              onClick={() => setDesktopProfileOpen((v) => !v)}
            >
              {desktopProfileOpen ? 'Hide profile' : 'Column profile'}
            </Button>
          </div>
        </div>

        {/* File / Sheet switcher tabs */}
        <div
          role="tablist"
          aria-label="Loaded files"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {loadedDatasets.map((ds) => {
            const selected = ds.meta.id === activeDataset.meta.id;
            return (
              <div
                key={ds.meta.id}
                className={[
                  'inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border pl-3.5 pr-1.5 py-1 text-[14px] sm:text-[13px] transition-colors',
                  selected
                    ? 'border-[var(--ink)] bg-[var(--lime-soft)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)] hover:border-[var(--line-strong)]',
                ].join(' ')}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveDatasetId(ds.meta.id)}
                  className="min-h-[38px] sm:min-h-[30px] cursor-pointer whitespace-nowrap"
                >
                  {ds.meta.sourceFilename}
                  {ds.meta.sheetName ? ` · ${ds.meta.sheetName}` : ''}
                  <span className="ml-1.5 font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                    ({ds.rowCount.toLocaleString()})
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Close ${ds.meta.sourceFilename}`}
                  onClick={() => removeDataset(ds.meta.id)}
                  className="flex h-8 w-8 sm:h-6 sm:w-6 items-center justify-center rounded-full hover:bg-[var(--white)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
          <Button variant="ghost" size="sm" onClick={() => setActiveNav('import')}>
            + Add files
          </Button>
        </div>
      </div>

      {showWarnings && activeDataset.meta.warnings.length > 0 && (
        <Card radius="md" elevation={1} surface="subtle" padding="sm">
          <div className="flex items-start justify-between gap-3">
            <ul className="min-w-0 space-y-1 text-[14px] text-[var(--text-2)]">
              {activeDataset.meta.warnings.map((w) => (
                <li key={w.id} className="wrap-anywhere">
                  <span className="font-mono text-[12px] text-[var(--cat-differs-ink)]">
                    [{w.code}]
                  </span>{' '}
                  {w.message}
                </li>
              ))}
            </ul>
            <button
              type="button"
              aria-label="Close notices"
              onClick={() => setShowWarnings(false)}
              className="flex min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] shrink-0 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--white)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </Card>
      )}

      {uiMode === 'guided' && (
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-4 py-3 text-[14px] text-[var(--text-2)]">
          Click any column header to inspect its profile, value types, duplicates, and leading zeros. Use arrow keys to step across cells.
        </div>
      )}

      {/* Search & Filters toolbar */}
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px_auto] md:items-end">
        <Input
          aria-label="Search rows"
          placeholder="Search any value across loaded columns..."
          leadingIcon={<Search className="h-4 w-4" />}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          trailingSlot={
            searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--paper-2)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : undefined
          }
        />

        <Select
          aria-label="Row filter"
          value={rowFilter}
          onChange={(e) => setRowFilter(e.target.value as RowFilterKind)}
          options={[
            { value: 'all', label: 'Filter: All rows' },
            {
              value: 'empty',
              label: `Empty in "${activeColumn?.displayName ?? 'col'}"`,
            },
            {
              value: 'duplicate',
              label: `Duplicate in "${activeColumn?.displayName ?? 'col'}"`,
            },
            {
              value: 'type-conflict',
              label: `Type conflict in "${activeColumn?.displayName ?? 'col'}"`,
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            leadingIcon={<Copy className="h-3.5 w-3.5" />}
            disabled={!inspectedCellInfo}
            onClick={copyCellValue}
          >
            Copy cell
          </Button>
          <Button
            variant="ghost"
            size="md"
            disabled={!inspectedCellInfo}
            onClick={copyActiveRow}
          >
            Copy row
          </Button>
        </div>
      </div>

      {/* Virtualized Table + Desktop Column Profile Panel */}
      <div className="flex min-w-0 items-start gap-4">
        <div className="min-w-0 flex-1 overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] shadow-[var(--shadow-1)]">
          <div className="scroll-fade-x">
            <div
              ref={scrollParentRef}
              tabIndex={0}
              onKeyDown={handleGridKeyDown}
              aria-label={`Data grid for ${activeDataset.meta.sourceFilename}`}
              className="h-[58dvh] min-h-[360px] max-h-[600px] w-full overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
            >
              <div style={{ width: `${totalGridWidth}px`, minWidth: '100%' }}>
                {/* Sticky Header Row */}
                <div
                  className="sticky top-0 z-20 flex border-b border-[var(--line)] bg-[var(--paper-2)]"
                  style={{ minHeight: '44px' }}
                >
                  <div
                    className="sticky left-0 z-30 flex shrink-0 items-center justify-center border-r border-[var(--line)] bg-[var(--paper-2)] font-mono text-[12px] font-medium text-[var(--text-3)]"
                    style={{ width: `${ROW_NUM_WIDTH}px` }}
                  >
                    #
                  </div>

                  {activeDataset.meta.columns.map((col, colIdx) => {
                    const width = getColWidth(col.id);
                    const isColSelected = activeColumn?.id === col.id;
                    const typeChip = TYPE_CHIP[col.confirmedType ?? col.inferredType];
                    return (
                      <div
                        key={col.id}
                        style={{ width: `${width}px` }}
                        className={[
                          'relative flex shrink-0 items-center justify-between gap-2 border-r border-[var(--line)] px-3 py-2 select-none',
                          isColSelected
                            ? 'bg-[var(--lime-soft)] text-[var(--ink)]'
                            : 'hover:bg-[var(--row-hover)] text-[var(--ink)]',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedColumnId(col.id);
                            setActiveCell((prev) => ({ ...prev, colIdx }));
                          }}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                          title={`${col.displayName} (${col.inferredType})`}
                        >
                          <span className="truncate text-[13px] font-semibold">
                            {col.displayName}
                          </span>
                          <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--white)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-3)]">
                            {typeChip}
                          </span>
                        </button>

                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Resize ${col.displayName}`}
                          onPointerDown={(e) => startResize(col.id, e)}
                          className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-[var(--ink)]/25"
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Virtualized Row Body */}
                {filteredRowIndices.length === 0 ? (
                  <div className="px-6 py-16 text-center text-[15px] text-[var(--text-2)]">
                    No rows match your current search or filter.
                  </div>
                ) : (
                  <div
                    style={{
                      height: `${rowVirtualizer.getTotalSize()}px`,
                      position: 'relative',
                    }}
                  >
                    {virtualRows.map((vRow) => {
                      const sourceRowIdx = filteredRowIndices[vRow.index]!;
                      const striped = vRow.index % 2 === 1;

                      return (
                        <div
                          key={vRow.key}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: `${vRow.size}px`,
                            transform: `translateY(${vRow.start}px)`,
                          }}
                          className={[
                            'flex border-b border-[var(--line)] transition-colors',
                            striped ? 'bg-[var(--paper)]' : 'bg-[var(--white)]',
                            'hover:bg-[var(--row-hover)]',
                          ].join(' ')}
                        >
                          {/* Sticky row number */}
                          <div
                            style={{ width: `${ROW_NUM_WIDTH}px` }}
                            className="sticky left-0 z-10 flex shrink-0 items-center justify-center border-r border-[var(--line)] bg-[var(--paper-2)] font-mono text-[12px] text-[var(--text-3)] tabular-nums"
                          >
                            {sourceRowIdx + 1}
                          </div>

                          {activeDataset.meta.columns.map((col, colIdx) => {
                            const width = getColWidth(col.id);
                            const storage = activeDataset.columnsById[col.id];
                            const raw = storage?.raw[sourceRowIdx] ?? null;
                            const displayText = storage?.displayText?.[sourceRowIdx];
                            const formula = storage?.formula?.[sourceRowIdx];
                            const blank = isCellBlank(raw);
                            const text = getCellText(raw, displayText);
                            const isFocused =
                              activeCell.visualRow === vRow.index &&
                              activeCell.colIdx === colIdx;

                            return (
                              <div
                                key={col.id}
                                style={{ width: `${width}px` }}
                                onClick={() => {
                                  setActiveCell({ visualRow: vRow.index, colIdx });
                                  setSelectedColumnId(col.id);
                                }}
                                title={
                                  formula
                                    ? `Value: ${text} | Formula: ${formula} (not executed)`
                                    : blank
                                      ? 'Empty cell'
                                      : text
                                }
                                className={[
                                  'flex shrink-0 items-center justify-between gap-1.5 border-r border-[var(--line)] px-3 text-[13px] cursor-pointer select-text',
                                  blank ? 'hatch-missing-key' : '',
                                  isFocused
                                    ? 'ring-2 ring-inset ring-[var(--ink)] bg-[var(--lime-soft)]'
                                    : '',
                                ].join(' ')}
                              >
                                {blank ? (
                                  <span className="font-mono text-[11px] text-[var(--cat-missing-key-ink)]">
                                    Empty
                                  </span>
                                ) : (
                                  <span className="min-w-0 truncate text-[var(--ink)] tabular-nums">
                                    {text}
                                  </span>
                                )}

                                {formula && (
                                  <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--paper-2)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-2)]">
                                    formula
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Cell inspector & Footer counts */}
          <div className="flex flex-col gap-2 border-t border-[var(--line)] bg-[var(--paper-2)] px-4 py-3 text-[13px] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] text-[var(--text-3)] tabular-nums">
              <span>
                Showing {filteredRowIndices.length.toLocaleString()} of{' '}
                {activeDataset.rowCount.toLocaleString()} rows
              </span>
              <span>·</span>
              <span>{activeDataset.meta.columns.length} columns</span>
            </div>

            {inspectedCellInfo && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-[var(--ink)]">
                <span className="shrink-0 font-mono text-[12px] text-[var(--text-3)]">
                  Row {inspectedCellInfo.sourceRowIdx + 1} · {inspectedCellInfo.col.displayName}:
                </span>
                <span className="truncate font-mono text-[var(--ink)]" title={inspectedCellInfo.text}>
                  {inspectedCellInfo.text || '(empty)'}
                </span>
                {inspectedCellInfo.formula && (
                  <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--white)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text-2)]">
                    {inspectedCellInfo.formula}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const traced = traceDatasetRow(
                      activeDataset.meta.id,
                      inspectedCellInfo.sourceRowIdx,
                    );
                    if (traced) {
                      setRowTraceResult(traced);
                    }
                  }}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-2.5 text-[12px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <GitBranch className="h-3 w-3" aria-hidden="true" />
                  Trace source
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Column Profile Panel */}
        {desktopProfileOpen && activeColumn && (
          <aside
            aria-label="Column profile"
            className="hidden lg:block w-[320px] shrink-0 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-4 shadow-[var(--shadow-1)]"
          >
            <ColumnProfileContent
              dataset={activeDataset}
              column={activeColumn}
              profile={activeProfile}
              loading={profilingKey === profileKey}
              onClose={() => setDesktopProfileOpen(false)}
            />
          </aside>
        )}
      </div>

      {/* Mobile Column Profile Bottom Sheet */}
      {activeColumn && (
        <ColumnProfileMobileSheet
          open={mobileProfileOpen}
          onClose={() => setMobileProfileOpen(false)}
          dataset={activeDataset}
          column={activeColumn}
          profile={activeProfile}
          loading={profilingKey === profileKey}
        />
      )}

      {/* Row Source Lineage Modal */}
      <Modal
        open={Boolean(rowTraceResult)}
        onClose={() => setRowTraceResult(null)}
        title="Row source lineage"
        description={
          rowTraceResult
            ? `Tracing row #${rowTraceResult.rowIndex + 1} back to its original source file.`
            : undefined
        }
      >
        {rowTraceResult && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-label-subtle">Source file origin</p>
              {rowTraceResult.sources.map((src, idx) => (
                <div
                  key={`${src.rootVersionId}-${idx}`}
                  className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5 text-[13px]"
                >
                  <p className="font-medium text-[var(--ink)]">
                    {src.filename}
                    {src.sheetName ? ` · Sheet "${src.sheetName}"` : ''}
                  </p>
                  <p className="mt-1 font-mono text-[12px] text-[var(--text-2)] tabular-nums">
                    Original spreadsheet row #{src.sourceRowNumber} (data index {src.originalRowIndex})
                  </p>
                </div>
              ))}
            </div>

            {rowTraceResult.hops.length > 0 && (
              <div className="space-y-2">
                <p className="text-label-subtle">Version chain</p>
                <ol className="space-y-1.5 text-[13px]">
                  {rowTraceResult.hops.map((hop, idx) => (
                    <li
                      key={`${hop.versionId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--white)] px-3 py-2"
                    >
                      <span className="font-medium text-[var(--ink)]">{hop.label}</span>
                      <span className="font-mono text-[11px] text-[var(--text-3)] tabular-nums">
                        {hop.versionId} · row {hop.rowIndex + 1}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button variant="primary" size="md" onClick={() => setRowTraceResult(null)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
