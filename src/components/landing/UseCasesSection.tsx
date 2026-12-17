import { useRef, useState, type KeyboardEvent } from 'react';
import { motion, useInView } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  EASE_IN_OUT,
  SPRING_SNAPPY,
  usePrefersReducedMotion,
} from '../../design/motion';
import { Marquee } from '../motion/Marquee';
import { Reveal } from '../motion/Reveal';
import { IconButton } from '../ui/IconButton';

interface UseCaseItem {
  id: string;
  title: string;
  description: string;
  accentVar: string;
}

const USE_CASES: UseCaseItem[] = [
  {
    id: 'invoices',
    title: 'Invoices vs payments',
    description:
      'Match issued invoices against bank or payment exports. Surface short-pays, duplicates, and missing settlements without manual lookups.',
    accentVar: 'var(--cat-match-ink)',
  },
  {
    id: 'crm',
    title: 'CRM export clean-up',
    description:
      'Standardise company names, trim erratic spacing, and isolate duplicate accounts before importing back into your CRM.',
    accentVar: 'var(--cat-only-b-ink)',
  },
  {
    id: 'price-lists',
    title: 'Supplier price list changes',
    description:
      'Compare last quarter’s SKU catalog against a vendor’s new sheet. Spot price increases, discontinued items, and unit shifts immediately.',
    accentVar: 'var(--cat-differs-ink)',
  },
  {
    id: 'inventory',
    title: 'Inventory count vs system',
    description:
      'Compare physical warehouse cycle counts against stock balances while preserving leading-zero SKUs and bin codes.',
    accentVar: 'var(--ink)',
  },
  {
    id: 'payroll',
    title: 'HR roster vs payroll',
    description:
      'Verify employee IDs, active statuses, and pay columns across HR exports and payroll runs before disbursement.',
    accentVar: 'var(--cat-duplicate-ink)',
  },
  {
    id: 'procurement',
    title: 'Procurement vs purchase orders',
    description:
      'Compare approved purchase orders with received vendor bills so quantity mismatches and unapproved lines are caught early.',
    accentVar: 'var(--cat-only-a-ink)',
  },
];

const OUTCOME_PHRASES = [
  'Find what is missing',
  'Spot what changed',
  'Remove duplicates safely',
  'Standardise dates',
  'Combine reports',
  'Export with audit trail',
];

function UseCaseScene({
  index,
  animateLoop,
  accentVar,
}: {
  index: number;
  animateLoop: boolean;
  accentVar: string;
}) {
  return (
    <div className="flex min-h-[80px] items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-4">
      <svg
        viewBox="0 0 220 56"
        className="h-12 w-full max-w-[220px]"
        aria-hidden="true"
      >
        <rect
          x="12"
          y="12"
          width="74"
          height="32"
          rx="8"
          fill="var(--white)"
          stroke="var(--line-strong)"
        />
        <rect
          x="134"
          y="12"
          width="74"
          height="32"
          rx="8"
          fill="var(--white)"
          stroke={accentVar}
          strokeOpacity="0.5"
        />
        <motion.line
          x1="92"
          y1="28"
          x2="128"
          y2="28"
          stroke={accentVar}
          strokeWidth="2"
          strokeDasharray="4 4"
          animate={animateLoop ? { opacity: [0.35, 1, 0.35] } : { opacity: 0.85 }}
          transition={{
            duration: 2.6 + index * 0.15,
            repeat: animateLoop ? Infinity : 0,
            ease: EASE_IN_OUT,
          }}
        />
        <circle cx="49" cy="28" r="5" fill="var(--slate)" />
        <circle cx="171" cy="28" r="5" fill={accentVar} />
      </svg>
    </div>
  );
}

