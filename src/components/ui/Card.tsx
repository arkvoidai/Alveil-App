import type { HTMLAttributes, ReactNode } from 'react';
import { Spotlight } from '../motion/Spotlight';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  radius?: 'md' | 'lg' | 'hero';
  elevation?: 1 | 2 | 3;
  surface?: 'primary' | 'subtle' | 'dark';
  spotlight?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: ReactNode;
}

const radiusClasses = {
  md: 'rounded-[var(--radius-card-md)]',
  lg: 'rounded-[var(--radius-card)]',
  hero: 'rounded-[var(--radius-hero)]',
};

const elevationClasses = {
  1: 'shadow-[var(--shadow-1)]',
  2: 'shadow-[var(--shadow-2)]',
  3: 'shadow-[var(--shadow-3)]',
};

const surfaceClasses = {
  primary: 'bg-[var(--white)] border border-[var(--line)] text-[var(--text)]',
  subtle: 'bg-[var(--paper-2)] border border-[var(--line)] text-[var(--text)]',
  dark: 'bg-[var(--graphite)] border border-[var(--line-dark)] text-[var(--text-on-dark)] shadow-[var(--shadow-dark)]',
};

const paddingClasses = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-7 sm:p-8',
};

export function Card({
  radius = 'lg',
  elevation = 1,
  surface = 'primary',
  spotlight = false,
  padding = 'md',
  className = '',
  children,
  ...props
}: CardProps) {
  const isDark = surface === 'dark';
  const baseClasses = [
    'min-w-0',
    radiusClasses[radius],
    isDark ? '' : elevationClasses[elevation],
    surfaceClasses[surface],
    paddingClasses[padding],
    className,
  ].join(' ');

  if (spotlight && !isDark) {
    return (
      <Spotlight className={baseClasses}>
        <div className="min-w-0" {...props}>
          {children}
        </div>
      </Spotlight>
    );
  }

  return (
    <div
      data-surface={isDark ? 'dark' : 'light'}
      className={baseClasses}
      {...props}
    >
      {children}
    </div>
  );
}
