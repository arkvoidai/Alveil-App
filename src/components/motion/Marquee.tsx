import type { CSSProperties, ReactNode } from 'react';

export interface MarqueeProps {
  children: ReactNode;
  durationSec?: number;
  className?: string;
  gapClassName?: string;
}

export function Marquee({
  children,
  durationSec = 32,
  className = '',
  gapClassName = 'gap-6 pr-6',
}: MarqueeProps) {
  return (
    <div
      className={`alveil-marquee overflow-hidden select-none ${className}`}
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
