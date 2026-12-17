import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, useInView } from 'motion/react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

export interface CountUpProps {
  value: number;
  from?: number;
  durationSec?: number;
  locale?: string;
  formatOptions?: Intl.NumberFormatOptions;
  prefix?: string;
  suffix?: string;
  className?: string;
}

export function CountUp({
  value,
  from = 0,
  durationSec = DURATION.slow,
  locale = 'en-US',
  formatOptions,
  prefix = '',
  suffix = '',
  className,
}: CountUpProps) {
  const reducedMotion = usePrefersReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.15 });
  const [displayValue, setDisplayValue] = useState<number>(
    reducedMotion ? value : from,
  );

  const formatter = useMemo(
    () => new Intl.NumberFormat(locale, formatOptions),
    [locale, formatOptions],
  );

  useEffect(() => {
    if (reducedMotion) {
      setDisplayValue(value);
      return;
    }
    if (!inView) {
      return;
    }

    const controls = animate(from, value, {
      duration: durationSec,
      ease: EASE_OUT,
      onUpdate: (latest) => {
        setDisplayValue(latest);
      },
    });

    return () => controls.stop();
  }, [from, value, durationSec, inView, reducedMotion]);

  const decimals = formatOptions?.maximumFractionDigits ?? 0;
  const rounded =
    decimals === 0 ? Math.round(displayValue) : Number(displayValue.toFixed(decimals));

  return (
    <span ref={ref} className={`tabular-nums ${className ?? ''}`}>
      {prefix}
      {formatter.format(rounded)}
      {suffix}
    </span>
  );
}
