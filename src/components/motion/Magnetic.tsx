import { useRef, type PointerEvent, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import {
  SPRING_SNAPPY,
  useIsFinePointer,
  usePrefersReducedMotion,
} from '../../design/motion';

export interface MagneticProps {
  children: ReactNode;
  maxOffset?: number;
  className?: string;
  disabled?: boolean;
}

export function Magnetic({
  children,
  maxOffset = 8,
  className,
  disabled = false,
}: MagneticProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const finePointer = useIsFinePointer();
  const reducedMotion = usePrefersReducedMotion();

  const xRaw = useMotionValue(0);
  const yRaw = useMotionValue(0);
  const x = useSpring(xRaw, SPRING_SNAPPY);
  const y = useSpring(yRaw, SPRING_SNAPPY);

  const active = !disabled && finePointer && !reducedMotion;

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!active || !ref.current) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    xRaw.set(Math.max(-1, Math.min(1, relX)) * maxOffset);
    yRaw.set(Math.max(-1, Math.min(1, relY)) * maxOffset);
  };

  const handlePointerLeave = () => {
    xRaw.set(0);
    yRaw.set(0);
  };

  if (!active) {
    return <div className={`inline-block ${className ?? ''}`}>{children}</div>;
  }

  return (
    <motion.div
      ref={ref}
      style={{ x, y }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`inline-block ${className ?? ''}`}
    >
      {children}
    </motion.div>
  );
}
