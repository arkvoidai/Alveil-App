import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center rounded-[var(--radius-card-lg)] border border-dashed border-[var(--line-strong)] bg-[var(--surface-2)] px-6 py-12 text-center',
        className,
      ].join(' ')}
    >
      {icon && (
        <div
          aria-hidden="true"
          className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] shadow-[var(--shadow-1)]"
        >
          {icon}
        </div>
      )}
      <h3 className="font-display text-[19px] font-medium tracking-tight text-[var(--ink)]">
        {title}
      </h3>
      <p className="mt-2 max-w-[44ch] text-[14px] leading-relaxed text-[var(--ink-2)]">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
