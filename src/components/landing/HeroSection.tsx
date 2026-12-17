import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import {
  DURATION,
  EASE_OUT,
  usePrefersReducedMotion,
} from '../../design/motion';
import { Magnetic } from '../motion/Magnetic';
import { Marquee } from '../motion/Marquee';
import { Reveal } from '../motion/Reveal';
import { Button } from '../ui/Button';
import { Pill } from '../ui/Pill';
import { VeilStage } from './VeilStage';

const FILE_TYPE_CHIPS = [
  'CSV',
  'XLSX',
  'Accounting exports',
  'Invoice records',
  'Bank statements',
  'CRM exports',
  'Inventory reports',
  'Supplier price lists',
  'HR rosters',
  'Procurement logs',
];

export function HeroSection() {
  const reducedMotion = usePrefersReducedMotion();

  const scrollToDemo = () => {
    const el = document.getElementById('live-demo');
    if (el) {
      el.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  return (
    <section className="pt-28 pb-12 sm:pt-32 lg:pt-36">
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <div className="flex flex-col items-start">
          <Reveal delayMs={0}>
            <Pill tone="neutral" className="text-[14px]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[var(--lime)] ring-1 ring-[var(--ink)]/25"
              />
              <span>Local spreadsheet workbench by Arkvoid</span>
            </Pill>
          </Reveal>

          {/* Headline: display-xl with TextLines-style masked rise + lime marker underline under "agree." */}
          <h1 className="mt-7 max-w-[16ch] text-display-xl text-[var(--ink)]">
            <span className="sr-only">Make two spreadsheets agree.</span>
            <span aria-hidden="true" className="block">
              <span className="block overflow-hidden">
                <motion.span
                  className="block"
                  initial={reducedMotion ? { opacity: 0 } : { y: '105%', opacity: 0 }}
                  animate={reducedMotion ? { opacity: 1 } : { y: '0%', opacity: 1 }}
                  transition={{
                    duration: reducedMotion ? DURATION.fast : DURATION.slow,
                    delay: 0.04,
                    ease: EASE_OUT,
                  }}
                >
                  Make two
                </motion.span>
              </span>
              <span className="block overflow-hidden">
                <motion.span
                  className="block"
                  initial={reducedMotion ? { opacity: 0 } : { y: '105%', opacity: 0 }}
                  animate={reducedMotion ? { opacity: 1 } : { y: '0%', opacity: 1 }}
                  transition={{
                    duration: reducedMotion ? DURATION.fast : DURATION.slow,
                    delay: 0.11,
                    ease: EASE_OUT,
                  }}
                >
                  spreadsheets
                </motion.span>
              </span>
              <span className="block overflow-hidden pb-3">
                <motion.span
                  className="inline-block"
                  initial={reducedMotion ? { opacity: 0 } : { y: '105%', opacity: 0 }}
                  animate={reducedMotion ? { opacity: 1 } : { y: '0%', opacity: 1 }}
                  transition={{
                    duration: reducedMotion ? DURATION.fast : DURATION.slow,
                    delay: 0.18,
                    ease: EASE_OUT,
                  }}
                >
                  <span className="relative inline-block">
                    <span className="relative z-10">agree.</span>
                    <svg
                      viewBox="0 0 280 24"
                      fill="none"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute -bottom-1.5 left-0 z-0 h-[14px] w-full"
                    >
                      <motion.path
                        d="M4 16 C 68 7, 198 6, 276 14"
                        stroke="var(--lime)"
                        strokeWidth="8"
                        strokeLinecap="round"
                        initial={{
                          pathLength: reducedMotion ? 1 : 0,
                          opacity: reducedMotion ? 1 : 0.4,
                        }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{
                          duration: reducedMotion ? 0 : 0.55,
                          delay: reducedMotion ? 0 : 0.62,
                          ease: EASE_OUT,
                        }}
                      />
                    </svg>
                  </span>
                </motion.span>
              </span>
            </span>
          </h1>

          <Reveal delayMs={240}>
            <p className="mt-6 max-w-[52ch] text-[18px] leading-[1.6] text-[var(--text-2)] sm:text-[20px]">
              Alveil imports, cleans, matches and verifies your business data,
              then hands you a report you can defend. Everything runs privately
              in your browser.
            </p>
          </Reveal>

          <Reveal delayMs={310}>
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Magnetic>
                <Link to="/app">
                  <Button
                    variant="primary"
                    size="lg"
                    shape="pill"
                    trailingIcon={
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    }
                  >
                    Open the workbench
                  </Button>
                </Link>
              </Magnetic>

              <Button
                variant="secondary"
                size="lg"
                shape="pill"
                onClick={scrollToDemo}
                trailingIcon={
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                }
              >
                See how it works
              </Button>
            </div>
          </Reveal>

          <Reveal delayMs={380}>
            <p className="mt-5 text-[14px] text-[var(--text-3)]">
              Works with CSV and XLSX. Nothing is uploaded. Free to start.
            </p>
          </Reveal>
        </div>

        <VeilStage />
      </div>

      {/* File-type marquee below the stage */}
      <div className="mt-10 border-y border-[var(--line)] bg-[var(--paper-2)] py-4">
        <Marquee durationSec={42} gapClassName="gap-4 pr-4">
          {FILE_TYPE_CHIPS.map((label) => (
            <span
              key={label}
              className="inline-flex items-center rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-4 py-1.5 text-[14px] font-medium text-[var(--text-2)] shadow-[var(--shadow-1)] whitespace-nowrap"
            >
              {label}
            </span>
          ))}
        </Marquee>
      </div>
    </section>
  );
}
