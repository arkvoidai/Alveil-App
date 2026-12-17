import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui/Button';
import { Magnetic } from '../motion/Magnetic';
import { usePrefersReducedMotion } from '../../design/motion';

export interface FinalCtaSectionProps {
  onOpenWaitlist: (source: string) => void;
}

export function FinalCtaSection({ onOpenWaitlist }: FinalCtaSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end start'],
  });
  const gridY = useTransform(scrollYProgress, [0, 1], [-24, 24]);

  return (
    <section
      ref={sectionRef}
      data-theme="dark"
      data-surface="dark"
      className="relative overflow-hidden border-t border-[var(--line-dark)] px-4 py-24 sm:px-6 sm:py-32"
    >
      {/* Faint 1px 6% parallax grid lines */}
      <motion.div
        aria-hidden="true"
        style={{
          y: reducedMotion ? 0 : gridY,
          backgroundImage:
            'linear-gradient(to right, var(--grid-line-dark) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line-dark) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
        className="pointer-events-none absolute -inset-12 opacity-100"
      />

      <div className="relative z-10 mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <h2 className="text-display-l max-w-[16ch] text-[var(--text-on-dark)]">
          Bring your messiest spreadsheet.
        </h2>

        <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
          <Magnetic maxOffset={8}>
            <Button
              variant="primary"
              surface="dark"
              size="lg"
              shape="pill"
              trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() => navigate('/app')}
            >
              Start free
            </Button>
          </Magnetic>

          <Button
            variant="secondary"
            surface="dark"
            size="lg"
            shape="pill"
            onClick={() => onOpenWaitlist('final-cta')}
          >
            Join the Pro waitlist
          </Button>
        </div>
      </div>
    </section>
  );
}
