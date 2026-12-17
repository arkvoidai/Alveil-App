import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useInView } from 'motion/react';
import { ArrowRight, Globe, Laptop, ShieldCheck, X } from 'lucide-react';
import { usePrefersReducedMotion } from '../../design/motion';

function FlowDotConnector({
  active,
  reducedMotion,
}: {
  active: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="relative flex h-8 w-px items-center justify-center md:h-px md:w-12 lg:w-16"
    >
      <div className="h-full w-[2px] bg-[var(--line-dark-strong)] md:h-[2px] md:w-full" />
      {!reducedMotion && active && (
        <motion.span
          className="absolute h-2 w-2 rounded-full bg-[var(--lime)] hidden md:block"
          animate={{ x: [-20, 20], opacity: [0, 1, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
        />
      )}
    </div>
  );
}

const PRIVACY_COLUMNS = [
  {
    title: 'What stays on your device',
    body: 'Your CSV and Excel files, row values, column headers, comparison output, and exported audit reports stay inside your browser tab.',
  },
  {
    title: 'What you can choose to save',
    body: 'If you sign in later, only reusable schema recipes and preference settings sync — never your spreadsheet rows or customer figures.',
  },
  {
    title: 'What we never collect',
    body: 'Zero uploaded spreadsheet content, zero third-party ad pixels, and zero silent harvesting of your financial or operational records.',
  },
] as const;

export function PrivacySection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { amount: 0.2 });
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section
      id="privacy"
      ref={sectionRef}
      data-theme="dark"
      data-surface="dark"
      className="px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-[1240px]">
        <h2 className="text-display-l max-w-[18ch] text-[var(--text-on-dark)]">
          Your files never leave your device.
        </h2>

        {/* Privacy boundary diagram */}
        <div className="mt-12 flex flex-col items-stretch gap-6 lg:flex-row lg:items-center">
          {/* Dashed Your Device boundary */}
          <div className="flex-1 rounded-[var(--radius-card-lg)] border border-dashed border-[var(--line-dark-strong)] bg-[var(--graphite)] p-5 sm:p-7">
            <div className="flex items-center gap-2 font-mono text-[12px] text-[var(--text-on-dark-2)]">
              <Laptop className="h-4 w-4 text-[var(--lime)]" aria-hidden="true" />
              <span>Your device</span>
            </div>

            <div className="mt-5 flex flex-col items-center gap-3 md:flex-row md:justify-between">
              <div className="w-full rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-4 py-4 text-center md:w-auto md:flex-1">
                <div className="text-[14px] font-semibold text-[var(--text-on-dark)]">
                  Your file
                </div>
                <div className="mt-1 font-mono text-[12px] text-[var(--text-on-dark-3)]">
                  CSV or XLSX
                </div>
              </div>

              <FlowDotConnector active={inView} reducedMotion={reducedMotion} />

              <div className="w-full rounded-[16px] border border-[var(--lime)]/45 bg-[var(--ink)] px-4 py-4 text-center md:w-auto md:flex-[1.3]">
                <div className="inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold text-[var(--text-on-dark)]">
                  <ShieldCheck
                    className="h-4 w-4 text-[var(--lime)]"
                    aria-hidden="true"
                  />
                  <span>Alveil running in your browser</span>
                </div>
                <div className="mt-1 font-mono text-[12px] text-[var(--lime)]">
                  Local Web Worker
                </div>
              </div>

              <FlowDotConnector active={inView} reducedMotion={reducedMotion} />

              <div className="w-full rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-4 py-4 text-center md:w-auto md:flex-1">
                <div className="text-[14px] font-semibold text-[var(--text-on-dark)]">
                  Your report
                </div>
                <div className="mt-1 font-mono text-[12px] text-[var(--text-on-dark-3)]">
                  Exported locally
                </div>
              </div>
            </div>
          </div>

          {/* Air-gap connector + Outside Internet node */}
          <div className="flex flex-col items-center gap-3 lg:flex-row">
            <div className="flex flex-col items-center gap-1.5 lg:flex-row">
              <div
                aria-hidden="true"
                className="h-8 w-px border-l border-dashed border-[var(--line-dark-strong)] lg:h-px lg:w-12 lg:border-l-0 lg:border-t"
              />
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line-dark-strong)] bg-[var(--graphite)] text-[var(--text-on-dark)]">
                <X className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="font-mono text-[12px] text-[var(--text-on-dark-2)] whitespace-nowrap">
                Nothing is sent
              </span>
            </div>

            <div className="flex w-full items-center justify-center gap-3 rounded-[var(--radius-card-lg)] border border-[var(--line-dark)] bg-[var(--graphite)] px-6 py-5 text-center lg:w-auto lg:flex-col">
              <Globe
                className="h-5 w-5 text-[var(--text-on-dark-3)]"
                aria-hidden="true"
              />
              <div>
                <div className="text-[14px] font-medium text-[var(--text-on-dark-2)]">
                  Internet
                </div>
                <div className="font-mono text-[11px] text-[var(--text-on-dark-3)]">
                  Zero file uploads
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Three explanatory columns */}
        <div className="mt-12 grid grid-cols-1 gap-8 border-t border-[var(--line-dark)] pt-10 md:grid-cols-3">
          {PRIVACY_COLUMNS.map((col) => (
            <div key={col.title} className="min-w-0">
              <h3 className="text-h3 text-[var(--text-on-dark)]">
                {col.title}
              </h3>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--text-on-dark-2)] wrap-anywhere">
                {col.body}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-8">
          <Link
            to="/security"
            className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-medium text-[var(--lime)] underline-offset-4 hover:underline"
          >
            <span>Read the security overview</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
