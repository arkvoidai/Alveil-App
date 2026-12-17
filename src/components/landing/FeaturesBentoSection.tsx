import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useInView } from 'motion/react';
import { Lock } from 'lucide-react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';
import { Reveal } from '../motion/Reveal';
import { Spotlight } from '../motion/Spotlight';
import { Tilt } from '../motion/Tilt';
import { Badge } from '../ui/Badge';

function BentoCard({
  className = '',
  tintClass,
  surface = 'light',
  children,
}: {
  className?: string;
  tintClass: string;
  surface?: 'light' | 'dark';
  children: ReactNode;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <Tilt className="h-full min-w-0">
        <Spotlight
          className={[
            'h-full min-w-0 rounded-[var(--radius-card-lg)] border p-6 sm:p-7',
            surface === 'dark'
              ? 'border-[var(--line-dark)] shadow-[var(--shadow-dark)]'
              : 'border-[var(--line)] shadow-[var(--shadow-1)]',
            tintClass,
          ].join(' ')}
        >
          {children}
        </Spotlight>
      </Tilt>
    </div>
  );
}

const STACK_SEGMENTS = [
  { label: 'Match', width: '48%', cls: 'hatch-match text-[var(--cat-match-ink)]' },
  { label: 'Differs', width: '16%', cls: 'hatch-differs text-[var(--cat-differs-ink)]' },
  { label: 'Only A', width: '10%', cls: 'hatch-only-a text-[var(--cat-only-a-ink)]' },
  { label: 'Only B', width: '10%', cls: 'hatch-only-b text-[var(--cat-only-b-ink)]' },
  { label: 'Dup', width: '8%', cls: 'hatch-duplicate text-[var(--cat-duplicate-ink)]' },
  { label: 'Amb', width: '8%', cls: 'hatch-ambiguous text-[var(--cat-ambiguous-ink)]' },
];