export function UseCasesSection() {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(trackRef, { amount: 0.2 });
  const reducedMotion = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);

  const scrollToCard = (index: number) => {
    const clamped = Math.max(0, Math.min(USE_CASES.length - 1, index));
    setActiveIndex(clamped);
    const track = trackRef.current;
    if (!track) {
      return;
    }
    const card = track.children[clamped] as HTMLElement | undefined;
    if (card) {
      card.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        inline: 'start',
        block: 'nearest',
      });
    }
  };

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track) {
      return;
    }
    const children = Array.from(track.children) as HTMLElement[];
    const trackLeft = track.getBoundingClientRect().left;
    let closestIdx = 0;
    let bestDist = Infinity;
    children.forEach((child, idx) => {
      const dist = Math.abs(child.getBoundingClientRect().left - trackLeft);
      if (dist < bestDist) {
        bestDist = dist;
        closestIdx = idx;
      }
    });
    setActiveIndex(closestIdx);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      scrollToCard(activeIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      scrollToCard(activeIndex - 1);
    }
  };

  return (
    <section
      id="use-cases"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24 overflow-hidden"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="text-label-subtle">Use cases</p>
              <h2 className="mt-3 max-w-[20ch] text-h2 text-[var(--ink)]">
                Built for every recurring export pair.
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <IconButton
                aria-label="Previous use case"
                variant="secondary"
                shape="pill"
                size="md"
                disabled={activeIndex === 0}
                onClick={() => scrollToCard(activeIndex - 1)}
                icon={<ChevronLeft className="h-4 w-4" />}
              />
              <IconButton
                aria-label="Next use case"
                variant="secondary"
                shape="pill"
                size="md"
                disabled={activeIndex === USE_CASES.length - 1}
                onClick={() => scrollToCard(activeIndex + 1)}
                icon={<ChevronRight className="h-4 w-4" />}
              />
            </div>
          </div>
        </Reveal>

        {/* Carousel with responsive cards & right edge fade */}
        <div
          className="relative mt-10"
          onKeyDown={handleKeyDown}
          tabIndex={0}
          aria-label="Use cases carousel"
          role="region"
        >
          <div
            ref={trackRef}
            onScroll={handleScroll}
            className="flex snap-x snap-mandatory gap-5 overflow-x-auto pb-4 pr-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {USE_CASES.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <article
                  key={item.id}
                  onClick={() => scrollToCard(idx)}
                  className={[
                    'min-w-0 w-[86%] sm:w-[calc(50%-10px)] lg:w-[calc(33.333%-14px)] shrink-0 snap-start rounded-[var(--radius-card-lg)] border bg-[var(--white)] p-6 shadow-[var(--shadow-1)] cursor-pointer transition-colors',
                    isActive
                      ? 'border-[var(--ink)]'
                      : 'border-[var(--line)] hover:border-[var(--line-strong)]',
                  ].join(' ')}
                >
                  <UseCaseScene
                    index={idx}
                    animateLoop={inView && !reducedMotion}
                    accentVar={item.accentVar}
                  />
                  <h3 className="mt-5 text-h3 text-[var(--ink)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-2)]">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-[var(--paper)] to-transparent"
          />

          {/* Sliding progress dash indicator */}
          <div className="mt-4 flex items-center gap-1">
            {USE_CASES.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Show ${item.title}`}
                  onClick={() => scrollToCard(idx)}
                  className="relative flex min-h-[44px] min-w-[28px] items-center px-1 cursor-pointer"
                >
                  <span className="relative block h-1.5 w-6 overflow-hidden rounded-full bg-[var(--line-strong)]">
                    {active && (
                      <motion.span
                        layoutId="usecase-progress-dash"
                        transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-[var(--ink)]"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Opposite-direction outcome phrases marquee */}
      <div className="mt-14 border-y border-[var(--line)] bg-[var(--paper-2)] py-4 [&_.alveil-marquee-track]:[animation-direction:reverse]">
        <Marquee durationSec={48} gapClassName="gap-5 pr-5">
          {OUTCOME_PHRASES.map((phrase) => (
            <span
              key={phrase}
              className="inline-flex items-center gap-3 text-[15px] font-medium text-[var(--text-2)] whitespace-nowrap"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[var(--lime)] ring-1 ring-[var(--ink)]/30"
              />
              <span>{phrase}</span>
            </span>
          ))}
        </Marquee>
      </div>
    </section>
  );
}
