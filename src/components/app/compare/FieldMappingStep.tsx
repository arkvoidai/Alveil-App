import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion } from 'motion/react';
import { Check, Link2, RotateCcw, Sparkles, Unlink2 } from 'lucide-react';
import type { Column, ColumnId } from '../../../engine/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import type {
  ColumnMappingSuggestion,
  MappedColumnPair,
} from '../../../engine/reconciliation/types';
import { EASE_OUT, usePrefersReducedMotion } from '../../../design/motion';
import { Badge, Button, Card, Select, Tooltip } from '../../ui';

export interface FieldMappingStepProps {
  leftDataset: ColumnarDataset;
  rightDataset: ColumnarDataset;
  suggestions: ColumnMappingSuggestion[];
  mappings: MappedColumnPair[];
  advancedMode: boolean;
  onChangeMappings: (next: MappedColumnPair[]) => void;
  onResetSuggestions: () => void;
}

interface CurveCoords {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  accepted: boolean;
}

export function FieldMappingStep({
  leftDataset,
  rightDataset,
  suggestions,
  mappings,
  advancedMode,
  onChangeMappings,
  onResetSuggestions,
}: FieldMappingStepProps) {
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leftAnchorRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const rightAnchorRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [selectedLeftId, setSelectedLeftId] = useState<ColumnId | null>(null);
  const [draggingLeftId, setDraggingLeftId] = useState<ColumnId | null>(null);
  const [dragCursor, setDragCursor] = useState<{ x: number; y: number } | null>(null);
  const [hoveredRightId, setHoveredRightId] = useState<ColumnId | null>(null);
  const [curves, setCurves] = useState<CurveCoords[]>([]);
  const [svgSize, setSvgSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const mappingByLeftId = useMemo(() => {
    const map = new Map<ColumnId, MappedColumnPair>();
    for (const m of mappings) {
      map.set(m.leftColumnId, m);
    }
    return map;
  }, [mappings]);

  const mappingByRightId = useMemo(() => {
    const map = new Map<ColumnId, MappedColumnPair>();
    for (const m of mappings) {
      map.set(m.rightColumnId, m);
    }
    return map;
  }, [mappings]);

  const suggestionByPair = useMemo(() => {
    const map = new Map<string, ColumnMappingSuggestion>();
    for (const s of suggestions) {
      map.set(`${s.leftColumnId}:${s.rightColumnId}`, s);
    }
    return map;
  }, [suggestions]);

  const pendingLowSuggestions = useMemo(() => {
    return suggestions.filter((s) => {
      if (s.confidence !== 'Low') {
        return false;
      }
      return (
        !mappingByLeftId.has(s.leftColumnId) && !mappingByRightId.has(s.rightColumnId)
      );
    });
  }, [suggestions, mappingByLeftId, mappingByRightId]);

  const unmappedLeft = useMemo(
    () => leftDataset.meta.columns.filter((c) => !mappingByLeftId.has(c.id)),
    [leftDataset.meta.columns, mappingByLeftId],
  );

  const unmappedRight = useMemo(
    () => rightDataset.meta.columns.filter((c) => !mappingByRightId.has(c.id)),
    [rightDataset.meta.columns, mappingByRightId],
  );

  const connectColumns = useCallback(
    (leftCol: Column, rightCol: Column) => {
      const filtered = mappings.filter(
        (m) => m.leftColumnId !== leftCol.id && m.rightColumnId !== rightCol.id,
      );
      const existingSug = suggestionByPair.get(`${leftCol.id}:${rightCol.id}`);
      const nextPair: MappedColumnPair = {
        id: `map-${leftCol.id}-${rightCol.id}`,
        leftColumnId: leftCol.id,
        rightColumnId: rightCol.id,
        leftColumnName: leftCol.displayName,
        rightColumnName: rightCol.displayName,
        confidence: existingSug?.confidence,
        accepted: true,
      };
      onChangeMappings([...filtered, nextPair]);
      setSelectedLeftId(null);
      setDraggingLeftId(null);
      setDragCursor(null);
      setHoveredRightId(null);
    },
    [mappings, onChangeMappings, suggestionByPair],
  );

  const removeMappingForLeft = useCallback(
    (leftId: ColumnId) => {
      onChangeMappings(mappings.filter((m) => m.leftColumnId !== leftId));
    },
    [mappings, onChangeMappings],
  );

  const recomputeCurves = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const cRect = container.getBoundingClientRect();
    setSvgSize({ width: cRect.width, height: cRect.height });

    const nextCurves: CurveCoords[] = [];
    for (const pair of mappings) {
      const leftEl = leftAnchorRefs.current[pair.leftColumnId];
      const rightEl = rightAnchorRefs.current[pair.rightColumnId];
      if (!leftEl || !rightEl) {
        continue;
      }
      const lRect = leftEl.getBoundingClientRect();
      const rRect = rightEl.getBoundingClientRect();
      // Only render curves when both anchors are stacked side-by-side horizontally
      if (rRect.left <= lRect.right + 12) {
        continue;
      }
      nextCurves.push({
        id: pair.id,
        x1: lRect.left + lRect.width / 2 - cRect.left,
        y1: lRect.top + lRect.height / 2 - cRect.top,
        x2: rRect.left + rRect.width / 2 - cRect.left,
        y2: rRect.top + rRect.height / 2 - cRect.top,
        accepted: pair.accepted,
      });
    }
    setCurves(nextCurves);
  }, [mappings]);

  useLayoutEffect(() => {
    recomputeCurves();
  }, [recomputeCurves, leftDataset.meta.columns, rightDataset.meta.columns]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const ro = new ResizeObserver(() => {
      recomputeCurves();
    });
    ro.observe(container);
    window.addEventListener('resize', recomputeCurves);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recomputeCurves);
    };
  }, [recomputeCurves]);

  // Drag-and-drop pointer listeners
  useEffect(() => {
    if (!draggingLeftId) {
      return;
    }
    const onPointerMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      setDragCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });

      let hitRight: ColumnId | null = null;
      for (const col of rightDataset.meta.columns) {
        const el = rightAnchorRefs.current[col.id]?.closest('[data-right-row]');
        if (!el) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        ) {
          hitRight = col.id;
          break;
        }
      }
      setHoveredRightId(hitRight);
    };

    const onPointerUp = () => {
      if (draggingLeftId && hoveredRightId) {
        const lCol = leftDataset.meta.columns.find((c) => c.id === draggingLeftId);
        const rCol = rightDataset.meta.columns.find((c) => c.id === hoveredRightId);
        if (lCol && rCol) {
          connectColumns(lCol, rCol);
          return;
        }
      }
      setDraggingLeftId(null);
      setDragCursor(null);
      setHoveredRightId(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [
    connectColumns,
    draggingLeftId,
    hoveredRightId,
    leftDataset.meta.columns,
    rightDataset.meta.columns,
  ]);

  const activeDragCurve = useMemo(() => {
    if (!draggingLeftId || !dragCursor || !containerRef.current) {
      return null;
    }
    const leftEl = leftAnchorRefs.current[draggingLeftId];
    if (!leftEl) {
      return null;
    }
    const cRect = containerRef.current.getBoundingClientRect();
    const lRect = leftEl.getBoundingClientRect();
    return {
      x1: lRect.left + lRect.width / 2 - cRect.left,
      y1: lRect.top + lRect.height / 2 - cRect.top,
      x2: dragCursor.x,
      y2: dragCursor.y,
    };
  }, [dragCursor, draggingLeftId]);

  const rightSelectOptions = useMemo(
    () => [
      { value: '', label: 'Not matched' },
      ...rightDataset.meta.columns.map((c) => ({
        value: c.id,
        label: c.displayName,
      })),
    ],
    [rightDataset.meta.columns],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[20px] font-medium tracking-tight text-[var(--ink)]">
            Match columns between files
          </h2>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Drag a connector from file A to file B, tap one column on each side, or pick from the menu. Low-confidence suggestions wait for your click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
            onClick={onResetSuggestions}
          >
            Re-run suggestions
          </Button>
          {mappings.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<Unlink2 className="h-3.5 w-3.5" />}
              onClick={() => onChangeMappings([])}
            >
              Clear links
            </Button>
          )}
        </div>
      </div>

      {/* Low-confidence explicit opt-in suggestions (never auto-accepted) */}
      {pendingLowSuggestions.length > 0 && (
        <Card radius="md" elevation={1} surface="subtle" padding="sm">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2 text-[14px] text-[var(--ink)]">
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--lime-deep)]" aria-hidden="true" />
              <span>
                Optional low-confidence suggestions (never auto-applied):
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingLowSuggestions.map((sug) => {
                const lCol = leftDataset.meta.columns.find(
                  (c) => c.id === sug.leftColumnId,
                );
                const rCol = rightDataset.meta.columns.find(
                  (c) => c.id === sug.rightColumnId,
                );
                if (!lCol || !rCol) {
                  return null;
                }
                return (
                  <Button
                    key={sug.id}
                    variant="secondary"
                    size="sm"
                    onClick={() => connectColumns(lCol, rCol)}
                  >
                    Accept: {lCol.displayName} ↔ {rCol.displayName}
                  </Button>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Two-Column Interactive Mapping Canvas with SVG Bezier Curves on lg+ */}
      <div ref={containerRef} className="relative min-w-0">
        {svgSize.width > 0 && (
          <svg
            aria-hidden="true"
            width={svgSize.width}
            height={svgSize.height}
            viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
            className="pointer-events-none absolute inset-0 z-10 hidden lg:block overflow-visible"
          >
            {curves.map((c) => {
              const dx = Math.max(48, Math.abs(c.x2 - c.x1) * 0.45);
              const d = `M ${c.x1} ${c.y1} C ${c.x1 + dx} ${c.y1}, ${c.x2 - dx} ${c.y2}, ${c.x2} ${c.y2}`;
              return (
                <g key={c.id}>
                  <motion.path
                    d={d}
                    fill="none"
                    stroke="var(--ink)"
                    strokeWidth={2}
                    strokeOpacity={0.85}
                    initial={reducedMotion ? false : { pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: reducedMotion ? 0 : 0.35, ease: EASE_OUT }}
                  />
                  <circle cx={c.x1} cy={c.y1} r={4} fill="var(--lime)" stroke="var(--ink)" strokeWidth={1.5} />
                  <circle cx={c.x2} cy={c.y2} r={4} fill="var(--lime)" stroke="var(--ink)" strokeWidth={1.5} />
                </g>
              );
            })}
            {activeDragCurve && (
              <path
                d={`M ${activeDragCurve.x1} ${activeDragCurve.y1} C ${activeDragCurve.x1 + 60} ${activeDragCurve.y1}, ${activeDragCurve.x2 - 60} ${activeDragCurve.y2}, ${activeDragCurve.x2} ${activeDragCurve.y2}`}
                fill="none"
                stroke="var(--lime-deep)"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
            )}
          </svg>
        )}

        <div className="grid auto-rows-auto gap-6 lg:grid-cols-[minmax(0,1fr)_88px_minmax(0,1fr)]">
          {/* File A Column List */}
          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">File A</p>
                <p className="truncate text-[15px] font-medium text-[var(--ink)]">
                  {leftDataset.meta.sourceFilename}
                </p>
              </div>
              <Badge tone="neutral" showIcon={false}>
                {leftDataset.meta.columns.length} cols
              </Badge>
            </div>

            <div className="mt-3 space-y-2.5">
              {leftDataset.meta.columns.map((col) => {
                const mapped = mappingByLeftId.get(col.id);
                const isSelected = selectedLeftId === col.id;
                const sample = col.sampleValues[0]?.displayText ?? (col.sampleValues[0]?.raw !== null && col.sampleValues[0]?.raw !== undefined ? String(col.sampleValues[0].raw) : '—');
                return (
                  <div
                    key={col.id}
                    className={[
                      'relative z-20 flex flex-col gap-2 rounded-[var(--radius-control)] border p-3 transition-colors',
                      isSelected
                        ? 'border-[var(--ink)] bg-[var(--lime-soft)]'
                        : mapped
                          ? 'border-[var(--line-strong)] bg-[var(--white)]'
                          : 'border-[var(--line)] bg-[var(--paper)]',
                    ].join(' ')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedLeftId(isSelected ? null : col.id)
                        }
                        className="min-h-[44px] min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span className="block truncate text-[14px] font-medium text-[var(--ink)]">
                          {col.displayName}
                        </span>
                        <span className="block truncate font-mono text-[12px] text-[var(--text-3)]">
                          {col.confirmedType ?? col.inferredType} · e.g. {sample}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {mapped?.confidence && (
                          <Tooltip
                            content={
                              advancedMode
                                ? `Deterministic match confidence: ${mapped.confidence}`
                                : `Suggested (${mapped.confidence.toLowerCase()} confidence)`
                            }
                          >
                            <Badge
                              tone={
                                mapped.confidence === 'High'
                                  ? 'match'
                                  : mapped.confidence === 'Medium'
                                    ? 'accent'
                                    : 'neutral'
                              }
                              showIcon={false}
                            >
                              {mapped.confidence}
                            </Badge>
                          </Tooltip>
                        )}

                        <button
                          ref={(el) => {
                            leftAnchorRefs.current[col.id] = el;
                          }}
                          type="button"
                          aria-label={`Drag connector from ${col.displayName}`}
                          onPointerDown={(e) => {
                            if (e.pointerType === 'mouse') {
                              e.preventDefault();
                              setDraggingLeftId(col.id);
                              setSelectedLeftId(col.id);
                            }
                          }}
                          onClick={() =>
                            setSelectedLeftId(isSelected ? null : col.id)
                          }
                          className={[
                            'hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors cursor-grab active:cursor-grabbing',
                            mapped
                              ? 'border-[var(--ink)] bg-[var(--lime)] text-[var(--ink)]'
                              : isSelected
                                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]'
                                : 'border-[var(--line-strong)] bg-[var(--white)] text-[var(--text-2)] hover:border-[var(--ink)]',
                          ].join(' ')}
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Keyboard & Mobile Direct Dropdown Mapping */}
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <Select
                          aria-label={`Map ${col.displayName} to column in File B`}
                          value={mapped?.rightColumnId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value as ColumnId;
                            if (!val) {
                              removeMappingForLeft(col.id);
                              return;
                            }
                            const rCol = rightDataset.meta.columns.find(
                              (c) => c.id === val,
                            );
                            if (rCol) {
                              connectColumns(col, rCol);
                            }
                          }}
                          options={rightSelectOptions}
                        />
                      </div>
                      {mapped && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Unlink ${col.displayName}`}
                          onClick={() => removeMappingForLeft(col.id)}
                        >
                          Unlink
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Spacer Column for SVG Bezier Bridges on Desktop */}
          <div className="hidden lg:flex flex-col items-center justify-center text-center px-1">
            {selectedLeftId ? (
              <div className="rounded-[var(--radius-control)] border border-[var(--ink)] bg-[var(--lime-soft)] px-2.5 py-2 text-[12px] font-medium text-[var(--ink)]">
                Select target on File B
              </div>
            ) : (
              <span className="font-mono text-[12px] text-[var(--text-3)]">
                {mappings.length} linked
              </span>
            )}
          </div>

          {/* File B Column List */}
          <Card radius="md" elevation={1} padding="md">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-2)]">File B</p>
                <p className="truncate text-[15px] font-medium text-[var(--ink)]">
                  {rightDataset.meta.sourceFilename}
                </p>
              </div>
              <Badge tone="neutral" showIcon={false}>
                {rightDataset.meta.columns.length} cols
              </Badge>
            </div>

            <div className="mt-3 space-y-2.5">
              {rightDataset.meta.columns.map((col) => {
                const mapped = mappingByRightId.get(col.id);
                const isHoverTarget = hoveredRightId === col.id;
                const sample = col.sampleValues[0]?.displayText ?? (col.sampleValues[0]?.raw !== null && col.sampleValues[0]?.raw !== undefined ? String(col.sampleValues[0].raw) : '—');
                return (
                  <div
                    key={col.id}
                    data-right-row={col.id}
                    className={[
                      'relative z-20 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border p-3 transition-colors',
                      isHoverTarget
                        ? 'border-[var(--ink)] bg-[var(--lime-soft)]'
                        : mapped
                          ? 'border-[var(--line-strong)] bg-[var(--white)]'
                          : 'border-[var(--line)] bg-[var(--paper)]',
                    ].join(' ')}
                  >
                    <button
                      ref={(el) => {
                        rightAnchorRefs.current[col.id] = el;
                      }}
                      type="button"
                      aria-label={
                        selectedLeftId
                          ? `Link selected File A column to ${col.displayName}`
                          : `Connector for ${col.displayName}`
                      }
                      onClick={() => {
                        if (selectedLeftId) {
                          const lCol = leftDataset.meta.columns.find(
                            (c) => c.id === selectedLeftId,
                          );
                          if (lCol) {
                            connectColumns(lCol, col);
                          }
                        }
                      }}
                      className={[
                        'hidden lg:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors',
                        mapped
                          ? 'border-[var(--ink)] bg-[var(--lime)] text-[var(--ink)]'
                          : selectedLeftId
                            ? 'border-[var(--ink)] bg-[var(--white)] text-[var(--ink)] hover:bg-[var(--lime-soft)] cursor-pointer'
                            : 'border-[var(--line-strong)] bg-[var(--white)] text-[var(--text-3)]',
                      ].join(' ')}
                    >
                      {mapped ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedLeftId) {
                          const lCol = leftDataset.meta.columns.find(
                            (c) => c.id === selectedLeftId,
                          );
                          if (lCol) {
                            connectColumns(lCol, col);
                          }
                        }
                      }}
                      className={[
                        'min-h-[44px] min-w-0 flex-1 text-left',
                        selectedLeftId ? 'cursor-pointer' : 'cursor-default',
                      ].join(' ')}
                    >
                      <span className="block truncate text-[14px] font-medium text-[var(--ink)]">
                        {col.displayName}
                      </span>
                      <span className="block truncate font-mono text-[12px] text-[var(--text-3)]">
                        {col.confirmedType ?? col.inferredType} · e.g. {sample}
                      </span>
                    </button>

                    <div className="shrink-0">
                      {mapped ? (
                        <Badge tone="match" showIcon={false}>
                          ↔ {mapped.leftColumnName}
                        </Badge>
                      ) : selectedLeftId ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            const lCol = leftDataset.meta.columns.find(
                              (c) => c.id === selectedLeftId,
                            );
                            if (lCol) {
                              connectColumns(lCol, col);
                            }
                          }}
                        >
                          Tap to link
                        </Button>
                      ) : (
                        <Badge tone="neutral" showIcon={false}>
                          Unmapped
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      {/* Explicit Unmapped Columns Summary */}
      {(unmappedLeft.length > 0 || unmappedRight.length > 0) && (
        <Card radius="md" elevation={1} surface="subtle" padding="md">
          <div className="grid auto-rows-auto gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--ink)]">
                Unmapped columns in file A ({unmappedLeft.length})
              </p>
              <p className="mt-1 text-[13px] text-[var(--text-2)] wrap-anywhere">
                {unmappedLeft.length > 0
                  ? unmappedLeft.map((c) => c.displayName).join(', ')
                  : 'All columns in file A are linked.'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--ink)]">
                Unmapped columns in file B ({unmappedRight.length})
              </p>
              <p className="mt-1 text-[13px] text-[var(--text-2)] wrap-anywhere">
                {unmappedRight.length > 0
                  ? unmappedRight.map((c) => c.displayName).join(', ')
                  : 'All columns in file B are linked.'}
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
