import { useRef } from 'react';
import {
  motion,
  useInView,
  useScroll,
  useTransform,
  type MotionValue,
} from 'motion/react';
import {
  DURATION,
  EASE_IN_OUT,
  usePrefersReducedMotion,
} from '../../design/motion';
import { Reveal } from '../motion/Reveal';
import { Card } from '../ui/Card';

const STATEMENT =
  'Your numbers live in five exports that were never meant to meet. Different names, different formats, silent duplicates, and hours of eyeballing.';

function ScrollWord({
  word,
  index,
  total,
  progress,
}: {
  word: string;
  index: number;
  total: number;
  progress: MotionValue<number>;
}) {
  const start = (index / total) * 0.82;
  const end = Math.min(1, start + 0.18);
  const opacity = useTransform(progress, [start, end], [0.24, 1]);

  return (
    <motion.span style={{ opacity }} className="inline-block mr-[0.26em]">
      {word}
    </motion.span>
  );
}

export function ProblemSection() {
  const statementRef = useRef<HTMLDivElement | null>(null);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const cardsInView = useInView(cardsRef, { amount: 0.2 });
  const reducedMotion = usePrefersReducedMotion();

  const { scrollYProgress } = useScroll({
    target: statementRef,
    offset: ['start 0.82', 'end 0.42'],
  });

  const words = STATEMENT.split(' ');
  const loopActive = cardsInView && !reducedMotion;

  return (
    <section
      id="problem"
      className="py-[clamp(80px,12vw,180px)]"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <p className="text-label-subtle">The problem</p>
        </Reveal>

        <div ref={statementRef} className="mt-5 max-w-[26ch]">
          <h2 className="text-display-l text-[var(--ink)]">
            <span className="sr-only">{STATEMENT}</span>
            <span aria-hidden="true" className="block">
              {reducedMotion
                ? STATEMENT
                : words.map((word, idx) => (
                    <ScrollWord
                      key={`${word}-${idx}`}
                      word={word}
                      index={idx}
                      total={words.length}
                      progress={scrollYProgress}
                    />
                  ))}
            </span>
          </h2>
        </div>

        <div
          ref={cardsRef}
          className="mt-14 grid gap-5 md:grid-cols-3"
        >
          {/* Card 1: Mismatched identifiers */}
          <Reveal delayMs={0} className="min-w-0">
            <Card radius="lg" elevation={1} padding="lg" className="h-full">
              <div className="flex min-h-[96px] items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-4">
                <svg
                  viewBox="0 0 220 64"
                  className="h-14 w-full max-w-[220px]"
                  aria-hidden="true"
                >
                  <motion.g
                    animate={loopActive ? { x: [0, 8, 0] } : { x: 0 }}
                    transition={{
                      duration: 3.2,
                      repeat: loopActive ? Infinity : 0,
                      ease: EASE_IN_OUT,
                    }}
                  >
                    <rect
                      x="8"
                      y="14"
                      width="84"
                      height="36"
                      rx="9"
                      fill="var(--white)"
                      stroke="var(--line-strong)"
                    />
                    <text
                      x="50"
                      y="36"
                      textAnchor="middle"
                      fill="var(--ink)"
                      fontSize="12"
                      fontFamily="var(--font-mono)"
                    >
                      00417
                    </text>
                  </motion.g>
                  <motion.g
                    animate={loopActive ? { x: [0, -8, 0] } : { x: 0 }}
                    transition={{
                      duration: 3.2,
                      repeat: loopActive ? Infinity : 0,
                      ease: EASE_IN_OUT,
                    }}
                  >
                    <rect
                      x="128"
                      y="14"
                      width="84"
                      height="36"
                      rx="9"
                      fill="var(--cat-differs-bg)"
                      stroke="var(--cat-differs-ink)"
                      strokeOpacity="0.35"
                    />
                    <text
                      x="170"
                      y="36"
                      textAnchor="middle"
                      fill="var(--cat-differs-ink)"
                      fontSize="12"
                      fontFamily="var(--font-mono)"
                    >
                      417
                    </text>
                  </motion.g>
                </svg>
              </div>
              <h3 className="mt-5 text-h3 text-[var(--ink)]">
                Mismatched identifiers
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)]">
                Spreadsheets drop leading zeros, append whitespace, or shift
                between vendor codes and customer names.
              </p>
            </Card>
          </Reveal>

          {/* Card 2: Duplicates nobody noticed */}
          <Reveal delayMs={80} className="min-w-0">
            <Card radius="lg" elevation={1} padding="lg" className="h-full">
              <div className="flex min-h-[96px] items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-4">
                <svg
                  viewBox="0 0 220 64"
                  className="h-14 w-full max-w-[220px]"
                  aria-hidden="true"
                >
                  <rect
                    x="32"
                    y="10"
                    width="156"
                    height="18"
                    rx="6"
                    fill="var(--white)"
                    stroke="var(--line-strong)"
                  />
                  <motion.rect
                    x="32"
                    y="22"
                    width="156"
                    height="18"
                    rx="6"
                    fill="var(--cat-duplicate-bg)"
                    stroke="var(--cat-duplicate-ink)"
                    strokeOpacity="0.45"
                    animate={
                      loopActive
                        ? { y: [0, 12, 0], opacity: [0.65, 1, 0.65] }
                        : { y: 10, opacity: 1 }
                    }
                    transition={{
                      duration: 3.4,
                      repeat: loopActive ? Infinity : 0,
                      ease: EASE_IN_OUT,
                    }}
                  />
                  <text
                    x="110"
                    y="22"
                    textAnchor="middle"
                    fill="var(--text-2)"
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                  >
                    INV-0419
                  </text>
                </svg>
              </div>
              <h3 className="mt-5 text-h3 text-[var(--ink)]">
                Duplicates nobody noticed
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)]">
                A silent lookup formula picks the first match and hides the
                second invoice sitting three hundred rows down.
              </p>
            </Card>
          </Reveal>

          {/* Card 3: Reports no one can audit */}
          <Reveal delayMs={160} className="min-w-0">
            <Card radius="lg" elevation={1} padding="lg" className="h-full">
              <div className="flex min-h-[96px] items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-4">
                <svg
                  viewBox="0 0 220 64"
                  className="h-14 w-full max-w-[220px]"
                  aria-hidden="true"
                >
                  <line
                    x1="28"
                    y1="32"
                    x2="192"
                    y2="32"
                    stroke="var(--line-strong)"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                  <circle cx="38" cy="32" r="6" fill="var(--ink)" />
                  <circle cx="110" cy="32" r="6" fill="var(--lime)" stroke="var(--ink)" strokeWidth="2" />
                  <motion.circle
                    cx="182"
                    cy="32"
                    r="6"
                    fill="var(--cat-only-a-bg)"
                    stroke="var(--cat-only-a-ink)"
                    strokeWidth="2"
                    animate={
                      loopActive
                        ? { scale: [1, 1.25, 1], opacity: [0.7, 1, 0.7] }
                        : { scale: 1, opacity: 1 }
                    }
                    transition={{
                      duration: DURATION.dramatic * 2.4,
                      repeat: loopActive ? Infinity : 0,
                      ease: EASE_IN_OUT,
                    }}
                  />
                </svg>
              </div>
              <h3 className="mt-5 text-h3 text-[var(--ink)]">
                Reports no one can audit
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)]">
                Manual edits destroy source context. Six weeks later, nobody can
                trace why two totals stopped matching.
              </p>
            </Card>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
