import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface MarqueeProps {
  children: ReactNode;
  durationSec?: number;
  reverse?: boolean;
  edgeFade?: boolean;
  pauseWhenOffscreen?: boolean;
  className?: string;
  gapClassName?: string;
}

export function Marquee({
  children,
  durationSec = 32,
  reverse = false,
  edgeFade = false,
  pauseWhenOffscreen = true,
  className = '',
  gapClassName = 'gap-6 pr-6',
}: MarqueeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    if (!pauseWhenOffscreen || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInView(entry.isIntersecting);
        }
      },
      { rootMargin: '80px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pauseWhenOffscreen]);

  return (
    <div
      ref={containerRef}
      data-reverse={reverse ? 'true' : undefined}
      data-paused={!inView ? 'true' : undefined}
      className={`alveil-marquee overflow-hidden select-none ${
        edgeFade ? 'alveil-marquee--fade' : ''
      } ${className}`}
      style={{ '--marquee-duration': `${durationSec}s` } as CSSProperties}
    >
      <div className="alveil-marquee-track">
        <div className={`flex shrink-0 items-center ${gapClassName}`}>
          {children}
        </div>
        <div
          aria-hidden="true"
          className={`flex shrink-0 items-center ${gapClassName}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
