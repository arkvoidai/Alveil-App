import { useRef } from 'react';
import { motion, useInView } from 'motion/react';
import {
  ArrowDownToLine,
  BookmarkCheck,
  Check,
  Columns2,
  Copy,
  Sparkles,
} from 'lucide-react';
import { Spotlight } from '../motion/Spotlight';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

type FeatureId =
  | 'compare'
  | 'clean'
  | 'duplicates'
  | 'combine'
  | 'save'
  | 'export';

interface FeatureItem {
  id: FeatureId;
  title: string;
  sentence: string;
}

const FEATURES: FeatureItem[] = [
  {
    id: 'compare',
    title: 'Compare side by side',
    sentence:
      'Line up two sheets and immediately see matching rows, changed values, and missing records.',
  },
  {
    id: 'clean',
    title: 'Clean up before matching',
    sentence:
      'Trim stray spaces, unify text casing, and tidy messy dates without altering your original file.',
  },
  {
    id: 'duplicates',
    title: 'Duplicate and gap protection',
    sentence:
      'Repeated IDs and blank key cells are clearly flagged for review instead of silently guessed.',
  },
  {
    id: 'combine',
    title: 'Combine files without VLOOKUP',
    sentence:
      'Pull verified columns from one export into another without fragile spreadsheet formulas.',
  },
  {
    id: 'save',
    title: 'Save your rules',
    sentence:
      'Store column pairings and cleaning steps as reusable recipes for next month’s run.',
  },
  {
    id: 'export',
    title: 'Export with a clear summary',
    sentence:
      'Download a clean Excel workbook with status tags and a record of every matching rule applied.',
  },
];

function FeatureScene({
  id,
  active,
  reducedMotion,
}: {
  id: FeatureId;
  active: boolean;
  reducedMotion: boolean;
}) {
  const animateLoop = active && !reducedMotion;

  switch (id) {
    case 'compare':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] flex-col justify-center gap-2 rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4"
        >
          <div className="flex items-center justify-between rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-3 py-1.5 font-mono text-[11px]">
            <span className="text-[var(--text-on-dark-2)]">INV-412</span>
            <motion.span
              animate={animateLoop ? { opacity: [0.55, 1, 0.55] } : { opacity: 1 }}
              transition={{ duration: 2.8, repeat: Infinity }}
              className="rounded-full bg-[var(--cat-match-dark-bg)] px-2 py-0.5 text-[var(--lime)]"
            >
              Match
            </motion.span>
          </div>
          <div className="flex items-center justify-between rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-3 py-1.5 font-mono text-[11px]">
            <span className="text-[var(--text-on-dark-2)]">INV-413</span>
            <span className="rounded-full bg-[var(--cat-differs-dark-bg)] px-2 py-0.5 text-[var(--cat-differs-bg)]">
              $890 vs $845
            </span>
          </div>
        </div>
      );

    case 'clean':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] flex-col justify-center gap-2 rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4 font-mono text-[11px]"
        >
          <div className="flex items-center justify-between text-[var(--text-on-dark-3)]">
            <span>&quot; acme  CORP &quot;</span>
            <Sparkles className="h-3.5 w-3.5 text-[var(--lime)]" />
          </div>
          <motion.div
            animate={animateLoop ? { x: [0, 2, 0] } : { x: 0 }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="flex items-center justify-between rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-3 py-2 text-[var(--text-on-dark)]"
          >
            <span>Acme Corp</span>
            <span className="text-[var(--lime)]">Cleaned</span>
          </motion.div>
        </div>
      );

    case 'duplicates':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] flex-col justify-center gap-2 rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4 font-mono text-[11px]"
        >
          <div className="flex items-center justify-between rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-3 py-2">
            <span className="text-[var(--text-on-dark)]">INV-1004</span>
            <motion.span
              animate={
                animateLoop
                  ? { scale: [1, 1.06, 1] }
                  : { scale: 1 }
              }
              transition={{ duration: 2.6, repeat: Infinity }}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--cat-duplicate-dark-bg)] px-2 py-0.5 text-[var(--cat-duplicate-bg)]"
            >
              <Copy className="h-3 w-3" />
              <span>2x flagged</span>
            </motion.span>
          </div>
          <div className="px-1 text-[11px] text-[var(--text-on-dark-3)]">
            Held for review · never auto-picked
          </div>
        </div>
      );

    case 'combine':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] items-center justify-between gap-2 rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4 font-mono text-[11px]"
        >
          <div className="flex items-center gap-1.5 rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-2.5 py-2 text-[var(--text-on-dark-2)]">
            <Columns2 className="h-3.5 w-3.5 text-[var(--text-on-dark-3)]" />
            <span>Sheet A</span>
          </div>
          <motion.div
            animate={animateLoop ? { x: [-3, 3, -3] } : { x: 0 }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            className="h-[2px] flex-1 bg-[var(--lime)]"
          />
          <div className="rounded-[8px] border border-[var(--line-dark-strong)] bg-[var(--ink)] px-2.5 py-2 text-[var(--lime)]">
            + Verified cols
          </div>
        </div>
      );

    case 'save':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] flex-col justify-center gap-2 rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4 font-mono text-[11px]"
        >
          <div className="flex items-center justify-between rounded-[8px] border border-[var(--line-dark)] bg-[var(--ink)] px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-on-dark)]">
              <BookmarkCheck className="h-3.5 w-3.5 text-[var(--lime)]" />
              <span>Month-end close</span>
            </span>
            <motion.span
              animate={animateLoop ? { opacity: [0.6, 1, 0.6] } : { opacity: 1 }}
              transition={{ duration: 3, repeat: Infinity }}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--ink)]"
            >
              <Check className="h-3 w-3" />
            </motion.span>
          </div>
          <div className="px-1 text-[11px] text-[var(--text-on-dark-3)]">
            Rules only · zero data saved
          </div>
        </div>
      );

    case 'export':
      return (
        <div
          aria-hidden="true"
          className="flex min-h-[112px] items-center justify-between rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] p-4 font-mono text-[11px]"
        >
          <div className="flex flex-col gap-1">
            <span className="text-[var(--text-on-dark)]">
              audit_march.xlsx
            </span>
            <span className="text-[var(--text-on-dark-3)]">
              4 sheets · Summary tab
            </span>
          </div>
          <motion.span
            animate={animateLoop ? { y: [0, 3, 0] } : { y: 0 }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--ink)]"
          >
            <ArrowDownToLine className="h-4 w-4" />
          </motion.span>
        </div>
      );
  }
}

