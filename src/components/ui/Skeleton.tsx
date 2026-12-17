import type { HTMLAttributes } from 'react';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  rounded?: 'control' | 'card' | 'pill';
}

const radiusMap = {
  control: 'rounded-[var(--radius-control)]',
  card: 'rounded-[var(--radius-card)]',
  pill: 'rounded-[var(--radius-pill)]',
};

export function Skeleton({
  rounded = 'control',
  className = '',
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={[
        'bg-[var(--surface-sunken)] motion-safe:animate-pulse',
        radiusMap[rounded],
        className,
      ].join(' ')}
      {...props}
    />
  );
}
