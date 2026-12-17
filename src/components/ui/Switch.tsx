import { useId } from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id: providedId,
}: SwitchProps) {
  const autoId = useId();
  const id = providedId ?? autoId;
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div className="flex items-start justify-between gap-4">
      {(label || description) && (
        <div className="flex flex-col gap-0.5">
          {label && (
            <label
              htmlFor={id}
              className="cursor-pointer text-[14px] font-medium text-[var(--ink)]"
            >
              {label}
            </label>
          )}
          {description && (
            <span className="text-[14px] sm:text-[13px] text-[var(--ink-2)]">
              {description}
            </span>
          )}
        </div>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={[
          'relative inline-flex h-11 w-14 shrink-0 cursor-pointer items-center rounded-[var(--radius-pill)] p-1',
          'transition-colors duration-150',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
          'disabled:cursor-not-allowed disabled:opacity-45',
          checked
            ? 'bg-[var(--ink)]'
            : 'bg-[var(--surface-sunken)] border border-[var(--line-strong)]',
        ].join(' ')}
      >
        <motion.span
          aria-hidden="true"
          className="block h-7 w-7 rounded-full bg-[var(--surface)] shadow-[var(--shadow-1)]"
          animate={{ x: checked ? 20 : 0 }}
          transition={
            reducedMotion ? { duration: 0 } : SPRING_SNAPPY
          }
        />
      </button>
    </div>
  );
}