export function FeaturesSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { amount: 0.15 });
  const hasEntered = useInView(sectionRef, { once: true, amount: 0.15 });
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section
      id="features"
      ref={sectionRef}
      data-theme="dark"
      data-surface="dark"
      className="px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-[1240px]">
        <motion.h2
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
          animate={
            hasEntered || reducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: 20 }
          }
          transition={{ duration: reducedMotion ? 0 : DURATION.base, ease: EASE_OUT }}
          className="text-h2 max-w-[18ch] text-[var(--text-on-dark)]"
        >
          One workbench for the whole job.
        </motion.h2>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feat, idx) => (
            <motion.div
              key={feat.id}
              initial={
                reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }
              }
              animate={
                hasEntered || reducedMotion
                  ? { opacity: 1, y: 0 }
                  : { opacity: 0, y: 20 }
              }
              transition={{
                duration: reducedMotion ? 0 : DURATION.base,
                delay: reducedMotion ? 0 : idx * 0.06,
                ease: EASE_OUT,
              }}
              className="h-full"
            >
              <Spotlight
                variant="lime-border"
                hoverLift
                className="h-full rounded-[var(--radius-card-lg)] border border-[var(--line-dark)] bg-[var(--graphite)]"
              >
                <div className="flex h-full min-w-0 flex-col justify-between gap-5 p-6">
                  <FeatureScene
                    id={feat.id}
                    active={inView}
                    reducedMotion={reducedMotion}
                  />
                  <div className="min-w-0">
                    <h3 className="text-h3 text-[var(--text-on-dark)]">
                      {feat.title}
                    </h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-on-dark-2)] wrap-anywhere">
                      {feat.sentence}
                    </p>
                  </div>
                </div>
              </Spotlight>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
