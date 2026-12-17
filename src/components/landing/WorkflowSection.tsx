import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useScroll,
} from 'motion/react';
import { Check, FileSpreadsheet, ShieldAlert } from 'lucide-react';
import {
  DURATION,
  EASE_OUT,
  usePrefersReducedMotion,
} from '../../design/motion';
import { Reveal } from '../motion/Reveal';
import { Badge } from '../ui/Badge';

interface WorkflowStep {
  id: string;
  title: string;
  summary: string;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    id: 'import',
    title: 'Add files',
    summary:
      'Drop CSV or XLSX files straight into browser memory. Leading-zero IDs stay intact.',
  },
  {
    id: 'understand',
    title: 'Understand',
    summary:
      'Inspect inferred types, empty rates, and format conflicts before any rule runs.',
  },
  {
    id: 'prepare',
    title: 'Prepare',
    summary:
      'Trim whitespace, standardise casing, and normalise currencies with clear before and after diffs.',
  },
  {
    id: 'reconcile',
    title: 'Compare',
    summary:
      'Map key columns across the first file and second file and watch every row snap to its match state.',
  },
  {
    id: 'validate',
    title: 'Check',
    summary:
      'Verify uniqueness, required keys, and numeric limits with explicit pass or fail rules.',
  },
  {
    id: 'review',
    title: 'Review',
    summary:
      'Open any flagged row to inspect left and right cell values side by side.',
  },
  {
    id: 'export',
    title: 'Export',
    summary:
      'Download clean sheets or a multi-tab report workbook with full rule history.',
  },
];

