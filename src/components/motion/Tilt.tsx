import { useRef, type PointerEvent, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import {
  SPRING_SOFT,
  useIsDesktopViewport,
  useIsFinePointer,
  usePrefersReducedMotion,
} from '../../design/motion';

export interface TiltProps {
  children: ReactNode;
  maxDeg?: number;
  className?: string;
}

export function Tilt({ children, maxDeg = 4, className = '' }: TiltProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const finePointer = useIsFinePointer();
  const isDesktop = useIsDesktopViewport();
  const reducedMotion = usePrefersReducedMotion();

  const rotateXRaw = useMotionValue(0);
  const rotateYRaw = useMotionValue(0);
  const rotateX = useSpring(rotateXRaw, SPRING_SOFT);
  const rotateY = useSpring(rotateYRaw, SPRING_SOFT);

  const active = finePointer && isDesktop && !reducedMotion;

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!active || !ref.current) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rotateYRaw.set((px - 0.5) * 2 * maxDeg);
    rotateXRaw.set((0.5 - py) * 2 * maxDeg);
  };

  const handlePointerLeave = () => {
    rotateXRaw.set(0);
    rotateYRaw.set(0);
  };

  if (!active) {
    return <div className={`min-w-0 ${className}`}>{children}</div>;
  }

  return (
    <div style={{ perspective: '1000px' }} className={`min-w-0 ${className}`}>
      <motion.div
        ref={ref}
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="min-w-0 h-full"
      >
        {children}
      </motion.div>
    </div>
  );
}
