import type { HTMLAttributes, ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  GitCompare,
  HelpCircle,
  Minus,
  Plus,
} from 'lucide-react';

export type ResultCategory =
  | 'match'
  | 'differs'
  | 'only-in-A'
  | 'only-in-B'
  | 'duplicate'
  | 'ambiguous'
  | 'missing-key';

export type BadgeTone = ResultCategory | 'neutral' | 'accent';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  surface?: 'light' | 'dark';
  hatched?: boolean;
  showIcon?: boolean;
  children: ReactNode;
}

const lightToneClasses: Record<BadgeTone, string> = {
  match: 'bg-[var(--cat-match-bg)] text-[var(--cat-match-ink)]',
  differs: 'bg-[var(--cat-differs-bg)] text-[var(--cat-differs-ink)]',
  'only-in-A': 'bg-[var(--cat-only-a-bg)] text-[var(--cat-only-a-ink)]',
  'only-in-B': 'bg-[var(--cat-only-b-bg)] text-[var(--cat-only-b-ink)]',
  duplicate: 'bg-[var(--cat-duplicate-bg)] text-[var(--cat-duplicate-ink)]',
  ambiguous: 'bg-[var(--cat-ambiguous-bg)] text-[var(--cat-ambiguous-ink)]',
  'missing-key':
    'bg-[var(--cat-missing-key-bg)] text-[var(--cat-missing-key-ink)]',
  neutral:
    'bg-[var(--paper-2)] text-[var(--text-2)] border border-[var(--line)]',
  accent:
    'bg-[var(--lime-soft)] text-[var(--lime-deep)] border border-[var(--lime-deep)]/25',
};

const darkToneClasses: Record<BadgeTone, string> = {
  match: 'bg-[var(--cat-match-dark-bg)] text-[var(--lime)]',
  differs: 'bg-[var(--cat-differs-dark-bg)] text-[var(--cat-differs-on-dark)]',
  'only-in-A': 'bg-[var(--cat-only-a-dark-bg)] text-[var(--cat-only-a-on-dark)]',
  'only-in-B': 'bg-[var(--cat-only-b-dark-bg)] text-[var(--cat-only-b-on-dark)]',
  duplicate: 'bg-[var(--cat-duplicate-dark-bg)] text-[var(--cat-duplicate-on-dark)]',
  ambiguous: 'bg-[var(--cat-ambiguous-dark-bg)] text-[var(--text-on-dark)]',
  'missing-key':
    'bg-[var(--cat-missing-key-dark-bg)] text-[var(--text-on-dark-2)]',
  neutral:
    'bg-[var(--graphite-2)] text-[var(--text-on-dark-2)] border border-[var(--line-dark)]',
  accent:
    'bg-[var(--lime-soft)] text-[var(--lime)] border border-[var(--lime)]/30',
};

const hatchClasses: Partial<Record<BadgeTone, string>> = {
  match: 'hatch-match',
  differs: 'hatch-differs',
  'only-in-A': 'hatch-only-a',
  'only-in-B': 'hatch-only-b',
  duplicate: 'hatch-duplicate',
  ambiguous: 'hatch-ambiguous',
  'missing-key': 'hatch-missing-key',
};

function CategoryIcon({ tone }: { tone: BadgeTone }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (tone) {
    case 'match':
      return <Check className={cls} aria-hidden="true" />;
    case 'differs':
      return <GitCompare className={cls} aria-hidden="true" />;
    case 'only-in-A':
      return <Minus className={cls} aria-hidden="true" />;
    case 'only-in-B':
      return <Plus className={cls} aria-hidden="true" />;
    case 'duplicate':
      return <Copy className={cls} aria-hidden="true" />;
    case 'ambiguous':
      return <HelpCircle className={cls} aria-hidden="true" />;
    case 'missing-key':
      return <AlertCircle className={cls} aria-hidden="true" />;
    default:
      return null;
  }
}

export function Badge({
  tone = 'neutral',
  surface = 'light',
  hatched = false,
  showIcon = true,
  className = '',
  children,
  ...props
}: BadgeProps) {
  const useHatch = (hatched || tone === 'ambiguous') && surface === 'light';
  const hatchClass = useHatch ? (hatchClasses[tone] ?? '') : '';
  const toneClass =
    surface === 'dark' ? darkToneClasses[tone] : lightToneClasses[tone];

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-[14px] sm:text-[13px] font-medium leading-none whitespace-nowrap',
        toneClass,
        hatchClass,
        className,
      ].join(' ')}
      {...props}
    >
      {showIcon && <CategoryIcon tone={tone} />}
      <span>{children}</span>
    </span>
  );
}
