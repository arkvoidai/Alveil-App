import type { HTMLAttributes, ReactNode } from 'react';

export type PillTone = 'neutral' | 'accent' | 'dark';

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: PillTone;
  children: ReactNode;
}

const toneClasses: Record<PillTone, string> = {
  neutral:
    'bg-[var(--paper-2)] text-[var(--text-2)] border border-[var(--line)]',
  accent:
    'bg-[var(--lime-soft)] text-[var(--lime-deep)] border border-[var(--lime-deep)]/25',
  dark:
    'bg-[var(--ink)] text-[var(--on-ink)] border border-[var(--ink)]',
};

export function Pill({
  tone = 'neutral',
  className = '',
  children,
  ...props
}: PillProps) {
  return (
    <span
      className={[
        'inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1.5 text-[14px] sm:text-[13px] font-medium leading-snug',
        toneClasses[tone],
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </span>
  );
}
