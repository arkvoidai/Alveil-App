import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    hint,
    error,
    leadingIcon,
    trailingSlot,
    id: providedId,
    className = '',
    ...props
  },
  ref,
) {
  const autoId = useId();
  const id = providedId ?? autoId;
  const descId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={id}
          className="text-[14px] sm:text-[13px] font-medium text-[var(--ink)]"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leadingIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 text-[var(--ink-muted)]"
          >
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={descId}
          className={[
            'min-h-[44px] w-full rounded-[var(--radius-control)] border bg-[var(--surface)] text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-3)]',
            'transition-[border-color,box-shadow,background-color] duration-150',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
            'disabled:cursor-not-allowed disabled:bg-[var(--surface-sunken)] disabled:opacity-60',
            leadingIcon ? 'pl-10' : 'pl-3.5',
            trailingSlot ? 'pr-10' : 'pr-3.5',
            error
              ? 'border-[var(--cat-only-a-ink)]'
              : 'border-[var(--line)] hover:border-[var(--line-strong)] focus:border-[var(--ink)]',
            className,
          ].join(' ')}
          {...props}
        />
        {trailingSlot && (
          <span className="absolute right-3 flex items-center">{trailingSlot}</span>
        )}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-[var(--cat-only-a-ink)]">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-[var(--ink-2)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
