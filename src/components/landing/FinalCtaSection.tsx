import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { usePrefersReducedMotion } from '../../design/motion';
import { Magnetic } from '../motion/Magnetic';
import { Reveal } from '../motion/Reveal';
import { Button } from '../ui/Button';

export interface FinalCtaSectionProps {
  onOpenWaitlist: (source: string) => void;
}

export function FinalCtaSection({ onOpenWaitlist }: FinalCtaSectionProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const { scrollYProgress } = useScroll({
    target: cardRef,
    offset: ['start end', 'end start'],
  });

  const leftSheetY = useTransform(scrollYProgress, [0, 1], [32, -32]);
  const rightSheetY = useTransform(scrollYProgress, [0, 1], [-24, 28]);

  return (
    <section className="py-[clamp(80px,12vw,160px)]">
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <div
          ref={cardRef}
          className="relative overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--white)] px-6 py-14 sm:px-12 sm:py-20 shadow-[var(--shadow-2)]"
        >
          {/* Subtle Veil sheets drifting in the background with scroll parallax */}
          <motion.div
            aria-hidden="true"
            style={reducedMotion ? undefined : { y: leftSheetY }}
            className="pointer-events-none absolute -left-16 top-10 hidden h-56 w-72 -rotate-6 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--paper-2)] p-4 md:block"
          >
            <div className="h-2.5 w-24 rounded-full bg-[var(--line-strong)]" />
            <div className="mt-4 space-y-2.5">
              <div className="h-3 w-full rounded bg-[var(--cat-match-bg)]/80" />
              <div className="h-3 w-5/6 rounded bg-[var(--line)]/60" />
              <div className="h-3 w-4/5 rounded bg-[var(--cat-differs-bg)]/80" />
            </div>
          </motion.div>

          <motion.div
            aria-hidden="true"
            style={reducedMotion ? undefined : { y: rightSheetY }}
            className="pointer-events-none absolute -right-12 bottom-8 hidden h-56 w-72 rotate-6 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--paper-2)] p-4 md:block"
          >
            <div className="h-2.5 w-28 rounded-full bg-[var(--lime-soft)] border border-[var(--lime-deep)]/20" />
            <div className="mt-4 space-y-2.5">
              <div className="h-3 w-full rounded bg-[var(--white)]" />
              <div className="h-3 w-3/4 rounded bg-[var(--cat-match-bg)]/80" />
              <div className="h-3 w-4/5 rounded bg-[var(--white)]" />
            </div>
          </motion.div>

          <div className="relative z-10 mx-auto max-w-[720px] text-center">
            <Reveal>
              <p className="text-label-subtle">Get started</p>
              <h2 className="mt-3 text-display-l text-[var(--ink)]">
                Bring your messiest export.
              </h2>
              <p className="mx-auto mt-4 max-w-[46ch] text-[16px] leading-relaxed text-[var(--text-2)]">
                Open the browser workbench signed-out, or join the Pro waitlist
                as new local cleaning and comparison releases ship.
              </p>
              <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
                <Magnetic>
                  <Link to="/app">
                    <Button
                      variant="primary"
                      size="lg"
                      shape="pill"
                      trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    >
                      Open the workbench
                    </Button>
                  </Link>
                </Magnetic>
                <Button
                  variant="secondary"
                  size="lg"
                  shape="pill"
                  onClick={() => onOpenWaitlist('final-cta')}
                >
                  Join the Pro waitlist
                </Button>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