export function FeaturesBentoSection() {
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(sectionRef, { amount: 0.18 });
  const reducedMotion = usePrefersReducedMotion();
  const [cleanIndex, setCleanIndex] = useState(0);

  const cleanSamples = [
    { before: '"  $1,420.50 USD "', after: '1420.50' },
    { before: '"2026/03/04"', after: '2026-03-04' },
    { before: '"  acme  CORP "', after: 'Acme Corp' },
  ];

  useEffect(() => {
    if (!inView || reducedMotion) {
      return;
    }
    const timer = window.setInterval(() => {
      setCleanIndex((prev) => (prev + 1) % cleanSamples.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [inView, reducedMotion, cleanSamples.length]);

  const currentClean = cleanSamples[cleanIndex] ?? cleanSamples[0];

  return (
    <section
      id="features"
      ref={sectionRef}
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <p className="text-label-subtle">Capabilities</p>
          <h2 className="mt-3 max-w-[20ch] text-h2 text-[var(--ink)]">
            Built for messy exports, strict keys, and clean handoffs.
          </h2>
        </Reveal>

        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-12">
          {/* 1. Compare (large 7x2) */}
          <BentoCard
            className="md:col-span-2 lg:col-span-7 lg:row-span-2"
            tintClass="bg-[var(--white)]"
          >
            <div className="flex h-full min-w-0 flex-col justify-between gap-8">
              <div>
                <span className="text-label-subtle">Compare</span>
                <h3 className="mt-2.5 text-h3 text-[var(--ink)]">
                  Every row gets a status and a reason.
                </h3>
                <p className="mt-2 max-w-[46ch] text-[15px] leading-relaxed text-[var(--text-2)]">
                  No silent drops or blind lookup assumptions. Matched, differing,
                  missing, duplicate, and ambiguous rows separate cleanly with
                  colour-and-pattern distinction.
                </p>
              </div>

              <div className="space-y-4 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--paper-2)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[var(--text-3)]">
                  <span>Match breakdown</span>
                  <span>Sample data. Nothing is uploaded.</span>
                </div>
                <div className="flex h-10 w-full overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--white)]">
                  {STACK_SEGMENTS.map((seg, i) => (
                    <motion.div
                      key={seg.label}
                      initial={reducedMotion ? false : { scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{
                        duration: reducedMotion ? 0 : DURATION.base,
                        delay: reducedMotion ? 0 : i * 0.07,
                        ease: EASE_OUT,
                      }}
                      style={{ width: seg.width, transformOrigin: 'left' }}
                      className={`flex items-center justify-center border-r border-[var(--line)] last:border-r-0 font-mono text-[12px] font-medium ${seg.cls}`}
                      title={seg.label}
                    >
                      <span className="hidden sm:inline">{seg.label}</span>
                    </motion.div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="match">Match</Badge>
                  <Badge tone="differs">Differs</Badge>
                  <Badge tone="only-in-A">Only in first</Badge>
                  <Badge tone="only-in-B">Only in second</Badge>
                  <Badge tone="duplicate">Duplicate</Badge>
                  <Badge tone="ambiguous">Ambiguous</Badge>
                </div>
              </div>
            </div>
          </BentoCard>

          {/* 2. Clean (5x1) */}
          <BentoCard
            className="lg:col-span-5"
            tintClass="bg-[var(--white)]"
          >
            <span className="text-label-subtle">Clean</span>
            <h3 className="mt-2 text-h3 text-[var(--ink)]">
              Repeatable cell cleaning
            </h3>
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-3 font-mono text-[13px]">
              <span className="text-[var(--text-2)]">{currentClean.before}</span>
              <span aria-hidden="true" className="text-[var(--ink)]">
                →
              </span>
              <span className="font-medium text-[var(--cat-match-ink)]">
                {currentClean.after}
              </span>
            </div>
          </BentoCard>

          {/* 3. Check (5x1) */}
          <BentoCard
            className="lg:col-span-5"
            tintClass="bg-[var(--white)]"
          >
            <span className="text-label-subtle">Check</span>
            <h3 className="mt-2 text-h3 text-[var(--ink)]">
              Column &amp; threshold gates
            </h3>
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2 text-[14px]">
                <span className="font-mono text-[13px] text-[var(--ink)]">non_null(invoice_no)</span>
                <Badge tone="match" showIcon={false}>Pass</Badge>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2 text-[14px]">
                <span className="font-mono text-[13px] text-[var(--ink)]">unique(ledger_key)</span>
                <Badge tone="only-in-A" showIcon={false}>Error</Badge>
              </div>
            </div>
          </BentoCard>

          {/* 4. Combine (4x1) */}
          <BentoCard
            className="lg:col-span-4"
            tintClass="bg-[var(--white)]"
          >
            <span className="text-label-subtle">Combine</span>
            <h3 className="mt-2 text-h3 text-[var(--ink)]">
              Preview the row count before a join grows.
            </h3>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <div className="min-w-[84px] rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2 text-center font-mono text-[12px] text-[var(--text-2)]">
                First · 10
              </div>
              <span aria-hidden="true" className="font-mono text-[14px] text-[var(--ink)]">
                +
              </span>
              <div className="min-w-[84px] rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2 text-center font-mono text-[12px] text-[var(--text-2)]">
                Second · 10
              </div>
            </div>
          </BentoCard>

          {/* 5. Saved steps (4x1) */}
          <BentoCard
            className="lg:col-span-4"
            tintClass="bg-[var(--white)]"
          >
            <span className="text-label-subtle">Saved steps</span>
            <h3 className="mt-2 text-h3 text-[var(--ink)]">
              Save it once. Run it anytime.
            </h3>
            <div className="mt-4 flex flex-wrap gap-1.5 font-mono text-[12px]">
              <span className="rounded-[8px] border border-[var(--line)] bg-[var(--paper-2)] px-2.5 py-1 text-[var(--ink)]">
                trim: true
              </span>
              <span className="rounded-[8px] border border-[var(--line)] bg-[var(--paper-2)] px-2.5 py-1 text-[var(--ink)]">
                key: &quot;inv_id&quot;
              </span>
              <span className="rounded-[8px] border border-[var(--line)] bg-[var(--paper-2)] px-2.5 py-1 text-[var(--ink)]">
                tolerance: 0.01
              </span>
            </div>
          </BentoCard>

          {/* 6. Private by design (4x1 dark graphite contrast card) */}
          <BentoCard
            className="md:col-span-2 lg:col-span-4"
            surface="dark"
            tintClass="bg-[var(--graphite)] text-[var(--text-on-dark)]"
          >
            <span className="text-[13px] font-medium text-[var(--text-on-dark-2)]">
              Private by design
            </span>
            <h3 className="mt-2 text-h3 text-[var(--text-on-dark)]">
              Zero file uploads
            </h3>
            <div className="mt-4 flex items-center gap-3 rounded-[var(--radius-control)] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-3.5 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--lime-soft)] text-[var(--lime)]">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-[14px] leading-snug text-[var(--text-on-dark-2)]">
                Web Workers isolate every sheet inside browser RAM.
              </p>
            </div>
          </BentoCard>

          {/* 7. Audit trail (12x1 wide strip) */}
          <BentoCard
            className="md:col-span-2 lg:col-span-12"
            tintClass="bg-[var(--white)]"
          >
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <span className="text-label-subtle">Audit trail</span>
                <h3 className="mt-2 text-h3 text-[var(--ink)]">
                  Full trace from exported cell back to source row.
                </h3>
              </div>

              <div className="relative flex flex-wrap items-center gap-2 sm:gap-3">
                {['Source file', 'Sheet', 'Row', 'Rule', 'Result'].map(
                  (node, idx, arr) => (
                    <div key={node} className="flex items-center gap-2 sm:gap-3">
                      <span className="rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-1.5 font-mono text-[12px] text-[var(--ink)] shadow-[var(--shadow-1)]">
                        {node}
                      </span>
                      {idx < arr.length - 1 && (
                        <svg
                          width="22"
                          height="8"
                          viewBox="0 0 22 8"
                          fill="none"
                          aria-hidden="true"
                          className="shrink-0"
                        >
                          <line
                            x1="0"
                            y1="4"
                            x2="18"
                            y2="4"
                            stroke="var(--ink)"
                            strokeWidth="1.5"
                          />
                          <path
                            d="M15 1L20 4L15 7"
                            stroke="var(--ink)"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </div>
                  ),
                )}
              </div>
            </div>
          </BentoCard>
        </div>
      </div>
    </section>
  );
}
