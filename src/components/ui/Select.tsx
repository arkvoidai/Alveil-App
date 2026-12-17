import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  options: SelectOption[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, options, id: providedId, className = '', ...props },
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
      <div className="relative">
        <select
          ref={ref}
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={descId}
          className={[
            'min-h-[44px] w-full appearance-none rounded-[var(--radius-control)] border bg-[var(--surface)] pl-3.5 pr-10 text-[15px] text-[var(--ink)]',
            'transition-[border-color,background-color] duration-150',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
            'disabled:cursor-not-allowed disabled:bg-[var(--surface-sunken)] disabled:opacity-60',
            error
              ? 'border-[var(--cat-only-a-ink)]'
              : 'border-[var(--line)] hover:border-[var(--line-strong)] focus:border-[var(--ink)]',
            className,
          ].join(' ')}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-2)]"
        />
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
