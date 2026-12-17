import { useId } from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  surface?: 'light' | 'dark';
  className?: string;
  wrap?: boolean;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  surface = 'light',
  className = '',
  wrap = false,
}: SegmentedProps<T>) {
  const groupId = useId();
  const reducedMotion = usePrefersReducedMotion();
  const isDark = surface === 'dark';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-surface={surface}
      className={[
        'inline-flex rounded-[var(--radius-control)] border p-1',
        isDark
          ? 'border-[var(--line-dark)] bg-[var(--graphite)]'
          : 'border-[var(--line)] bg-[var(--surface-sunken)]',
        wrap ? 'flex-wrap gap-1' : 'gap-1 overflow-x-auto max-w-full',
        className,
      ].join(' ')}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={[
              'relative min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-[14px] sm:text-[13px] font-medium whitespace-nowrap shrink-0 rounded-[12px]',
              'transition-colors duration-150 cursor-pointer',
              isDark
                ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lime)]'
                : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
              'disabled:cursor-not-allowed disabled:opacity-45',
              isDark
                ? selected
                  ? 'text-[var(--text-on-dark)]'
                  : 'text-[var(--text-on-dark-2)] hover:text-[var(--text-on-dark)]'
                : selected
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]',
            ].join(' ')}
          >
            {selected && (
              <motion.span
                layoutId={`segmented-pill-${groupId}`}
                aria-hidden="true"
                className={
                  isDark
                    ? 'absolute inset-0 rounded-[10px] border border-[var(--line-dark-strong)] bg-[var(--graphite-2)]'
                    : 'absolute inset-0 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-1)]'
                }
                transition={
                  reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                }
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
