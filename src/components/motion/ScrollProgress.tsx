import { motion, useScroll, useSpring } from 'motion/react';
import { usePrefersReducedMotion } from '../../design/motion';

export interface ScrollProgressProps {
  className?: string;
}

export function ScrollProgress({ className = '' }: ScrollProgressProps) {
  const reducedMotion = usePrefersReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 280,
    damping: 32,
    restDelta: 0.001,
  });

  if (reducedMotion) {
    return null;
  }

  return (
    <motion.div
      aria-hidden="true"
      className={`pointer-events-none h-[2px] w-full origin-left bg-[var(--ink)] ${className}`}
      style={{ scaleX }}
    />
  );
}
