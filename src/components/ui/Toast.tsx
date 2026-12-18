import { create } from 'zustand';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: ToastAction;
}

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => string;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast, durationMs = 4200) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { ...toast, id }],
    }));
    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, durationMs);
    }
    return id;
  },
  dismiss: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export function toast(
  title: string,
  options?: {
    description?: string;
    tone?: ToastTone;
    durationMs?: number;
    action?: ToastAction;
  },
): string {
  return useToastStore.getState().push(
    {
      title,
      description: options?.description,
      tone: options?.tone ?? 'info',
      action: options?.action,
    },
    options?.durationMs,
  );
}

function ToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') {
    return (
      <CheckCircle2
        className="h-4 w-4 shrink-0 text-[var(--cat-match-ink)]"
        aria-hidden="true"
      />
    );
  }
  if (tone === 'error') {
    return (
      <AlertCircle
        className="h-4 w-4 shrink-0 text-[var(--cat-only-a-ink)]"
        aria-hidden="true"
      />
    );
  }
  return (
    <Info
      className="h-4 w-4 shrink-0 text-[var(--ink)]"
      aria-hidden="true"
    />
  );
}

export function ToastViewport() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[var(--z-toast)] flex flex-col items-center gap-2 px-4 pb-[env(safe-area-inset-bottom)]"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            layout={!reducedMotion}
            initial={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }
            }
            animate={
              reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }
            }
            transition={reducedMotion ? { duration: 0.14 } : SPRING_SNAPPY}
            className="pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[var(--ink)] shadow-[var(--shadow-2)]"
          >
            <span className="mt-0.5">
              <ToneIcon tone={item.tone} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium text-[var(--ink)]">
                {item.title}
              </p>
              {item.description && (
                <p className="mt-0.5 text-[14px] sm:text-[13px] text-[var(--ink-2)]">
                  {item.description}
                </p>
              )}
              {item.action && (
                <button
                  type="button"
                  onClick={() => {
                    item.action?.onClick();
                    dismiss(item.id);
                  }}
                  className="mt-2 inline-flex min-h-[44px] sm:min-h-[32px] items-center rounded-[var(--radius-pill)] border border-[var(--lime-deep)]/30 bg-[var(--lime-soft)] px-3 text-[14px] sm:text-[12px] font-medium text-[var(--lime-deep)] hover:brightness-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                >
                  {item.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
              className="flex h-11 w-11 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--ink-2)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
