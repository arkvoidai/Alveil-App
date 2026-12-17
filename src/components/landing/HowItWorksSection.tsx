import { useRef } from 'react';
import { motion, useInView } from 'motion/react';
import { ArrowDownToLine, FileSpreadsheet } from 'lucide-react';
import {
  DURATION,
  EASE_OUT,
  SPRING_SOFT,
  usePrefersReducedMotion,
} from '../../design/motion';

function SceneAddFiles({
  active,
  reducedMotion,
}: {
  active: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="flex min-h-[148px] flex-col justify-between rounded-[18px] border border-[var(--line)] bg-[var(--paper)] p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <motion.div
          animate={
            reducedMotion || !active
              ? { y: 0, opacity: 1 }
              : { y: [-4, 0, 0, -4], opacity: [0.85, 1, 1, 0.85] }
          }
          transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] shadow-[var(--shadow-1)]"
        >
          <FileSpreadsheet className="h-3 w-3 text-[var(--slate)]" />
          <span>orders.xlsx</span>
        </motion.div>
        <motion.div
          animate={
            reducedMotion || !active
              ? { y: 0, opacity: 1 }
              : { y: [-6, 0, 0, -6], opacity: [0.85, 1, 1, 0.85] }
          }
          transition={{
            duration: 4.4,
            delay: 0.2,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] shadow-[var(--shadow-1)]"
        >
          <FileSpreadsheet className="h-3 w-3 text-[var(--slate)]" />
          <span>payouts.csv</span>
        </motion.div>
      </div>

      <div className="mt-3 flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--white)] px-3 py-2 font-mono text-[12px]">
        <span className="text-[var(--text-3)]">ID kept as text</span>
        <span className="rounded-[6px] bg-[var(--lime-soft)] px-2 py-0.5 font-medium text-[var(--lime-deep)]">
          00417
        </span>
      </div>
    </div>
  );
}

function SceneMatchColumn({
  active,
  reducedMotion,
}: {
  active: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="relative flex min-h-[148px] items-center justify-between gap-2 rounded-[18px] border border-[var(--line)] bg-[var(--paper)] p-4"
    >
      <div className="flex flex-col gap-1.5">
        <span className="rounded-[8px] border border-[var(--ink)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--ink)] shadow-[var(--shadow-1)]">
          Invoice No
        </span>
        <span className="rounded-[8px] border border-[var(--line)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-3)]">
          Issue Date
        </span>
      </div>

      <svg
        viewBox="0 0 80 48"
        className="h-12 w-16 shrink-0 overflow-visible"
        fill="none"
      >
        <path
          d="M4 12 C 32 12, 48 34, 76 34"
          stroke="var(--line-strong)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <motion.path
          d="M4 12 C 32 12, 48 34, 76 34"
          stroke="var(--ink)"
          strokeWidth="2.2"
          strokeLinecap="round"
          initial={{ pathLength: reducedMotion ? 1 : 0 }}
          animate={
            reducedMotion
              ? { pathLength: 1 }
              : active
                ? { pathLength: [0, 1, 1] }
                : { pathLength: 1 }
          }
          transition={{
            duration: 3.2,
            repeat: active && !reducedMotion ? Infinity : 0,
            ease: EASE_OUT,
          }}
        />
        <circle cx="4" cy="12" r="3" fill="var(--lime)" stroke="var(--ink)" strokeWidth="1.5" />
        <circle cx="76" cy="34" r="3" fill="var(--lime)" stroke="var(--ink)" strokeWidth="1.5" />
      </svg>

      <div className="flex flex-col gap-1.5">
        <span className="rounded-[8px] border border-[var(--line)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-3)]">
          Posted
        </span>
        <span className="rounded-[8px] border border-[var(--ink)] bg-[var(--white)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--ink)] shadow-[var(--shadow-1)]">
          Bill Reference
        </span>
      </div>
    </div>
  );
}

