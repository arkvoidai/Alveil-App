import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import {
  motion,
  useInView,
  useMotionValue,
  useSpring,
} from 'motion/react';
import { FileSpreadsheet, RotateCcw } from 'lucide-react';
import { Badge, type ResultCategory } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  DURATION,
  EASE_OUT,
  SPRING_SNAPPY,
  SPRING_SOFT,
  useIsFinePointer,
  usePrefersReducedMotion,
} from '../../design/motion';

interface HeroRow {
  id: string;
  yourFile: string;
  bankFile: string;
  tone: ResultCategory;
  label: string;
  hatchClass: string;
}

const HERO_ROWS: HeroRow[] = [
  {
    id: 'INV-0412',
    yourFile: '1,250.00',
    bankFile: '1,250.00',
    tone: 'match',
    label: 'Match',
    hatchClass: 'hatch-match',
  },
  {
    id: 'INV-0413',
    yourFile: '890.00',
    bankFile: '845.00',
    tone: 'differs',
    label: 'Differs',
    hatchClass: 'hatch-differs',
  },
  {
    id: 'INV-0414',
    yourFile: '2,400.00',
    bankFile: '2,400.00',
    tone: 'match',
    label: 'Match',
    hatchClass: 'hatch-match',
  },
  {
    id: 'INV-0415',
    yourFile: '610.00',
    bankFile: '—',
    tone: 'only-in-A',
    label: 'Only in A',
    hatchClass: 'hatch-only-a',
  },
  {
    id: 'INV-0416',
    yourFile: '—',
    bankFile: '320.00',
    tone: 'only-in-B',
    label: 'Only in B',
    hatchClass: 'hatch-only-b',
  },
  {
    id: 'INV-0417',
    yourFile: '1,100.00',
    bankFile: '1,100.00',
    tone: 'match',
    label: 'Match',
    hatchClass: 'hatch-match',
  },
  {
    id: 'INV-0419',
    yourFile: '495.00',
    bankFile: '495.00 (2x)',
    tone: 'duplicate',
    label: 'Duplicate',
    hatchClass: 'hatch-duplicate',
  },
  {
    id: 'INV-0420',
    yourFile: '1,750.00',
    bankFile: '1,750.00',
    tone: 'match',
    label: 'Match',
    hatchClass: 'hatch-match',
  },
];

const TARGET_SUMMARY = {
  matches: 4,
  different: 1,
  missing: 2,
  duplicate: 1,
};

