import { useNavigate } from 'react-router-dom';
import { motion, type MotionValue } from 'motion/react';
import { ArrowRight, Play } from 'lucide-react';
import { Button } from '../ui/Button';
import { Magnetic } from '../motion/Magnetic';
import { HeroProductWindow } from './HeroProductWindow';
import {
  DURATION,
  EASE_OUT,
  usePrefersReducedMotion,
} from '../../design/motion';

export interface HeroSectionProps {
  parallaxY?: MotionValue<string>;
  parallaxOpacity?: MotionValue<number>;
}

const LINE_ONE_WORDS = ['Compare', 'two', 'spreadsheets.'];
const LINE_TWO_WORDS = ['See', 'every', 'difference.'];

export function HeroSection({
  parallaxY,
  parallaxOpacity,
}: HeroSectionProps) {
  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();

  const totalLineOne = LINE_ONE_WORDS.length;
  const wordDelay = (index: number) => (reducedMotion ? 0 : index * 0.06);
  const highlightDelay = reducedMotion
    ? 0
    : (LINE_ONE_WORDS.length + LINE_TWO_WORDS.length) * 0.06 + 0.12;

  const scrollToDemo = () => {
    const el = document.getElementById('try-it');
    if (el) {
      el.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  return (
    <section
      id="top"
      data-theme="light"
      className="relative bg-[var(--paper)] px-4 pb-24 pt-28 sm:px-6 sm:pb-28 sm:pt-36"
    >
      <motion.div
        style={
          reducedMotion
            ? undefined
            : {
                y: parallaxY,
                opacity: parallaxOpacity,
              }
        }
        className="mx-auto flex w-full max-w-[1240px] flex-col items-center text-center"
      >
        <h1 className="text-display-xl max-w-[16ch] text-[var(--ink)]">
          <span className="block">
            {LINE_ONE_WORDS.map((word, idx) => (
              <span
                key={word}
                className="mr-[0.22em] inline-block overflow-hidden align-bottom last:mr-0"
              >
                <motion.span
                  className="inline-block"
                  initial={reducedMotion ? { y: '0%' } : { y: '110%' }}
                  animate={{ y: '0%' }}
                  transition={{
                    duration: reducedMotion ? 0 : DURATION.base,
                    delay: wordDelay(idx),
                    ease: EASE_OUT,
                  }}
                >
                  {word}
                </motion.span>
              </span>
            ))}
          </span>

          <span className="mt-1 block text-[var(--slate)]">
            {LINE_TWO_WORDS.map((word, idx) => {
              const globalIdx = totalLineOne + idx;
              const isHighlighted = idx >= 1; // "every difference."
              return (
                <span
                  key={word}
                  className="relative mr-[0.22em] inline-block overflow-hidden align-bottom last:mr-0"
                >
                  {isHighlighted && (
                    <motion.span
                      aria-hidden="true"
                      initial={reducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: reducedMotion ? 0 : DURATION.slow,
                        delay: highlightDelay,
                        ease: EASE_OUT,
                      }}
                      className="absolute inset-x-0 bottom-[0.08em] top-[0.16em] origin-left rounded-[12px] bg-[var(--lime)]"
                    />
                  )}
                  <motion.span
                    className={[
                      'relative z-10 inline-block px-1',
                      isHighlighted ? 'text-[var(--text-2)]' : '',
                    ].join(' ')}
                    initial={reducedMotion ? { y: '0%' } : { y: '110%' }}
                    animate={{ y: '0%' }}
                    transition={{
                      duration: reducedMotion ? 0 : DURATION.base,
                      delay: wordDelay(globalIdx),
                      ease: EASE_OUT,
                    }}
                  >
                    {word}
                  </motion.span>
                </span>
              );
            })}
          </span>
        </h1>

        <motion.p
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: reducedMotion ? 0 : DURATION.base,
            delay: reducedMotion ? 0 : 0.36,
            ease: EASE_OUT,
          }}
          className="mt-7 max-w-[52ch] text-[17px] leading-[1.6] text-[var(--text-2)] sm:text-[18px]"
        >
          Drop in two Excel or CSV files. Alveil shows what matches, what
          doesn&apos;t, and what&apos;s missing. It all runs in your browser, so
          your data never leaves your device.
        </motion.p>

        <motion.div
          initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: reducedMotion ? 0 : DURATION.base,
            delay: reducedMotion ? 0 : 0.44,
            ease: EASE_OUT,
          }}
          className="mt-8 flex flex-wrap items-center justify-center gap-3"
        >
          <Magnetic maxOffset={8}>
            <Button
              variant="primary"
              size="lg"
              shape="pill"
              surface="light"
              trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() => navigate('/app')}
            >
              Start free
            </Button>
          </Magnetic>

          <Button
            variant="secondary"
            size="lg"
            shape="pill"
            surface="light"
            leadingIcon={<Play className="h-4 w-4" aria-hidden="true" />}
            onClick={scrollToDemo}
          >
            See how it works
          </Button>
        </motion.div>

        <p className="mt-4 text-[13px] text-[var(--text-3)]">
          No sign-up needed. Works with Excel and CSV. Files are never
          uploaded.
        </p>

        <div className="mt-12 w-full sm:mt-16">
          <HeroProductWindow />
        </div>
      </motion.div>
    </section>
  );
}