function SceneReportTile({
  active,
  reducedMotion,
}: {
  active: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="flex min-h-[148px] flex-col justify-between rounded-[18px] border border-[var(--line)] bg-[var(--paper)] p-4"
    >
      <motion.div
        animate={
          reducedMotion || !active
            ? { x: 0, opacity: 1 }
            : { x: [-6, 0, 0], opacity: [0.85, 1, 1] }
        }
        transition={{ duration: 3.6, repeat: Infinity, ease: EASE_OUT }}
        className="flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--white)] px-3 py-2.5 shadow-[var(--shadow-1)]"
      >
        <div className="flex flex-wrap gap-1.5 font-mono text-[10px] font-medium">
          <span className="rounded-[6px] bg-[var(--cat-match-bg)] px-2 py-0.5 text-[var(--cat-match-ink)]">
            Matches
          </span>
          <span className="rounded-[6px] bg-[var(--cat-differs-bg)] px-2 py-0.5 text-[var(--cat-differs-ink)]">
            Differs
          </span>
          <span className="rounded-[6px] bg-[var(--cat-only-a-bg)] px-2 py-0.5 text-[var(--cat-only-a-ink)]">
            Missing
          </span>
        </div>

        <motion.span
          animate={
            reducedMotion || !active
              ? { y: 0 }
              : { y: [0, 3, 0, 0] }
          }
          transition={{
            duration: 3.6,
            times: [0, 0.35, 0.55, 1],
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--lime)]"
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
        </motion.span>
      </motion.div>

      <div className="mt-3 flex items-center justify-between px-1 font-mono text-[11px] text-[var(--text-3)]">
        <span>report_reconciled.xlsx</span>
        <span>Ready</span>
      </div>
    </div>
  );
}

const STEPS = [
  {
    id: 'add',
    title: 'Add your files',
    sentence:
      'Drop any two Excel or CSV files straight in and keep leading zeros intact.',
  },
  {
    id: 'match',
    title: 'Choose what to match',
    sentence:
      'Link the identifying column between both sheets, even when headers differ.',
  },
  {
    id: 'report',
    title: 'Get your report',
    sentence:
      'Review every match, change, and gap clearly, then export a clean workbook.',
  },
] as const;

export function HowItWorksSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { amount: 0.2 });
  const hasEntered = useInView(sectionRef, { once: true, amount: 0.2 });
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      data-theme="light"
      className="bg-[var(--paper)] px-4 pb-28 pt-20 sm:px-6 sm:pb-36 sm:pt-28"
    >
      <div className="mx-auto w-full max-w-[1240px]">
        <motion.h2
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
          animate={
            hasEntered || reducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: 20 }
          }
          transition={{ duration: reducedMotion ? 0 : DURATION.base, ease: EASE_OUT }}
          className="text-h2 max-w-[16ch] text-[var(--ink)]"
        >
          Three steps. No formulas.
        </motion.h2>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {STEPS.map((step, index) => (
            <motion.article
              key={step.id}
              initial={
                reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }
              }
              animate={
                hasEntered || reducedMotion
                  ? { opacity: 1, y: 0 }
                  : { opacity: 0, y: 24 }
              }
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { ...SPRING_SOFT, delay: index * 0.12 }
              }
              className="flex min-w-0 flex-col justify-between gap-5 rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--white)] p-6 shadow-[var(--shadow-1)] sm:p-7"
            >
              {step.id === 'add' && (
                <SceneAddFiles active={inView} reducedMotion={reducedMotion} />
              )}
              {step.id === 'match' && (
                <SceneMatchColumn active={inView} reducedMotion={reducedMotion} />
              )}
              {step.id === 'report' && (
                <SceneReportTile active={inView} reducedMotion={reducedMotion} />
              )}

              <div className="min-w-0">
                <h3 className="text-h3 text-[var(--ink)]">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)] wrap-anywhere">
                  {step.sentence}
                </p>
              </div>
            </motion.article>
          ))}
        </div>

        {/* Continuous step progress track */}
        <div
          aria-hidden="true"
          className="mt-8 h-[2px] w-full overflow-hidden rounded-full bg-[var(--line)]"
        >
          <motion.div
            initial={{ scaleX: reducedMotion ? 1 : 0 }}
            animate={hasEntered || reducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
            transition={{
              duration: reducedMotion ? 0 : DURATION.dramatic,
              ease: EASE_OUT,
            }}
            className="h-full w-full origin-left bg-[var(--ink)]"
          />
        </div>
      </div>
    </section>
  );
}
