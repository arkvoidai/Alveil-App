import { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import type {
  CleaningPreviewResult,
  PreviewDiffSample,
} from '../../../engine/cleaning/types';
import { usePrefersReducedMotion } from '../../../design/motion';
import { CountUp } from '../../motion';
import { Badge, Button, Skeleton } from '../../ui';

export interface PreviewPanelProps {
  preview: CleaningPreviewResult | null;
  computing: boolean;
  applying: boolean;
  confirmDisabledReason?: string | null;
  onApply: () => void;
  onCancel: () => void;
}

function HighlightedAfterValue({ sample }: { sample: PreviewDiffSample }) {
  const { after, changedRanges } = sample;
  if (!changedRanges || changedRanges.length === 0) {
    return <span className="font-mono text-[13px] sm:text-[12px] text-[var(--ink)]">{after}</span>;
  }

  const sorted = [...changedRanges].sort((a, b) => a[0] - b[0]);
  const nodes: Array<{ text: string; highlighted: boolean }> = [];
  let cursor = 0;

  for (const [rawStart, rawEnd] of sorted) {
    const start = Math.max(cursor, Math.min(after.length, rawStart));
    const end = Math.max(start, Math.min(after.length, rawEnd));
    if (start > cursor) {
      nodes.push({ text: after.slice(cursor, start), highlighted: false });
    }
    if (end > start) {
      nodes.push({ text: after.slice(start, end), highlighted: true });
    }
    cursor = end;
  }
  if (cursor < after.length) {
    nodes.push({ text: after.slice(cursor), highlighted: false });
  }

  return (
    <span className="font-mono text-[13px] sm:text-[12px] text-[var(--ink)] wrap-anywhere">
      {nodes.map((part, idx) =>
        part.highlighted ? (
          <span
            key={idx}
            className="border-b-2 border-[var(--lime)] bg-[var(--lime-soft)] px-0.5 rounded-[3px]"
          >
            {part.text}
          </span>
        ) : (
          <span key={idx}>{part.text}</span>
        ),
      )}
    </span>
  );
}

export function PreviewPanel({
  preview,
  computing,
  applying,
  confirmDisabledReason,
  onApply,
  onCancel,
}: PreviewPanelProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [issuesOpen, setIssuesOpen] = useState(false);

  const hasError = Boolean(preview?.error);
  const canApply =
    Boolean(preview) &&
    !computing &&
    !applying &&
    !hasError &&
    !confirmDisabledReason;

  const fourthStatLabel =
    preview && preview.stats.removedRowCount + preview.stats.removedColumnCount > 0
      ? 'Rows / cols removed'
      : 'Potential ambiguity';
  const fourthStatValue =
    preview && preview.stats.removedRowCount + preview.stats.removedColumnCount > 0
      ? preview.stats.removedRowCount + preview.stats.removedColumnCount
      : preview?.stats.ambiguousCount ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-[16px] font-semibold text-[var(--ink)]">
            Live Preview
          </h3>
          {computing && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[var(--text-2)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Calculating in worker...
            </span>
          )}
        </div>
        {preview && !computing && !preview.error && (
          <Badge tone={preview.stats.affectedCount > 0 ? 'accent' : 'neutral'} showIcon={false}>
            {preview.stats.affectedCount.toLocaleString()} change
            {preview.stats.affectedCount === 1 ? '' : 's'}
          </Badge>
        )}
      </div>

      {/* Loading skeleton */}
      {computing && !preview && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-16" rounded="control" />
            <Skeleton className="h-16" rounded="control" />
            <Skeleton className="h-16" rounded="control" />
            <Skeleton className="h-16" rounded="control" />
          </div>
          <Skeleton className="h-32" rounded="control" />
        </div>
      )}

      {/* Error State */}
      {preview?.error && (
        <div
          role="alert"
          className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/25 bg-[var(--cat-only-a-bg)] p-3.5 text-[14px] sm:text-[13px] text-[var(--cat-only-a-ink)]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium wrap-anywhere">{preview.summary}</p>
              <p className="mt-0.5 opacity-90 wrap-anywhere">{preview.error}</p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Tinted Stat Tiles */}
      {preview && !preview.error && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[var(--radius-control)] border border-[var(--lime-deep)]/25 bg-[var(--lime-soft)] px-3 py-2.5">
              <div className="text-[12px] font-medium text-[var(--lime-deep)]">
                Records affected
              </div>
              <div className="mt-0.5 font-display text-[20px] font-semibold text-[var(--ink)] tabular-nums">
                <CountUp value={preview.stats.affectedCount} />
              </div>
            </div>

            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2.5">
              <div className="text-[12px] font-medium text-[var(--text-2)]">
                Unchanged
              </div>
              <div className="mt-0.5 font-display text-[20px] font-semibold text-[var(--ink)] tabular-nums">
                <CountUp value={preview.stats.unchangedCount} />
              </div>
            </div>

            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--cat-only-a-bg)] px-3 py-2.5">
              <div className="text-[12px] font-medium text-[var(--cat-only-a-ink)]">
                Cannot transform
              </div>
              <div className="mt-0.5 font-display text-[20px] font-semibold text-[var(--cat-only-a-ink)] tabular-nums">
                <CountUp value={preview.stats.unparseableCount} />
              </div>
            </div>

            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--cat-differs-bg)] px-3 py-2.5">
              <div className="text-[12px] font-medium text-[var(--cat-differs-ink)]">
                {fourthStatLabel}
              </div>
              <div className="mt-0.5 font-display text-[20px] font-semibold text-[var(--cat-differs-ink)] tabular-nums">
                <CountUp value={fourthStatValue} />
              </div>
            </div>
          </div>

          <p className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2 text-[13px] text-[var(--text-2)]">
            {preview.summary}
          </p>

          {/* Issues / Ambiguity Disclosure */}
          {preview.issues.length > 0 && (
            <div className="rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/25 bg-[var(--cat-differs-bg)]/60">
              <button
                type="button"
                onClick={() => setIssuesOpen((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-medium text-[var(--cat-differs-ink)] cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {preview.issues.length} value{preview.issues.length === 1 ? '' : 's'} preserved as original text for review
                  </span>
                </span>
                {issuesOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" />
                )}
              </button>
              {issuesOpen && (
                <div className="max-h-[170px] overflow-y-auto border-t border-[var(--line)] bg-[var(--white)] p-2 space-y-1.5">
                  {preview.issues.slice(0, 40).map((issue, idx) => (
                    <div
                      key={`${issue.originalRowIndex}:${issue.columnId}:${idx}`}
                      className="flex items-start justify-between gap-2 rounded-[8px] px-2 py-1 text-[12px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[var(--text-3)] mr-1.5">
                          Row {issue.originalRowIndex + 1}
                        </span>
                        <span className="font-medium text-[var(--ink)]">
                          {issue.columnName}:
                        </span>{' '}
                        <span className="font-mono text-[var(--cat-only-a-ink)]">
                          “{issue.rawValue}”
                        </span>
                        <p className="text-[var(--text-2)]">{issue.detail}</p>
                      </div>
                      <Badge
                        tone={issue.category === 'ambiguous' ? 'ambiguous' : 'only-in-A'}
                        showIcon={false}
                        className="shrink-0"
                      >
                        {issue.category}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Before / After Diff Samples (up to 50) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] font-medium text-[var(--text-3)]">
              <span>Before and after sample ({preview.samples.length})</span>
              <span>Source row #</span>
            </div>

            {preview.samples.length === 0 ? (
              <div className="rounded-[var(--radius-control)] border border-dashed border-[var(--line-strong)] px-3 py-6 text-center text-[14px] sm:text-[13px] text-[var(--text-2)]">
                No rows would change with the current rule settings.
              </div>
            ) : (
              <div className="max-h-[260px] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] divide-y divide-[var(--line)]">
                {preview.samples.map((sample, idx) => (
                  <motion.div
                    key={`${sample.rowNumber}-${sample.columnId}-${idx}`}
                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { duration: 0.16, delay: Math.min(idx, 18) * 0.04 }
                    }
                    className="px-3 py-2 text-[13px] sm:text-[12px]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-3)] mb-1">
                      <span className="font-medium text-[var(--text-2)] truncate">
                        {sample.columnName}
                      </span>
                      <span className="font-mono shrink-0">Row {sample.rowNumber}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono text-[13px] sm:text-[12px] text-[var(--text-3)] line-through wrap-anywhere">
                        {sample.before}
                      </span>
                      <HighlightedAfterValue sample={sample} />
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {confirmDisabledReason && !preview?.error && (
        <p className="text-[13px] font-medium text-[var(--cat-differs-ink)]">
          {confirmDisabledReason}
        </p>
      )}

      {/* Primary Apply + Secondary Cancel */}
      <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
        <Button
          variant="secondary"
          size="md"
          leadingIcon={<X className="h-4 w-4" />}
          onClick={onCancel}
          disabled={applying}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          size="md"
          leadingIcon={<Check className="h-4 w-4" />}
          disabled={!canApply}
          onClick={onApply}
        >
          {applying ? 'Applying...' : 'Apply step'}
        </Button>
      </div>
    </div>
  );
}
