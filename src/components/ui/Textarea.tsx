import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  showCount?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea(
    {
      label,
      hint,
      error,
      showCount = false,
      maxLength,
      value,
      id: providedId,
      className = '',
      ...props
    },
    ref,
  ) {
    const autoId = useId();
    const id = providedId ?? autoId;
    const descId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
    const length = typeof value === 'string' ? value.length : 0;

    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label
              htmlFor={id}
              className="text-[14px] sm:text-[13px] font-medium text-[var(--ink)]"
            >
              {label}
            </label>
          )}
          {showCount && maxLength !== undefined && (
            <span className="text-[13px] text-[var(--ink-muted)] tabular-nums">
              {length}/{maxLength}
            </span>
          )}
        </div>
        <textarea
          ref={ref}
          id={id}
          maxLength={maxLength}
          value={value}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={descId}
          className={[
            'min-h-[96px] w-full rounded-[var(--radius-control)] border bg-[var(--surface)] p-3.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-3)]',
            'transition-[border-color,background-color] duration-150',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
            'disabled:cursor-not-allowed disabled:bg-[var(--surface-sunken)] disabled:opacity-60',
            error
              ? 'border-[var(--cat-only-a-ink)]'
              : 'border-[var(--line)] hover:border-[var(--line-strong)] focus:border-[var(--ink)]',
            className,
          ].join(' ')}
          {...props}
        />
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
  },
);