function StepStageVisual({ stepIndex }: { stepIndex: number }) {
  const reducedMotion = usePrefersReducedMotion();

  switch (stepIndex) {
    case 0: // Add files
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2 font-mono text-[12px] text-[var(--ink)] shadow-[var(--shadow-1)]">
              <FileSpreadsheet className="h-4 w-4 text-[var(--ink)]" aria-hidden="true" />
              invoices_q1.xlsx
            </span>
            <span className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2 font-mono text-[12px] text-[var(--ink)] shadow-[var(--shadow-1)]">
              <FileSpreadsheet className="h-4 w-4 text-[var(--ink)]" aria-hidden="true" />
              settlements.csv
            </span>
          </div>
          <div className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--paper-2)] p-4">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5 font-mono text-[12px] text-[var(--text-3)]">
              <span>col_01 · identifier</span>
              <span>raw preserved</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--white)] px-3.5 py-2.5">
              <span className="font-mono text-[14px] text-[var(--ink)] tabular-nums">
                &quot;00417&quot;
              </span>
              <Badge tone="match" showIcon={false}>
                Kept as 00417
              </Badge>
            </div>
          </div>
        </div>
      );

    case 1: // Understand
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[14px] font-medium text-[var(--text-2)]">
              Column type profile
            </span>
            <Badge tone="differs">3 format differences</Badge>
          </div>
          <div className="space-y-3">
            {[
              { name: 'invoice_no', type: 'identifier', pct: '100%' },
              { name: 'gross_amount', type: 'currency', pct: '94%' },
              { name: 'posted_at', type: 'date', pct: '88%' },
            ].map((col) => (
              <div key={col.name} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[14px]">
                  <span className="font-mono text-[13px] text-[var(--ink)]">{col.name}</span>
                  <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                    {col.type} · {col.pct}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper-2)]">
                  <div
                    className="h-full rounded-full bg-[var(--ink)]"
                    style={{ width: col.pct }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case 2: // Prepare
      return (
        <div className="space-y-4">
          <p className="font-mono text-[12px] text-[var(--text-3)]">
            Step · trim_whitespace + title_case
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5">
              <span className="text-label-subtle">Before</span>
              <p className="mt-2 inline-block rounded bg-[var(--cat-only-a-bg)] px-2 py-1 font-mono text-[14px] text-[var(--cat-only-a-ink)]">
                &quot;  acme  CORP &quot;
              </p>
            </div>
            <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5">
              <span className="text-label-subtle">After</span>
              <p className="mt-2 inline-block rounded bg-[var(--cat-match-bg)] px-2 py-1 font-mono text-[14px] text-[var(--cat-match-ink)]">
                &quot;Acme Corp&quot;
              </p>
            </div>
          </div>
        </div>
      );

    case 3: // Compare
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[var(--text-3)]">
            <span>First file vs Second file</span>
            <span className="font-mono text-[12px]">Key: invoice_no</span>
          </div>
          {[
            { id: '00417', status: 'match' as const, label: 'Match' },
            { id: 'INV-882', status: 'differs' as const, label: 'Differs' },
            { id: 'INV-904', status: 'only-in-A' as const, label: 'Missing' },
            { id: 'INV-731', status: 'duplicate' as const, label: 'Duplicate' },
          ].map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2.5"
            >
              <span className="font-mono text-[13px] text-[var(--ink)] tabular-nums">
                {item.id}
              </span>
              <Badge tone={item.status}>{item.label}</Badge>
            </div>
          ))}
        </div>
      );

    case 4: // Check
      return (
        <div className="space-y-3">
          {[
            { rule: 'invoice_no must be present', tone: 'match' as const, state: 'Pass' },
            { rule: 'amount >= 0.00', tone: 'match' as const, state: 'Pass' },
            { rule: 'unique key per sheet', tone: 'only-in-A' as const, state: 'Fail (1)' },
          ].map((row) => (
            <div
              key={row.rule}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2.5"
            >
              <span className="flex items-center gap-2 text-[14px] text-[var(--ink)]">
                {row.tone === 'match' ? (
                  <Check className="h-4 w-4 text-[var(--cat-match-ink)]" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[var(--cat-only-a-ink)]" aria-hidden="true" />
                )}
                <span>{row.rule}</span>
              </span>
              <Badge tone={row.tone} showIcon={false}>
                {row.state}
              </Badge>
            </div>
          ))}
        </div>
      );

    case 5: // Review
      return (
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
            <span className="font-mono text-[13px] text-[var(--ink)]">
              Inspector · INV-882
            </span>
            <Badge tone="differs">Differs</Badge>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-[14px]">
            <div className="min-w-0 rounded-[10px] border border-[var(--line)] bg-[var(--white)] p-3">
              <span className="text-label-subtle">First file</span>
              <p className="mt-1 font-mono text-[15px] text-[var(--ink)] tabular-nums">
                $1,420.00
              </p>
            </div>
            <div className="min-w-0 rounded-[10px] border border-[var(--cat-differs-ink)]/30 bg-[var(--cat-differs-bg)]/50 p-3">
              <span className="text-label-subtle">Second file</span>
              <p className="mt-1 font-mono text-[15px] text-[var(--cat-differs-ink)] tabular-nums">
                $1,395.00
              </p>
            </div>
          </div>
        </div>
      );

    default: // Export
      return (
        <motion.div
          initial={reducedMotion ? false : { x: 16, opacity: 0.7 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: DURATION.base, ease: EASE_OUT }}
          className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
            <span className="font-mono text-[13px] text-[var(--ink)]">
              comparison_report.xlsx
            </span>
            <Badge tone="accent">4 tabs ready</Badge>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {['Summary', 'Matched', 'Exceptions', 'Audit trail'].map((tab, i) => (
              <span
                key={tab}
                className={[
                  'rounded-[8px] border px-2.5 py-1 font-mono text-[12px]',
                  i === 0
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]'
                    : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                ].join(' ')}
              >
                {tab}
              </span>
            ))}
          </div>
        </motion.div>
      );
  }
}

