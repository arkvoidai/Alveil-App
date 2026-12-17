import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import type { ButtonShape, ButtonSurface, ButtonVariant } from './Button';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
  variant?: ButtonVariant;
  shape?: ButtonShape;
  surface?: ButtonSurface;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon: ReactNode;
}

const lightVariantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)] shadow-[var(--shadow-primary)] hover:bg-[var(--graphite-2)]',
  secondary:
    'bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] shadow-[var(--shadow-1)] hover:border-[var(--line-strong)] hover:bg-[var(--paper-2)]',
  ghost:
    'bg-transparent text-[var(--ink-2)] border border-transparent hover:bg-[var(--paper-2)] hover:text-[var(--ink)]',
  'quiet-danger':
    'bg-transparent text-[var(--cat-only-a-ink)] border border-transparent hover:bg-[var(--cat-only-a-bg)]',
};

const darkVariantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--lime)] text-[var(--ink)] border border-[var(--lime)] hover:brightness-95',
  secondary:
    'bg-transparent text-[var(--text-on-dark)] border border-[var(--line-dark)] hover:border-[var(--line-dark-strong)] hover:bg-[var(--graphite-2)]',
  ghost:
    'bg-transparent text-[var(--text-on-dark-2)] border border-transparent hover:bg-[var(--graphite-2)] hover:text-[var(--text-on-dark)]',
  'quiet-danger':
    'bg-transparent text-[var(--cat-only-a-bg)] border border-transparent hover:bg-[var(--cat-only-a-dark-bg)]',
};

const sizeClasses: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-11 w-11 sm:h-9 sm:w-9',
  md: 'h-11 w-11',
  lg: 'h-12 w-12',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      variant = 'secondary',
      shape = 'control',
      surface = 'light',
      size = 'md',
      loading = false,
      disabled = false,
      icon,
      className = '',
      type = 'button',
      ...props
    },
    ref,
  ) {
    const isDisabled = disabled || loading;
    const variantCls =
      surface === 'dark' ? darkVariantClasses[variant] : lightVariantClasses[variant];
    const focusCls =
      surface === 'dark'
        ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lime)]'
        : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]';

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        data-surface={surface}
        className={[
          'inline-flex items-center justify-center shrink-0 select-none',
          'transition-[background-color,border-color,color,transform,opacity] duration-150',
          focusCls,
          'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
          'cursor-pointer disabled:cursor-not-allowed',
          shape === 'pill'
            ? 'rounded-[var(--radius-pill)]'
            : 'rounded-[var(--radius-control)]',
          variantCls,
          sizeClasses[size],
          className,
        ].join(' ')}
        {...props}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          icon
        )}
      </button>
    );
  },
);