export function HeroProductWindow() {
  const reducedMotion = usePrefersReducedMotion();
  const finePointer = useIsFinePointer();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowsWrapRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(containerRef, { amount: 0.15 });

  const [replayCount, setReplayCount] = useState(0);
  const [litRows, setLitRows] = useState<number>(
    reducedMotion ? HERO_ROWS.length : 0,
  );
  const [scanActive, setScanActive] = useState(false);
  const [scanDone, setScanDone] = useState(reducedMotion);
  const [summary, setSummary] = useState(
    reducedMotion
      ? TARGET_SUMMARY
      : { matches: 0, different: 0, missing: 0, duplicate: 0 },
  );

  // Fine-pointer micro parallax (max 6px)
  const pxRaw = useMotionValue(0);
  const pyRaw = useMotionValue(0);
  const px = useSpring(pxRaw, SPRING_SOFT);
  const py = useSpring(pyRaw, SPRING_SOFT);

  useEffect(() => {
    if (reducedMotion) {
      setLitRows(HERO_ROWS.length);
      setScanActive(false);
      setScanDone(true);
      setSummary(TARGET_SUMMARY);
      return;
    }

    setLitRows(0);
    setScanActive(false);
    setScanDone(false);
    setSummary({ matches: 0, different: 0, missing: 0, duplicate: 0 });

    const timers: number[] = [];

    // 1.7s: start scan sweep + row activations across 1000ms
    timers.push(
      window.setTimeout(() => {
        setScanActive(true);
      }, 1700),
    );

    HERO_ROWS.forEach((_, idx) => {
      timers.push(
        window.setTimeout(() => {
          setLitRows(idx + 1);
        }, 1760 + idx * 115),
      );
    });

    // 2.8s: finish scan line
    timers.push(
      window.setTimeout(() => {
        setScanActive(false);
        setScanDone(true);
      }, 2800),
    );

    // 2.9s: count up summary numbers over ~450ms
    const steps = 8;
    for (let s = 1; s <= steps; s++) {
      timers.push(
        window.setTimeout(() => {
          const p = s / steps;
          setSummary({
            matches: Math.round(TARGET_SUMMARY.matches * p),
            different: Math.round(TARGET_SUMMARY.different * p),
            missing: Math.round(TARGET_SUMMARY.missing * p),
            duplicate: Math.round(TARGET_SUMMARY.duplicate * p),
          });
        }, 2900 + s * 55),
      );
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [replayCount, reducedMotion]);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!finePointer || reducedMotion || !containerRef.current) {
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    pxRaw.set(nx * 6);
    pyRaw.set(ny * 6);
  };

  const handlePointerLeave = () => {
    pxRaw.set(0);
    pyRaw.set(0);
  };

  const shouldIdleFloat = !reducedMotion && scanDone && inView;

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="mx-auto w-full max-w-[1100px]"
    >
      <motion.div
        key={replayCount}
        style={finePointer && !reducedMotion ? { x: px, y: py } : undefined}
        initial={
          reducedMotion
            ? { opacity: 1, y: 0, scale: 1 }
            : { opacity: 0, y: 48, scale: 0.965 }
        }
        animate={
          shouldIdleFloat
            ? { opacity: 1, y: [0, -6, 0], scale: 1 }
            : { opacity: 1, y: 0, scale: 1 }
        }
        transition={
          shouldIdleFloat
            ? {
                y: {
                  duration: 6,
                  repeat: Infinity,
                  ease: 'easeInOut',
                },
                opacity: { duration: DURATION.slow, ease: EASE_OUT },
                scale: { duration: DURATION.slow, ease: EASE_OUT },
              }
            : { duration: reducedMotion ? 0 : DURATION.slow, ease: EASE_OUT }
        }
        className="flex w-full flex-col overflow-hidden rounded-[24px] sm:rounded-[var(--radius-hero)] border border-[var(--line)] bg-[var(--white)] shadow-[var(--shadow-3)] lg:aspect-[16/10]"
      >
        {/* Window top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--paper)] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--mist)]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--mist)]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--mist)]" />
            </div>
            <span className="truncate text-[13px] font-medium text-[var(--text-2)]">
              March invoices vs bank export
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            shape="pill"
            leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setReplayCount((c) => c + 1)}
            className="text-[var(--text-2)]"
          >
            Replay
          </Button>
        </div>

        {/* File chips + Live summary bar */}
        <div className="flex flex-col gap-3 border-b border-[var(--line)] px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <motion.span
              initial={
                reducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: -140 }
              }
              animate={{ opacity: 1, x: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { ...SPRING_SOFT, delay: 0.5 }
              }
              className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-1.5 font-mono text-[12px] text-[var(--ink)]"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 shrink-0 text-[var(--slate)]"
                aria-hidden="true"
              />
              <span>invoices_march.xlsx</span>
            </motion.span>
            <span
              className="text-[12px] font-medium text-[var(--text-3)]"
              aria-hidden="true"
            >
              vs
            </span>
            <motion.span
              initial={
                reducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: 140 }
              }
              animate={{ opacity: 1, x: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { ...SPRING_SOFT, delay: 0.5 }
              }
              className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-1.5 font-mono text-[12px] text-[var(--ink)]"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 shrink-0 text-[var(--slate)]"
                aria-hidden="true"
              />
              <span>bank_export.csv</span>
            </motion.span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--text-2)] tabular-nums">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--cat-match-bg)] px-2.5 py-1 text-[var(--cat-match-ink)]">
              Matches {summary.matches}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--cat-differs-bg)] px-2.5 py-1 text-[var(--cat-differs-ink)]">
              Different {summary.different}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--paper-2)] px-2.5 py-1 text-[var(--ink)]">
              Missing {summary.missing}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--cat-duplicate-bg)] px-2.5 py-1 text-[var(--cat-duplicate-ink)]">
              Duplicate {summary.duplicate}
            </span>
          </div>
        </div>

        {/* Comparison Table (desktop) & Stacked Rows (mobile) */}
        <div
          ref={rowsWrapRef}
          className="relative flex-1 overflow-hidden px-4 py-3 sm:px-6 sm:py-4"
        >
          {/* Lime horizontal scan beam */}
          {scanActive && !reducedMotion && (
            <motion.div
              aria-hidden="true"
              initial={{ y: 0, opacity: 1 }}
              animate={{ y: 380, opacity: [1, 1, 0] }}
              transition={{ duration: 1, ease: 'linear' }}
              className="pointer-events-none absolute inset-x-4 top-2 z-20 h-[2px] bg-[var(--lime)] shadow-[0_0_12px_var(--lime)] sm:inset-x-6"
            />
          )}

          {/* Desktop header row */}
          <div className="hidden grid-cols-12 gap-3 border-b border-[var(--line)] pb-2 text-[12px] font-medium text-[var(--text-3)] md:grid">
            <div className="col-span-3">Invoice</div>
            <div className="col-span-3">Your file</div>
            <div className="col-span-3">Bank file</div>
            <div className="col-span-3 text-right">Result</div>
          </div>

          <ul className="divide-y divide-[var(--line)]">
            {HERO_ROWS.map((row, idx) => {
              const isLit = idx < litRows;
              return (
                <motion.li
                  key={row.id}
                  initial={
                    reducedMotion
                      ? { opacity: 1, y: 0 }
                      : { opacity: 0, y: 10 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: reducedMotion ? 0 : DURATION.fast,
                    delay: reducedMotion ? 0 : 1.1 + idx * 0.045,
                    ease: EASE_OUT,
                  }}
                  className={[
                    'rounded-[10px] px-2.5 py-2.5 transition-colors duration-200',
                    isLit ? row.hatchClass : 'bg-transparent',
                  ].join(' ')}
                >
                  {/* Desktop row */}
                  <div className="hidden grid-cols-12 items-center gap-3 md:grid">
                    <div className="col-span-3 font-mono text-[13px] font-medium text-[var(--ink)]">
                      {row.id}
                    </div>
                    <div className="col-span-3 font-mono text-[13px] tabular-nums text-[var(--text-2)]">
                      {row.yourFile}
                    </div>
                    <div className="col-span-3 font-mono text-[13px] tabular-nums text-[var(--text-2)]">
                      {row.bankFile}
                    </div>
                    <div className="col-span-3 flex justify-end">
                      <motion.div
                        initial={
                          reducedMotion
                            ? { scale: 1, opacity: 1 }
                            : { scale: 0.85, opacity: 0 }
                        }
                        animate={
                          isLit
                            ? { scale: 1, opacity: 1 }
                            : { scale: 0.85, opacity: 0 }
                        }
                        transition={
                          reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                        }
                      >
                        <Badge tone={row.tone} surface="light" hatched>
                          {row.label}
                        </Badge>
                      </motion.div>
                    </div>
                  </div>

                  {/* Mobile stacked row (< md) */}
                  <div className="flex flex-col gap-1.5 md:hidden">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[13px] font-medium text-[var(--ink)]">
                        {row.id}
                      </span>
                      <motion.div
                        initial={
                          reducedMotion
                            ? { scale: 1, opacity: 1 }
                            : { scale: 0.85, opacity: 0 }
                        }
                        animate={
                          isLit
                            ? { scale: 1, opacity: 1 }
                            : { scale: 0.85, opacity: 0 }
                        }
                        transition={
                          reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                        }
                      >
                        <Badge tone={row.tone} surface="light" hatched>
                          {row.label}
                        </Badge>
                      </motion.div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[12px]">
                      <div className="text-[var(--text-3)]">
                        Your file:{' '}
                        <span className="font-mono text-[var(--ink)] tabular-nums">
                          {row.yourFile}
                        </span>
                      </div>
                      <div className="text-[var(--text-3)]">
                        Bank file:{' '}
                        <span className="font-mono text-[var(--ink)] tabular-nums">
                          {row.bankFile}
                        </span>
                      </div>
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        </div>
      </motion.div>
    </div>
  );
}
