import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { useIsFinePointer, usePrefersReducedMotion } from '../../design/motion';

export interface SpotlightProps {
  children: ReactNode;
  className?: string;
  radiusPx?: number;
  variant?: 'neutral' | 'lime-border';
  hoverLift?: boolean;
}

export function Spotlight({
  children,
  className = '',
  radiusPx = 280,
  variant = 'neutral',
  hoverLift = false,
}: SpotlightProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const coordsRef = useRef<{ x: number; y: number }>({ x: -999, y: -999 });
  const finePointer = useIsFinePointer();
  const reducedMotion = usePrefersReducedMotion();

  const active = finePointer && !reducedMotion;

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const commitCoords = () => {
    rafRef.current = null;
    const el = containerRef.current;
    if (!el) {
      return;
    }
    el.style.setProperty('--mx', `${coordsRef.current.x}px`);
    el.style.setProperty('--my', `${coordsRef.current.y}px`);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!active || !containerRef.current) {
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    coordsRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(commitCoords);
    }
  };

  const handlePointerLeave = () => {
    if (!active || !containerRef.current) {
      return;
    }
    coordsRef.current = { x: -999, y: -999 };
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(commitCoords);
    }
  };

  const borderToken =
    variant === 'lime-border'
      ? 'var(--spotlight-lime-border)'
      : 'var(--spotlight-border)';

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`group relative ${hoverLift ? 'hover-lift-2' : ''} ${className}`}
      style={
        active
          ? ({
              '--mx': '-999px',
              '--my': '-999px',
              '--spotlight-r': `${radiusPx}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      {active && (
        <>
          {variant === 'neutral' && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-200 group-hover:opacity-100"
              style={{
                background:
                  'radial-gradient(var(--spotlight-r) circle at var(--mx) var(--my), var(--spotlight-surface), transparent 72%)',
              }}
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] opacity-0 transition-opacity duration-200 group-hover:opacity-100"
            style={{
              padding: '1px',
              background: `radial-gradient(calc(var(--spotlight-r) * 0.85) circle at var(--mx) var(--my), ${borderToken}, transparent 70%)`,
              WebkitMask:
                'linear-gradient(var(--surface) 0 0) content-box, linear-gradient(var(--surface) 0 0)',
              WebkitMaskComposite: 'xor',
              maskComposite: 'exclude',
            }}
          />
        </>
      )}
      <div className="relative h-full">{children}</div>
    </div>
  );
}
