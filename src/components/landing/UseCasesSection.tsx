import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Marquee } from '../motion/Marquee';
import { usePrefersReducedMotion } from '../../design/motion';

type CardPalette = 'paper' | 'white' | 'mist' | 'slate' | 'lime';

interface UseCaseCard {
  id: string;
  tag: string;
  title: string;
  description: string;
  palette: CardPalette;
}

const USE_CASES: UseCaseCard[] = [
  {
    id: 'bank-invoice',
    tag: 'Finance',
    title: 'Bank & invoice match',
    description:
      'Match paid invoices against monthly bank exports to isolate partial payments and missing transfers.',
    palette: 'paper',
  },
  {
    id: 'vendor-payout',
    tag: 'Operations',
    title: 'Vendor & payout check',
    description:
      'Check marketplace settlement CSVs against internal order sheets before closing the books.',
    palette: 'white',
  },
  {
    id: 'warehouse-stock',
    tag: 'Inventory',
    title: 'Stock & warehouse count',
    description:
      'Compare cycle count sheets with ERP stock balances while preserving leading-zero SKUs.',
    palette: 'mist',
  },
  {
    id: 'payroll-audit',
    tag: 'People Ops',
    title: 'Payroll & timesheet audit',
    description:
      'Verify approved hours against payroll run exports before salaries go out.',
    palette: 'slate',
  },
  {
    id: 'crm-billing',
    tag: 'Revenue Ops',
    title: 'CRM & billing sync',
    description:
      'Surface active subscriptions in billing that dropped out of your CRM account export.',
    palette: 'lime',
  },
  {
    id: 'price-updates',
    tag: 'Procurement',
    title: 'Price list updates',
    description:
      'Spot every supplier rate increase and discontinued item between quarterly price sheets.',
    palette: 'paper',
  },
];

const PALETTE_CLASSES: Record<
  CardPalette,
  { card: string; tag: string; body: string }
> = {
  paper: {
    card: 'bg-[var(--paper)] text-[var(--ink)]',
    tag: 'bg-[var(--paper-2)] text-[var(--text-2)] border border-[var(--line)]',
    body: 'text-[var(--text-2)]',
  },
  white: {
    card: 'bg-[var(--white)] text-[var(--ink)]',
    tag: 'bg-[var(--paper-2)] text-[var(--text-2)] border border-[var(--line)]',
    body: 'text-[var(--text-2)]',
  },
  mist: {
    card: 'bg-[var(--mist)] text-[var(--ink)]',
    tag: 'bg-[var(--white)]/70 text-[var(--ink)]',
    body: 'text-[var(--ink)]',
  },
  slate: {
    card: 'bg-[var(--slate)] text-[var(--white)]',
    tag: 'bg-[var(--ink)]/25 text-[var(--white)]',
    body: 'text-[var(--white)]',
  },
  lime: {
    card: 'bg-[var(--lime)] text-[var(--ink)]',
    tag: 'bg-[var(--ink)] text-[var(--lime)]',
    body: 'text-[var(--ink)]',
  },
};

const REVERSE_CHIPS = [
  "Find what's missing",
  'Spot what changed',
  'Remove duplicates safely',
  'Fix messy dates',
  'Combine reports',
  'Export with proof',
] as const;

