import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

export interface TextLinesProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span' | 'div';
  className?: string;
  staggerMs?: number;
  delayMs?: number;
  immediate?: boolean;
}

export function TextLines({
  text,
  as: Tag = 'h1',
  className,
  staggerMs = 70,
  delayMs = 0,
  immediate = true,
}: TextLinesProps) {
  const reducedMotion = usePrefersReducedMotion();
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [lines, setLines] = useState<string[]>([text]);

  const computeLines = () => {
    const container = measureRef.current;
    if (!container) {
      return;
    }
    const wordSpans = Array.from(
      container.querySelectorAll<HTMLSpanElement>('[data-word-index]'),
    );
    if (wordSpans.length === 0) {
      setLines([text]);
      return;
    }

    const grouped: string[] = [];
    let currentTop: number | null = null;
    let currentWords: string[] = [];

    for (const span of wordSpans) {
      const top = Math.round(span.offsetTop);
      const word = span.textContent ?? '';
      if (currentTop === null || Math.abs(top - currentTop) <= 4) {
        currentTop = top;
        currentWords.push(word);
      } else {
        grouped.push(currentWords.join(' '));
        currentTop = top;
        currentWords = [word];
      }
    }
    if (currentWords.length > 0) {
      grouped.push(currentWords.join(' '));
    }

    setLines(grouped.length > 0 ? grouped : [text]);
  };

  useLayoutEffect(() => {
    computeLines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  useEffect(() => {
    const container = measureRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }
    const ro = new ResizeObserver(() => {
      computeLines();
    });
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const words = text.split(/\s+/).filter(Boolean);

  if (reducedMotion) {
    return (
      <Tag className={className}>
        <motion.span
          className="inline-block"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DURATION.fast, delay: delayMs / 1000 }}
        >
          {text}
        </motion.span>
      </Tag>
    );
  }

  return (
    <Tag className={`relative ${className ?? ''}`}>
      <span className="sr-only">{text}</span>

      {/* Hidden measurement layer matching exact typography and width */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-x-0 top-0 block select-none"
      >
        {words.map((word, index) => (
          <span key={`${word}-${index}`}>
            <span data-word-index={index} className="inline-block">
              {word}
            </span>
            {index < words.length - 1 ? ' ' : ''}
          </span>
        ))}
      </span>

      {/* Masked animated lines */}
      <span aria-hidden="true" className="block">
        {lines.map((line, index) => {
          const lineDelay = (delayMs + index * staggerMs) / 1000;
          if (immediate) {
            return (
              <span key={`${index}-${line}`} className="block overflow-hidden">
                <motion.span
                  className="block"
                  initial={{ y: '105%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 1 }}
                  transition={{
                    duration: DURATION.slow,
                    delay: lineDelay,
                    ease: EASE_OUT,
                  }}
                >
                  {line}
                </motion.span>
              </span>
            );
          }

          return (
            <span key={`${index}-${line}`} className="block overflow-hidden">
              <motion.span
                className="block"
                initial={{ y: '105%', opacity: 0 }}
                whileInView={{ y: '0%', opacity: 1 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{
                  duration: DURATION.slow,
                  delay: lineDelay,
                  ease: EASE_OUT,
                }}
              >
                {line}
              </motion.span>
            </span>
          );
        })}
      </span>
    </Tag>
  );
}
