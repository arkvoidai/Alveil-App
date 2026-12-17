import type { ReactNode } from 'react';

export interface KbdProps {
  children: ReactNode;
  surface?: 'light' | 'dark';
  className?: string;
}

export function Kbd({ children, surface = 'light', className = '' }: KbdProps) {
  return (
    <kbd
      className={[
        'inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-[7px] border px-1.5 font-mono text-[12px] font-medium',
        surface === 'dark'
          ? 'border-[var(--line-dark-strong)] bg-[var(--graphite)] text-[var(--text-on-dark-2)]'
          : 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-2)] shadow-[var(--shadow-1)]',
        className,
      ].join(' ')}
    >
      {children}
    </kbd>
  );
}
