import { useState } from 'react';
import { motion } from 'motion/react';
import type { DailyActivityBucket } from '../../../core/engine/RunLogSummary';
import { EASE_OUT, usePrefersReducedMotion } from '../../../design/motion';

export interface CapsuleBarChartProps {
  buckets: readonly DailyActivityBucket[];
  metric?: 'runs' | 'rowsProcessed';
  emptyLabel?: string;
}

export function CapsuleBarChart({
  buckets,
  metric = 'runs',
  emptyLabel = 'No runs logged yet. Actions in this tab record counts only—never filenames or cell values.',
}: CapsuleBarChartProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [selectedIdx, setSelectedIdx] = useState<number>(
    Math.max(0, buckets.length - 1),
  );

  const values = buckets.map((b) => (metric === 'runs' ? b.runs : b.rowsProcessed));
  const maxVal = Math.max(1, ...values);
  const totalRuns = buckets.reduce((acc, b) => acc + b.runs, 0);
  const activeBucket = buckets[selectedIdx] ?? buckets[buckets.length - 1];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {totalRuns === 0 ? (
          <p className="text-[14px] text-[var(--ink-2)]">{emptyLabel}</p>
        ) : activeBucket ? (
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="font-mono text-[13px] text-[var(--ink-2)]">
              {activeBucket.dateKey} ({activeBucket.label})
            </span>
            <span className="text-[14px] font-medium text-[var(--ink)] tabular-nums">
              {activeBucket.runs} {activeBucket.runs === 1 ? 'run' : 'runs'} ·{' '}
              {activeBucket.rowsProcessed.toLocaleString()} rows touched
            </span>
          </div>
        ) : null}
        <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums">
          Last {buckets.length} days
        </span>
      </div>

      <div
        role="group"
        aria-label="Local operation run counts over the last 14 days"
        className="grid grid-cols-14 items-end gap-1.5 sm:gap-2 pt-2"
      >
        {buckets.map((bucket, idx) => {
          const val = metric === 'runs' ? bucket.runs : bucket.rowsProcessed;
          const pct = val > 0 ? Math.max(14, Math.round((val / maxVal) * 100)) : 8;
          const isSelected = idx === selectedIdx;
          const isToday = idx === buckets.length - 1;
          const hasActivity = val > 0;

          return (
            <button
              key={bucket.dateKey}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              onMouseEnter={() => setSelectedIdx(idx)}
              aria-label={`${bucket.label}: ${bucket.runs} runs, ${bucket.rowsProcessed.toLocaleString()} rows`}
              aria-pressed={isSelected}
              className="group flex min-h-[120px] flex-col items-center justify-end gap-2 rounded-[var(--radius-control)] py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lime)] cursor-pointer"
            >
              <div className="relative flex h-[86px] w-full max-w-[20px] items-end justify-center rounded-[var(--radius-pill)] bg-[var(--surface-2)] p-[2px] border border-[var(--line)]">
                <motion.div
                  initial={false}
                  animate={{ height: `${pct}%` }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.3, ease: EASE_OUT }
                  }
                  className={[
                    'w-full rounded-[var(--radius-pill)] transition-colors',
                    hasActivity
                      ? isToday || isSelected
                        ? 'bg-[var(--lime)]'
                        : 'bg-[var(--ink)]/75 group-hover:bg-[var(--ink)]'
                      : 'bg-[var(--line-strong)]/40',
                  ].join(' ')}
                />
              </div>
              <span
                className={[
                  'font-mono text-[11px] tabular-nums truncate max-w-full',
                  isSelected ? 'text-[var(--ink)] font-medium' : 'text-[var(--ink-3)]',
                ].join(' ')}
              >
                {idx === 0 || idx === buckets.length - 1 || idx % 3 === 0
                  ? bucket.label.replace(/^[A-Za-z]+ /, '')
                  : '·'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
