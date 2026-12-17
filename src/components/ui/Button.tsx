import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'quiet-danger';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type ButtonShape = 'pill' | 'control';
export type ButtonSurface = 'light' | 'dark';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  surface?: ButtonSurface;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  /** Renders the trailing icon inside a small circular lime chip on light primary buttons */
  chipArrow?: boolean;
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
    'bg-[var(--lime)] text-[var(--ink)] border border-[var(--lime)] hover:brightness-95 font-semibold',
  secondary:
    'bg-transparent text-[var(--text-on-dark)] border border-[var(--line-dark)] hover:border-[var(--line-dark-strong)] hover:bg-[var(--graphite-2)]',
  ghost:
    'bg-transparent text-[var(--text-on-dark-2)] border border-transparent hover:bg-[var(--graphite-2)] hover:text-[var(--text-on-dark)]',
  'quiet-danger':
    'bg-transparent text-[var(--cat-only-a-bg)] border border-transparent hover:bg-[var(--cat-only-a-dark-bg)]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] sm:min-h-[38px] px-4 py-2 text-[14px] sm:text-[13px] gap-2',
  md: 'min-h-[44px] px-5 py-2.5 text-[14px] gap-2',
  lg: 'min-h-[48px] px-6 py-3 text-[15px] gap-2.5',
};

const shapeClasses: Record<ButtonShape, string> = {
  pill: 'rounded-[var(--radius-pill)]',
  control: 'rounded-[var(--radius-control)]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    shape = 'control',
    surface = 'light',
    loading = false,
    disabled = false,
    leadingIcon,
    trailingIcon,
    chipArrow,
    className = '',
    children,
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
  const showLimeChip =
    Boolean(trailingIcon) &&
    variant === 'primary' &&
    surface === 'light' &&
    (chipArrow ?? true);

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-surface={surface}
      className={[
        'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 select-none',
        'transition-[background-color,border-color,color,transform,opacity,filter] duration-150',
        focusCls,
        'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        'cursor-pointer disabled:cursor-not-allowed',
        variantCls,
        sizeClasses[size],
        shapeClasses[shape],
        showLimeChip ? 'pr-2.5' : '',
        className,
      ].join(' ')}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leadingIcon && <span className="shrink-0">{leadingIcon}</span>
      )}
      <span>{children}</span>
      {!loading && trailingIcon && (
        showLimeChip ? (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--ink)]"
          >
            {trailingIcon}
          </span>
        ) : (
          <span className="shrink-0">{trailingIcon}</span>
        )
      )}
    </button>
  );
});
