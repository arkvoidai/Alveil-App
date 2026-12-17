import { useId, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Plus } from 'lucide-react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

export interface AccordionItem {
  id: string;
  title: string;
  content: ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  defaultOpenIds?: string[];
  allowMultiple?: boolean;
  surface?: 'light' | 'dark';
  icon?: 'chevron' | 'plus';
  className?: string;
}

export function Accordion({
  items,
  defaultOpenIds = [],
  allowMultiple = false,
  surface = 'light',
  icon = 'chevron',
  className = '',
}: AccordionProps) {
  const [openIds, setOpenIds] = useState<string[]>(defaultOpenIds);
  const baseId = useId();
  const reducedMotion = usePrefersReducedMotion();
  const isDark = surface === 'dark';

  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const isOpen = prev.includes(id);
      if (isOpen) {
        return prev.filter((item) => item !== id);
      }
      return allowMultiple ? [...prev, id] : [id];
    });
  };

  return (
    <div
      data-surface={surface}
      className={[
        'divide-y border-y',
        isDark
          ? 'divide-[var(--line-dark)] border-[var(--line-dark)]'
          : 'divide-[var(--line)] border-[var(--line)]',
        className,
      ].join(' ')}
    >
      {items.map((item) => {
        const isOpen = openIds.includes(item.id);
        const buttonId = `${baseId}-btn-${item.id}`;
        const panelId = `${baseId}-panel-${item.id}`;

        return (
          <div key={item.id}>
            <button
              id={buttonId}
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggle(item.id)}
              className={[
                'flex min-h-[56px] w-full items-center justify-between gap-4 py-4 text-left text-[15px] sm:text-[16px] font-medium transition-colors cursor-pointer',
                isDark
                  ? 'text-[var(--text-on-dark)] hover:text-[var(--lime)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lime)]'
                  : 'text-[var(--ink)] hover:text-[var(--text-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
              ].join(' ')}
            >
              <span className="min-w-0 wrap-anywhere">{item.title}</span>
              {icon === 'plus' ? (
                <Plus
                  aria-hidden="true"
                  className={[
                    'h-4 w-4 shrink-0 transition-transform duration-200',
                    isDark
                      ? isOpen
                        ? 'rotate-45 text-[var(--lime)]'
                        : 'text-[var(--text-on-dark-2)]'
                      : isOpen
                        ? 'rotate-45 text-[var(--ink)]'
                        : 'text-[var(--ink-2)]',
                  ].join(' ')}
                />
              ) : (
                <ChevronDown
                  aria-hidden="true"
                  className={[
                    'h-4 w-4 shrink-0 transition-transform duration-200',
                    isDark ? 'text-[var(--text-on-dark-2)]' : 'text-[var(--ink-2)]',
                    isOpen ? 'rotate-180' : '',
                  ].join(' ')}
                />
              )}
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  initial={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, height: 0 }
                  }
                  animate={
                    reducedMotion
                      ? { opacity: 1 }
                      : { opacity: 1, height: 'auto' }
                  }
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, height: 0 }
                  }
                  transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                  className="overflow-hidden"
                >
                  <div
                    className={[
                      'pb-5 text-[14px] sm:text-[15px] leading-relaxed',
                      isDark ? 'text-[var(--text-on-dark-2)]' : 'text-[var(--ink-2)]',
                    ].join(' ')}
                  >
                    {item.content}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
