import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';
import { Reveal } from '../motion/Reveal';

interface FaqEntry {
  id: string;
  question: string;
  answer: ReactNode;
}

const FAQ_ENTRIES: FaqEntry[] = [
  {
    id: 'uploaded',
    question: 'Are my files uploaded?',
    answer:
      'No. Files are parsed, cleaned, validated, and reconciled entirely inside browser memory and isolated Web Workers. Your spreadsheet contents never cross the network.',
  },
  {
    id: 'formats',
    question: 'Which formats work?',
    answer: (
      <>
        CSV, TSV, XLSX, XLS, ODS, and flat JSON exports are supported in the
        format specification. See{' '}
        <Link
          to="/formats"
          className="text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
        >
          Supported Formats
        </Link>{' '}
        for details on raw values and formatted display text.
      </>
    ),
  },
  {
    id: 'ai',
    question: 'Does it use AI?',
    answer:
      'Core matching is deterministic and nothing is sent to an AI service. Key matching, numeric tolerances, and validation checks run using transparent, repeatable rules you configure.',
  },
  {
    id: 'size',
    question: 'How large can files be?',
    answer: (
      <>
        Limits are published after benchmarking in your browser&apos;s memory
        envelope. Read{' '}
        <Link
          to="/limitations"
          className="text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
        >
          Known Limitations
        </Link>{' '}
        for browser RAM guidance and cached-formula behaviour.
      </>
    ),
  },
  {
    id: 'rely',
    question: 'Can I rely on the results?',
    answer:
      'Alveil is a verification aid; review results before relying on them for accounting closes, tax filings, payroll disbursements, or vendor settlements.',
  },
  {
    id: 'duplicates',
    question: 'What happens to duplicates?',
    answer:
      'Never silently matched; flagged for review. Repeated keys on either sheet are separated into explicit Duplicate or Ambiguous statuses so hidden rows never slip through.',
  },
  {
    id: 'free-plan',
    question: 'Is there a free plan?',
    answer:
      'Yes. Free includes local CSV and XLSX import, preview, basic cleaning, two-file comparison, basic checks, and standard export with no account required.',
  },
];

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>('uploaded');
  const baseId = useId();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section
      id="faq"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Reveal>
              <p className="text-label-subtle">FAQ</p>
              <h2 className="mt-3 text-h2 text-[var(--ink)]">
                Direct answers.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-2)]">
                Clear details on local execution, determinism, and where
                ALVEIL&apos;s boundaries sit.
              </p>
            </Reveal>
          </div>

          <div className="min-w-0 lg:col-span-8 divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {FAQ_ENTRIES.map((item) => {
              const isOpen = openId === item.id;
              const btnId = `${baseId}-btn-${item.id}`;
              const panelId = `${baseId}-panel-${item.id}`;

              return (
                <div key={item.id}>
                  <button
                    id={btnId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    className="flex min-h-[60px] w-full items-center justify-between gap-4 py-4 text-left text-[17px] font-medium text-[var(--ink)] transition-colors hover:text-[var(--text-2)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                  >
                    <span>{item.question}</span>
                    <motion.span
                      aria-hidden="true"
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.2, ease: EASE_OUT }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]"
                    >
                      <Plus className="h-4 w-4" />
                    </motion.span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={panelId}
                        role="region"
                        aria-labelledby={btnId}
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
                        <p className="pb-5 prose-measure text-[15px] leading-relaxed text-[var(--text-2)]">
                          {item.answer}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
