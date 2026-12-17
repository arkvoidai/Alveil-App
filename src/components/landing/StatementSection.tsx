import { useRef } from 'react';
import {
  motion,
  useScroll,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { usePrefersReducedMotion } from '../../design/motion';

const STATEMENT_WORDS = [
  { text: 'Files', highlight: false },
  { text: 'from', highlight: false },
  { text: 'different', highlight: false },
  { text: 'systems', highlight: false },
  { text: 'never', highlight: false },
  { text: 'line', highlight: false },
  { text: 'up.', highlight: false },
  { text: 'Alveil', highlight: false },
  { text: 'lines', highlight: false },
  { text: 'them', highlight: false },
  { text: 'up,', highlight: false },
  { text: 'and', highlight: false },
  { text: 'shows', highlight: false },
  { text: 'you', highlight: false },
  { text: 'everything', highlight: true },
  { text: 'that', highlight: true },
  { text: "doesn't.", highlight: true },
] as const;

function ScrollWord({
  text,
  index,
  total,
  progress,
  reducedMotion,
}: {
  text: string;
  index: number;
  total: number;
  progress: MotionValue<number>;
  reducedMotion: boolean;
}) {
  const start = (index / total) * 0.65;
  const end = Math.min(1, start + 0.14);
  const opacity = useTransform(progress, [start, end], [0.26, 1]);

  if (reducedMotion) {
    return (
      <span className="mr-[0.24em] inline-block text-[var(--text-on-dark)] last:mr-0">
        {text}
      </span>
    );
  }

  return (
    <motion.span
      style={{ opacity }}
      className="mr-[0.24em] inline-block text-[var(--text-on-dark)] last:mr-0"
    >
      {text}
    </motion.span>
  );
}

export function StatementSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start 85%', 'center 42%'],
  });

  const underlineScale = useTransform(scrollYProgress, [0.68, 0.96], [0, 1]);

  const prefixWords = STATEMENT_WORDS.slice(0, 14);
  const highlightWords = STATEMENT_WORDS.slice(14);
  const total = STATEMENT_WORDS.length;

  return (
    <section
      ref={sectionRef}
      data-theme="dark"
      aria-label="Core value statement"
      className="px-4 pb-20 pt-24 sm:px-6 sm:pb-28 sm:pt-36"
    >
      <div className="mx-auto max-w-[1240px]">
        <p className="text-display-l max-w-[20ch] text-[var(--text-on-dark)]">
          {prefixWords.map((word, idx) => (
            <ScrollWord
              key={`${word.text}-${idx}`}
              text={word.text}
              index={idx}
              total={total}
              progress={scrollYProgress}
              reducedMotion={reducedMotion}
            />
          ))}
          <span className="relative inline-block">
            {highlightWords.map((word, idx) => (
              <ScrollWord
                key={`${word.text}-${14 + idx}`}
                text={word.text}
                index={14 + idx}
                total={total}
                progress={scrollYProgress}
                reducedMotion={reducedMotion}
              />
            ))}
            <motion.span
              aria-hidden="true"
              style={
                reducedMotion
                  ? { scaleX: 1 }
                  : { scaleX: underlineScale }
              }
              className="absolute -bottom-1 left-0 right-0 h-[3px] origin-left rounded-full bg-[var(--lime)]"
            />
          </span>
        </p>
      </div>
    </section>
  );
}
