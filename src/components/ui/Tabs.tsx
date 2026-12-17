import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  disabled?: boolean;
  content: ReactNode;
}

export interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  className?: string;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: TabsProps<T>) {
  const baseId = useId();
  const reducedMotion = usePrefersReducedMotion();

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const enabled = items.filter((item) => !item.disabled);
    if (enabled.length === 0) {
      return;
    }
    const currentEnabledIdx = enabled.findIndex((item) => item.id === items[idx]?.id);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = enabled[(currentEnabledIdx + 1) % enabled.length];
      if (next) {
        onChange(next.id);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev =
        enabled[(currentEnabledIdx - 1 + enabled.length) % enabled.length];
      if (prev) {
        onChange(prev.id);
      }
    }
  };

  const activeItem = items.find((item) => item.id === value) ?? items[0];

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex items-center gap-1 border-b border-[var(--line)] overflow-x-auto"
      >
        {items.map((item, index) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              id={`${baseId}-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={[
                'relative min-h-[44px] px-4 py-2.5 text-[14px] font-medium whitespace-nowrap shrink-0 cursor-pointer',
                'transition-colors duration-150',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
                'disabled:cursor-not-allowed disabled:opacity-45',
                selected
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]',
              ].join(' ')}
            >
              {item.label}
              {selected && (
                <motion.span
                  layoutId={`tab-underline-${baseId}`}
                  aria-hidden="true"
                  className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[var(--ink)]"
                  transition={
                    reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                  }
                />
              )}
            </button>
          );
        })}
      </div>
      {activeItem && (
        <div
          id={`${baseId}-panel-${activeItem.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeItem.id}`}
          className="pt-4"
        >
          {activeItem.content}
        </div>
      )}
    </div>
  );
}
