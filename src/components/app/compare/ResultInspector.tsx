import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  X,
} from 'lucide-react';
import {
  EASE_OUT,
  useIsDesktopViewport,
  usePrefersReducedMotion,
} from '../../../design/motion';
import { computeSideBySideDiffSegments } from '../../../engine/reconciliation/normalize';
import type {
  ReconciliationResultRow,
  ReconciliationRun,
  ReviewAnnotation,
} from '../../../engine/reconciliation/types';
import {
  Badge,
  Button,
  Card,
  IconButton,
  Sheet,
  Textarea,
} from '../../ui';
import { CATEGORY_META } from './utils';

export interface ResultInspectorProps {
  open: boolean;
  run: ReconciliationRun;
  row: ReconciliationResultRow | null;
  annotation: ReviewAnnotation | undefined;
  currentIndex: number;
  totalFilteredCount: number;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onSaveAnnotation: (next: ReviewAnnotation) => void;
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

function renderHighlightedSegments(text: string, otherText: string, side: 'left' | 'right') {
  const { leftSegments, rightSegments } = computeSideBySideDiffSegments(
    text,
    otherText,
  );
  const segs = side === 'left' ? leftSegments : rightSegments;
  return segs.map((seg, i) =>
    seg.changed ? (
      <mark
        key={i}
        className="rounded-[4px] bg-[var(--lime-soft)] px-0.5 text-[var(--ink)] border-b-2 border-[var(--lime-deep)]"
      >
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    ),
  );
}

function InspectorBody({
  run,
  row,
  annotation,
  currentIndex,
  totalFilteredCount,
  onStep,
  onSaveAnnotation,
}: Omit<ResultInspectorProps, 'open' | 'onClose'>) {
  const meta = CATEGORY_META[row?.category ?? 'match'];
  const currentState = annotation?.state ?? 'unreviewed';
  const currentNote = annotation?.note ?? '';

  const keyNormalisationBadges = useMemo(() => {
    const labels: string[] = [];
    for (const kp of run.config.keyParts) {
      const n = kp.normalisation;
      const flags: string[] = [];
      if (n.trimSpaces) flags.push('trim spaces');
      if (n.collapseSpaces) flags.push('collapse spaces');
      if (n.ignoreCapitals) flags.push('ignore capitals');
      if (n.removeLeadingZeros) flags.push('remove leading zeros');
      if (n.standardizeNumbers.enabled) flags.push('standardise numbers');
      if (n.standardizeDates.enabled) flags.push(`date ${n.standardizeDates.sourceFormat}`);
      labels.push(
        `${kp.leftColumnName}: ${flags.length > 0 ? flags.join(', ') : 'exact (no normalisation)'}`,
      );
    }
    return labels;
  }, [run.config.keyParts]);

  if (!row) {
    return null;
  }

  const updateAnnotation = (
    nextState: ReviewAnnotation['state'],
    nextNote: string,
  ) => {
    onSaveAnnotation({
      state: nextState,
      note: nextNote,
      updatedAt: Date.now(),
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Summary + Prev/Next */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={meta.badgeTone} hatched>
            {meta.label}
          </Badge>
          {currentState !== 'unreviewed' && (
            <Badge
              tone={currentState === 'reviewed' ? 'match' : 'differs'}
              showIcon={false}
            >
              {currentState === 'reviewed' ? 'Reviewed' : 'Flagged'}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums mr-1">
            {currentIndex >= 0 ? `${currentIndex + 1} / ${totalFilteredCount}` : ''}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={currentIndex <= 0}
            aria-label="Previous result (ArrowUp)"
            onClick={() => onStep(-1)}
          >
            <ChevronUp className="h-4 w-4" />
            <span>Prev</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={currentIndex < 0 || currentIndex >= totalFilteredCount - 1}
            aria-label="Next result (ArrowDown)"
            onClick={() => onStep(1)}
          >
            <span>Next</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* ID & Plain Reason */}
      <Card radius="md" elevation={1} surface="subtle" padding="md">
        <p className="text-[13px] font-medium text-[var(--text-2)]">Record ID</p>
        <p className="mt-1 font-mono text-[16px] font-semibold text-[var(--ink)] wrap-anywhere">
          {row.displayKey}
        </p>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink)]">
          {row.reasonText}
        </p>
      </Card>

      {/* Source Row & File Provenance */}
      <div className="grid auto-rows-auto gap-3 sm:grid-cols-2">
        <Card radius="md" elevation={1} padding="sm">
          <p className="text-[12px] font-medium text-[var(--text-2)]">File A source</p>
          <p className="mt-0.5 truncate text-[14px] font-medium text-[var(--ink)]">
            {run.config.leftDataset.filename}
          </p>
          <p className="mt-0.5 font-mono text-[12px] text-[var(--text-3)]">
            {run.config.leftDataset.sheetName
              ? `Sheet: ${run.config.leftDataset.sheetName} · `
              : ''}
            {row.leftRowNumbers.length > 0
              ? `Row ${row.leftRowNumbers.join(', ')}`
              : 'No matching row'}
          </p>
        </Card>

        <Card radius="md" elevation={1} padding="sm">
          <p className="text-[12px] font-medium text-[var(--text-2)]">File B source</p>
          <p className="mt-0.5 truncate text-[14px] font-medium text-[var(--ink)]">
            {run.config.rightDataset.filename}
          </p>
          <p className="mt-0.5 font-mono text-[12px] text-[var(--text-3)]">
            {run.config.rightDataset.sheetName
              ? `Sheet: ${run.config.rightDataset.sheetName} · `
              : ''}
            {row.rightRowNumbers.length > 0
              ? `Row ${row.rightRowNumbers.join(', ')}`
              : 'No matching row'}
          </p>
        </Card>
      </div>

      {/* Discrepancies Side-by-Side Diffs */}
      {row.discrepancies.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-[14px] font-medium text-[var(--ink)]">
            Column differences ({row.discrepancies.length})
          </h3>
          {row.discrepancies.map((diff) => (
            <Card key={diff.comparisonId} radius="md" elevation={1} padding="md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-[var(--ink)]">
                  {diff.columnLabel}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {diff.numericDelta !== undefined && (
                    <Badge tone="differs" showIcon={false}>
                      Δ {diff.numericDelta > 0 ? `+${diff.numericDelta}` : diff.numericDelta}
                    </Badge>
                  )}
                  <Badge tone="neutral" showIcon={false}>
                    {diff.toleranceUsed ?? diff.ruleApplied}
                  </Badge>
                </div>
              </div>

              <div className="mt-3 grid auto-rows-auto gap-2.5 sm:grid-cols-2">
                <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper)] p-3">
                  <p className="text-[12px] font-medium text-[var(--text-2)]">
                    File A ({diff.leftColumnName})
                  </p>
                  <p className="mt-1 font-mono text-[14px] text-[var(--ink)] wrap-anywhere">
                    {renderHighlightedSegments(
                      diff.leftRawDisplay,
                      diff.rightRawDisplay,
                      'left',
                    )}
                  </p>
                </div>

                <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper)] p-3">
                  <p className="text-[12px] font-medium text-[var(--text-2)]">
                    File B ({diff.rightColumnName})
                  </p>
                  <p className="mt-1 font-mono text-[14px] text-[var(--ink)] wrap-anywhere">
                    {renderHighlightedSegments(
                      diff.rightRawDisplay,
                      diff.leftRawDisplay,
                      'right',
                    )}
                  </p>
                </div>
              </div>

              <p className="mt-2.5 text-[13px] text-[var(--text-2)]">
                {diff.reasonText}
              </p>
            </Card>
          ))}
        </div>
      )}

      {/* Matched Column Values Overview */}
      {row.allMatchedValues.length > 0 && row.discrepancies.length === 0 && (
        <div className="space-y-2.5">
          <h3 className="text-[14px] font-medium text-[var(--ink)]">
            Compared columns
          </h3>
          <Card radius="md" elevation={1} padding="sm">
            <div className="divide-y divide-[var(--line)]">
              {row.allMatchedValues.map((item) => (
                <div
                  key={item.label}
                  className="grid auto-rows-auto gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]"
                >
                  <span className="text-[13px] font-medium text-[var(--text-2)] wrap-anywhere">
                    {item.label}
                  </span>
                  <span className="font-mono text-[13px] text-[var(--ink)] wrap-anywhere">
                    A: {item.leftValue}
                  </span>
                  <span className="font-mono text-[13px] text-[var(--ink)] wrap-anywhere">
                    B: {item.rightValue}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Duplicate Group Details */}
      {row.duplicateGroup && (
        <div className="space-y-2.5">
          <h3 className="text-[14px] font-medium text-[var(--ink)]">
            Duplicate rows in File {row.duplicateGroup.side} ({row.duplicateGroup.groupSize})
          </h3>
          <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
            <div className="scroll-fade-x-inner">
              <table className="w-full min-w-[320px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                    <th className="px-3 py-2 font-medium">Original row</th>
                    <th className="px-3 py-2 font-medium">Key value</th>
                    <th className="px-3 py-2 font-medium">Preview values</th>
                  </tr>
                </thead>
                <tbody>
                  {row.duplicateGroup.rows.map((r) => (
                    <tr key={`${r.side}-${r.rowIndex}`} className="border-b border-[var(--line)] last:border-b-0">
                      <td className="px-3 py-2 font-mono tabular-nums text-[var(--ink)]">
                        Row {r.originalRowNumber}
                      </td>
                      <td className="px-3 py-2 font-mono text-[var(--ink)]">
                        {r.keyDisplay}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-2)] wrap-anywhere">
                        {Object.entries(r.previewValues)
                          .slice(0, 3)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Ambiguous Multi-Hit Group Details */}
      {row.ambiguousGroup && (
        <div className="space-y-3">
          <h3 className="text-[14px] font-medium text-[var(--ink)]">
            Why automatic matching was skipped ({row.ambiguousGroup.leftCount} in A × {row.ambiguousGroup.rightCount} in B)
          </h3>
          <div className="grid auto-rows-auto gap-3 sm:grid-cols-2">
            <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
              <div className="scroll-fade-x-inner">
                <table className="w-full min-w-[220px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                      <th className="px-3 py-2 font-medium">File A rows</th>
                      <th className="px-3 py-2 font-medium">Values</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.ambiguousGroup.leftRows.map((r) => (
                      <tr key={r.rowIndex} className="border-b border-[var(--line)] last:border-b-0">
                        <td className="px-3 py-2 font-mono tabular-nums">
                          Row {r.originalRowNumber}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-2)] wrap-anywhere">
                          {Object.values(r.previewValues).slice(0, 2).join(' · ') || r.keyDisplay}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
              <div className="scroll-fade-x-inner">
                <table className="w-full min-w-[220px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                      <th className="px-3 py-2 font-medium">File B rows</th>
                      <th className="px-3 py-2 font-medium">Values</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.ambiguousGroup.rightRows.map((r) => (
                      <tr key={r.rowIndex} className="border-b border-[var(--line)] last:border-b-0">
                        <td className="px-3 py-2 font-mono tabular-nums">
                          Row {r.originalRowNumber}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-2)] wrap-anywhere">
                          {Object.values(r.previewValues).slice(0, 2).join(' · ') || r.keyDisplay}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Normalisation / ID rule applied */}
      <Card radius="md" elevation={1} surface="subtle" padding="sm">
        <p className="text-[12px] font-medium text-[var(--text-2)]">
          ID matching rules used for this run
        </p>
        <ul className="mt-1.5 space-y-1 text-[13px] text-[var(--text-2)]">
          {keyNormalisationBadges.map((line) => (
            <li key={line} className="font-mono text-[12px] wrap-anywhere">
              {line}
            </li>
          ))}
        </ul>
      </Card>

      {/* Local-only Review Controls (never alters engine classification) */}
      <Card radius="md" elevation={1} padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-medium text-[var(--ink)]">
              Local review status
            </h3>
            <p className="text-[13px] text-[var(--text-2)]">
              Annotate for your Excel Review notes sheet. Never alters match classification.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant={currentState === 'reviewed' ? 'primary' : 'secondary'}
            size="sm"
            leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
            onClick={() =>
              updateAnnotation(
                currentState === 'reviewed' ? 'unreviewed' : 'reviewed',
                currentNote,
              )
            }
          >
            {currentState === 'reviewed' ? 'Reviewed' : 'Mark reviewed'}
          </Button>
          <Button
            variant={currentState === 'flagged' ? 'primary' : 'secondary'}
            size="sm"
            leadingIcon={<Flag className="h-3.5 w-3.5" />}
            onClick={() =>
              updateAnnotation(
                currentState === 'flagged' ? 'unreviewed' : 'flagged',
                currentNote,
              )
            }
          >
            {currentState === 'flagged' ? 'Flagged' : 'Flag for follow-up'}
          </Button>
          {(currentState !== 'unreviewed' || currentNote.length > 0) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => updateAnnotation('unreviewed', '')}
            >
              Clear review note
            </Button>
          )}
        </div>

        <div className="mt-3">
          <Textarea
            label="Reviewer note (local memory only)"
            placeholder="Add context for month-end audit review..."
            value={currentNote}
            onChange={(e) => updateAnnotation(currentState, e.target.value)}
            rows={3}
          />
        </div>
      </Card>
    </div>
  );
}

export function ResultInspector({
  open,
  run,
  row,
  annotation,
  currentIndex,
  totalFilteredCount,
  onClose,
  onStep,
  onSaveAnnotation,
}: ResultInspectorProps) {
  const isDesktop = useIsDesktopViewport();
  const reducedMotion = usePrefersReducedMotion();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open || !isDesktop) {
      return;
    }
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = window.setTimeout(() => {
      const el = drawerRef.current;
      if (!el) return;
      const focusable = getFocusable(el);
      if (focusable[0]) {
        focusable[0].focus();
      } else {
        el.focus();
      }
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const isEditingText = targetTag === 'TEXTAREA' || targetTag === 'INPUT';
      if (!isEditingText && e.key === 'ArrowUp') {
        e.preventDefault();
        onStep(-1);
        return;
      }
      if (!isEditingText && e.key === 'ArrowDown') {
        e.preventDefault();
        onStep(1);
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusable = getFocusable(drawerRef.current);
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [isDesktop, onClose, onStep, open]);

  if (!isDesktop) {
    return (
      <Sheet
        open={open && Boolean(row)}
        onClose={onClose}
        title="Result Inspector"
        description={row ? `ID ${row.displayKey}` : undefined}
      >
        <InspectorBody
          run={run}
          row={row}
          annotation={annotation}
          currentIndex={currentIndex}
          totalFilteredCount={totalFilteredCount}
          onStep={onStep}
          onSaveAnnotation={onSaveAnnotation}
        />
      </Sheet>
    );
  }

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <AnimatePresence>
      {open && row && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex justify-end">
          <motion.div
            aria-hidden="true"
            className="fixed inset-0 bg-[var(--scrim)] backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.1 : 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Result Inspector"
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 0 } : { x: '100%' }}
            animate={reducedMotion ? { opacity: 1 } : { x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { x: '100%' }}
            transition={{ duration: reducedMotion ? 0.12 : 0.24, ease: EASE_OUT }}
            className="relative z-10 flex h-[100dvh] w-full max-w-[540px] flex-col border-l border-[var(--line)] bg-[var(--white)] text-[var(--ink)] shadow-[var(--shadow-3)] outline-none"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-6 py-4">
              <div className="min-w-0">
                <h2 className="font-display text-[20px] font-medium tracking-tight text-[var(--ink)]">
                  Result Inspector
                </h2>
                <p className="text-[13px] text-[var(--text-2)]">
                  Use Up / Down arrow keys to step through visible rows
                </p>
              </div>
              <IconButton
                aria-label="Close inspector"
                variant="ghost"
                size="sm"
                onClick={onClose}
                icon={<X className="h-4 w-4" />}
              />
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <InspectorBody
                run={run}
                row={row}
                annotation={annotation}
                currentIndex={currentIndex}
                totalFilteredCount={totalFilteredCount}
                onStep={onStep}
                onSaveAnnotation={onSaveAnnotation}
              />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
