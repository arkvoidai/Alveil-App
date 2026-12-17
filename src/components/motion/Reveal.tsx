import {
  createContext,
  useContext,
  useId,
  useRef,
  type ReactNode,
} from 'react';
import { motion } from 'motion/react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

interface RevealContextValue {
  registerIndex: (id: string) => number;
  staggerMs: number;
}

const RevealContext = createContext<RevealContextValue | null>(null);

export interface RevealGroupProps {
  children: ReactNode;
  staggerMs?: number;
  className?: string;
}

export function RevealGroup({
  children,
  staggerMs = 70,
  className,
}: RevealGroupProps) {
  const orderRef = useRef<string[]>([]);

  const registerIndex = (id: string): number => {
    const existing = orderRef.current.indexOf(id);
    if (existing !== -1) {
      return existing;
    }
    orderRef.current.push(id);
    return orderRef.current.length - 1;
  };

  return (
    <RevealContext.Provider value={{ registerIndex, staggerMs }}>
      <div className={className}>{children}</div>
    </RevealContext.Provider>
  );
}

export interface RevealProps {
  children: ReactNode;
  delayMs?: number;
  durationSec?: number;
  yOffset?: number;
  className?: string;
}

export function Reveal({
  children,
  delayMs,
  durationSec = DURATION.base,
  yOffset = 18,
  className,
}: RevealProps) {
  const reducedMotion = usePrefersReducedMotion();
  const group = useContext(RevealContext);
  const id = useId();

  const resolvedDelaySec =
    delayMs !== undefined
      ? delayMs / 1000
      : group
        ? (group.registerIndex(id) * group.staggerMs) / 1000
        : 0;

  if (reducedMotion) {
    return (
      <motion.div
        className={className}
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: DURATION.fast, delay: resolvedDelaySec }}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: yOffset, filter: 'blur(8px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{
        duration: durationSec,
        delay: resolvedDelaySec,
        ease: EASE_OUT,
      }}
    >
      {children}
    </motion.div>
  );
}