export function UseCasesSection() {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ isDown: false, startX: 0, scrollLeft: 0, moved: false });

  const [activeIndex, setActiveIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const updateActiveFromScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) {
      return;
    }
    const cardEls = Array.from(
      el.querySelectorAll<HTMLElement>('[data-usecase-card]'),
    );
    if (cardEls.length === 0) {
      return;
    }
    const containerLeft = el.getBoundingClientRect().left;
    let closestIdx = 0;
    let minDistance = Infinity;
    cardEls.forEach((card, idx) => {
      const dist = Math.abs(card.getBoundingClientRect().left - containerLeft - 16);
      if (dist < minDistance) {
        minDistance = dist;
        closestIdx = idx;
      }
    });
    setActiveIndex(closestIdx);
  }, []);

  const scrollToIndex = (index: number) => {
    const el = scrollerRef.current;
    if (!el) {
      return;
    }
    const clamped = Math.max(0, Math.min(USE_CASES.length - 1, index));
    const cardEls = el.querySelectorAll<HTMLElement>('[data-usecase-card]');
    const target = cardEls[clamped];
    if (target) {
      el.scrollTo({
        left: target.offsetLeft - el.offsetLeft,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
      setActiveIndex(clamped);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !scrollerRef.current) {
      return;
    }
    dragStateRef.current = {
      isDown: true,
      startX: e.clientX,
      scrollLeft: scrollerRef.current.scrollLeft,
      moved: false,
    };
    setDragging(true);
    scrollerRef.current.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown || !scrollerRef.current) {
      return;
    }
    const dx = e.clientX - dragStateRef.current.startX;
    if (Math.abs(dx) > 4) {
      dragStateRef.current.moved = true;
    }
    scrollerRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx;
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown || !scrollerRef.current) {
      return;
    }
    dragStateRef.current.isDown = false;
    setDragging(false);
    if (scrollerRef.current.hasPointerCapture(e.pointerId)) {
      scrollerRef.current.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      scrollToIndex(activeIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      scrollToIndex(activeIndex - 1);
    }
  };

  const progressRatio = (activeIndex + 1) / USE_CASES.length;

  return (
    <section
      data-theme="dark"
      data-surface="dark"
      className="py-20 sm:py-28"
    >
      <div className="mx-auto flex max-w-[1240px] flex-col gap-6 px-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <h2 className="text-h2 max-w-[20ch] text-[var(--text-on-dark)]">
          Made for the exports you wrestle with every month.
        </h2>

        <div className="flex items-center gap-3 self-start sm:self-end">
          <button
            type="button"
            aria-label="Previous use case card"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex === 0}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)] transition-colors hover:border-[var(--line-dark-strong)] hover:bg-[var(--graphite-2)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next use case card"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex === USE_CASES.length - 1}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)] transition-colors hover:border-[var(--line-dark-strong)] hover:bg-[var(--graphite-2)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Horizontal snap slider aligned with container left edge; right side peeks next card */}
      <div
        ref={scrollerRef}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label="Monthly reconciliation use cases"
        onScroll={updateActiveFromScroll}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={[
          'mt-10 flex snap-x snap-mandatory gap-[14px] overflow-x-auto pb-4 outline-none select-none',
          '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          'px-4 sm:px-6 lg:px-[max(24px,calc((100vw-1240px)/2+24px))]',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        ].join(' ')}
      >
        {USE_CASES.map((item, idx) => {
          const isActive = idx === activeIndex;
          const palette = PALETTE_CLASSES[item.palette];
          return (
            <article
              key={item.id}
              data-usecase-card
              onClick={() => {
                if (!dragStateRef.current.moved) {
                  scrollToIndex(idx);
                }
              }}
              className={[
                'flex min-h-[320px] w-[78vw] max-w-[356px] shrink-0 snap-start flex-col justify-between rounded-[var(--radius-hero)] p-7 transition-[transform,opacity] duration-300',
                palette.card,
                isActive
                  ? 'scale-100 opacity-100'
                  : 'scale-[0.95] opacity-70 hover:opacity-90',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={[
                    'inline-flex rounded-[var(--radius-pill)] px-3 py-1 text-[12px] font-medium',
                    palette.tag,
                  ].join(' ')}
                >
                  {item.tag}
                </span>
              </div>

              <div className="mt-10 min-w-0">
                <h3 className="font-display text-[24px] font-semibold leading-[1.15] tracking-tight wrap-anywhere">
                  {item.title}
                </h3>
                <p
                  className={[
                    'mt-3 text-[15px] leading-relaxed wrap-anywhere',
                    palette.body,
                  ].join(' ')}
                >
                  {item.description}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      {/* Sliding progress bar */}
      <div className="mx-auto mt-4 max-w-[1240px] px-4 sm:px-6">
        <div className="h-[2px] w-full overflow-hidden rounded-full bg-[var(--line-dark)]">
          <div
            style={{ transform: `scaleX(${progressRatio})` }}
            className="h-full w-full origin-left bg-[var(--lime)] transition-transform duration-300"
          />
        </div>
      </div>

      {/* Opposite-direction secondary marquee */}
      <div className="mx-auto mt-14 max-w-[1240px] px-4 sm:px-6">
        <Marquee
          reverse
          durationSec={36}
          edgeFade
          gapClassName="gap-3.5 pr-3.5"
        >
          {REVERSE_CHIPS.map((label) => (
            <span
              key={label}
              className="inline-flex min-h-[42px] items-center rounded-[var(--radius-pill)] border border-[var(--line-dark)] bg-[var(--graphite)] px-4 py-2 text-[14px] font-medium text-[var(--text-on-dark-2)] whitespace-nowrap"
            >
              {label}
            </span>
          ))}
        </Marquee>
      </div>
    </section>
  );
}
