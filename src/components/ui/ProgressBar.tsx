import { motion } from 'motion/react';
import { EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

export interface ProgressBarProps {
  value: number;
  max?: number;
  label?: string;
  showValue?: boolean;
  className?: string;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  showValue = false,
  className = '',
}: ProgressBarProps) {
  const reducedMotion = usePrefersReducedMotion();
  const clamped = Math.max(0, Math.min(max, value));
  const ratio = max > 0 ? clamped / max : 0;
  const pct = Math.round(ratio * 100);

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-3 text-[13px]">
          {label && <span className="font-medium text-[var(--ink-2)]">{label}</span>}
          {showValue && (
            <span className="font-mono text-[12px] text-[var(--ink-muted)] tabular-nums">
              {pct}%
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label ?? 'Progress'}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={clamped}
        className="h-2.5 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--ink)]/10 border border-[var(--line-strong)]"
      >
        <motion.div
          className="h-full w-full origin-left bg-[var(--lime)]"
          initial={false}
          animate={{ scaleX: ratio }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: 0.32, ease: EASE_OUT }
          }
        />
      </div>
    </div>
  );
}