export function WorkflowSection() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [activeStep, setActiveStep] = useState(0);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 0.25', 'end 0.85'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    const idx = Math.min(
      WORKFLOW_STEPS.length - 1,
      Math.max(0, Math.floor(latest * WORKFLOW_STEPS.length)),
    );
    setActiveStep(idx);
  });

  useEffect(() => {
    if (activeStep >= WORKFLOW_STEPS.length) {
      setActiveStep(0);
    }
  }, [activeStep]);

  const currentStep = WORKFLOW_STEPS[activeStep] ?? WORKFLOW_STEPS[0];

  const handleSelectStep = (idx: number) => {
    setActiveStep(idx);
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight * 0.65);
    const targetY = top + (idx / (WORKFLOW_STEPS.length - 1)) * totalScrollable;
    window.scrollTo({
      top: targetY,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <section
      id="workflow"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <p className="text-label-subtle">Workflow</p>
          <h2 className="mt-3 max-w-[18ch] text-h2 text-[var(--ink)]">
            Seven deliberate stages from raw export to defensible report.
          </h2>
        </Reveal>

        {/* Desktop pinned storytelling layout (>= 1024px only) */}
        <div
          ref={containerRef}
          className="mt-14 hidden lg:grid lg:grid-cols-12 lg:gap-12 lg:min-h-[220dvh]"
        >
          {/* Sticky left step list + vertical progress line */}
          <div className="min-w-0 lg:col-span-5">
            <div className="sticky top-28 relative pl-6">
              <div
                aria-hidden="true"
                className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--line)]"
              />
              <motion.div
                aria-hidden="true"
                className="absolute left-0 top-2 bottom-2 w-[2px] origin-top rounded-full bg-[var(--ink)]"
                style={{
                  scaleY: reducedMotion
                    ? (activeStep + 1) / WORKFLOW_STEPS.length
                    : scrollYProgress,
                }}
              />

              <ul className="space-y-2">
                {WORKFLOW_STEPS.map((step, idx) => {
                  const isActive = idx === activeStep;
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectStep(idx)}
                        className={[
                          'flex w-full items-start gap-3 rounded-[var(--radius-control)] px-3.5 py-3 text-left transition-colors cursor-pointer',
                          isActive
                            ? 'bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-1)]'
                            : 'border border-transparent hover:bg-[var(--paper-2)]',
                        ].join(' ')}
                      >
                        <span
                          aria-hidden="true"
                          className={[
                            'mt-2 h-2 w-2 shrink-0 rounded-full',
                            isActive
                              ? 'bg-[var(--lime)] ring-1 ring-[var(--ink)]'
                              : 'bg-[var(--line-strong)]',
                          ].join(' ')}
                        />
                        <div className="min-w-0">
                          <span
                            className={[
                              'block text-[16px] font-medium',
                              isActive ? 'text-[var(--ink)]' : 'text-[var(--text-2)]',
                            ].join(' ')}
                          >
                            {step.title}
                          </span>
                          {isActive && (
                            <span className="mt-1 block text-[14px] leading-relaxed text-[var(--text-2)]">
                              {step.summary}
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* Sticky right morphing stage card */}
          <div className="min-w-0 lg:col-span-7">
            <div className="sticky top-28 rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--white)] p-8 shadow-[var(--shadow-2)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-4">
                <h3 className="text-h3 text-[var(--ink)]">
                  {currentStep.title}
                </h3>
                <span className="text-[14px] text-[var(--text-3)]">
                  Sample data. Nothing is uploaded.
                </span>
              </div>

              <div className="mt-6 min-h-[240px]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentStep.id}
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: EASE_OUT }}
                  >
                    <StepStageVisual stepIndex={activeStep} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile & Tablet unpinned vertical stack */}
        <div className="mt-8 space-y-5 lg:hidden">
          <p className="text-[14px] text-[var(--text-3)]">
            Sample data. Nothing is uploaded.
          </p>
          {WORKFLOW_STEPS.map((step, idx) => (
            <Reveal key={step.id} delayMs={idx * 40}>
              <div className="rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--white)] p-5 shadow-[var(--shadow-1)]">
                <h3 className="text-h3 text-[var(--ink)]">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)]">
                  {step.summary}
                </p>
                <div className="mt-4 border-t border-[var(--line)] pt-4">
                  <StepStageVisual stepIndex={idx} />
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
