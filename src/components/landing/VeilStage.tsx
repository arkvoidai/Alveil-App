import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { motion, useInView, useMotionValue, useSpring } from 'motion/react';
import {
  SPRING_SOFT,
  useIsDesktopViewport,
  useIsFinePointer,
  usePrefersReducedMotion,
} from '../../design/motion';
import { CountUp } from '../motion/CountUp';
import { Badge, type ResultCategory } from '../ui/Badge';

interface VeilRow {
  id: string;
  barWidth: string;
  amount: string;
  status: ResultCategory;
  label: string;
}

const FIRST_FILE_ROWS: VeilRow[] = [
  { id: 'INV-0412', barWidth: '72%', amount: '$1,420.00', status: 'match', label: 'Match' },
  { id: 'INV-0413', barWidth: '58%', amount: '$890.00', status: 'match', label: 'Match' },
  { id: 'INV-0414', barWidth: '80%', amount: '$3,100.00', status: 'differs', label: 'Differs' },
  { id: 'INV-0415', barWidth: '64%', amount: '$450.00', status: 'match', label: 'Match' },
  { id: 'INV-0416', barWidth: '52%', amount: '$2,240.00', status: 'only-in-A', label: 'Missing' },
  { id: 'INV-0417', barWidth: '68%', amount: '$675.00', status: 'match', label: 'Match' },
  { id: 'INV-0418', barWidth: '76%', amount: '$1,980.00', status: 'differs', label: 'Differs' },
  { id: 'INV-0419', barWidth: '60%', amount: '$540.00', status: 'match', label: 'Match' },
  { id: 'INV-0420', barWidth: '66%', amount: '$1,120.00', status: 'match', label: 'Match' },
];

const SECOND_FILE_ROWS: VeilRow[] = [
  { id: 'INV-0412', barWidth: '70%', amount: '$1,420.00', status: 'match', label: 'Match' },
  { id: 'INV-0413', barWidth: '60%', amount: '$890.00', status: 'match', label: 'Match' },
  { id: 'INV-0414', barWidth: '78%', amount: '$3,040.00', status: 'differs', label: 'Differs' },
  { id: 'INV-0415', barWidth: '62%', amount: '$450.00', status: 'match', label: 'Match' },
  { id: 'INV-0421', barWidth: '54%', amount: '$760.00', status: 'only-in-B', label: 'Extra' },
  { id: 'INV-0417', barWidth: '68%', amount: '$675.00', status: 'match', label: 'Match' },
  { id: 'INV-0418', barWidth: '74%', amount: '$1,950.00', status: 'differs', label: 'Differs' },
  { id: 'INV-0419', barWidth: '60%', amount: '$540.00', status: 'duplicate', label: 'Duplicate' },
  { id: 'INV-0420', barWidth: '66%', amount: '$1,120.00', status: 'match', label: 'Match' },
];

const ROW_TINT_CLASSES: Record<ResultCategory, string> = {
  match: 'border-[var(--cat-match-ink)]/25 bg-[var(--cat-match-bg)]/55',
  differs: 'border-[var(--cat-differs-ink)]/25 bg-[var(--cat-differs-bg)]/60',
  'only-in-A': 'border-[var(--cat-only-a-ink)]/25 bg-[var(--cat-only-a-bg)]/60',
  'only-in-B': 'border-[var(--cat-only-b-ink)]/25 bg-[var(--cat-only-b-bg)]/60',
  duplicate: 'border-[var(--cat-duplicate-ink)]/25 bg-[var(--cat-duplicate-bg)]/60',
  ambiguous: 'border-[var(--cat-ambiguous-ink)]/25 bg-[var(--cat-ambiguous-bg)]/60',
  'missing-key': 'border-[var(--cat-missing-key-ink)]/25 bg-[var(--cat-missing-key-bg)]/60',
};

export function VeilStage() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(stageRef, { amount: 0.2 });
  const finePointer = useIsFinePointer();
  const isDesktop = useIsDesktopViewport();
  const reducedMotion = usePrefersReducedMotion();

  const use3D = isDesktop && finePointer && !reducedMotion;
  const [aligned, setAligned] = useState<boolean>(reducedMotion);

  // Pointer parallax values (desktop fine pointer only)
  const pxRaw = useMotionValue(0);
  const pyRaw = useMotionValue(0);
  const pxA = useSpring(pxRaw, SPRING_SOFT);
  const pyA = useSpring(pyRaw, SPRING_SOFT);

  const pxBRaw = useMotionValue(0);
  const pyBRaw = useMotionValue(0);
  const pxB = useSpring(pxBRaw, SPRING_SOFT);
  const pyB = useSpring(pyBRaw, SPRING_SOFT);

  const pxCardRaw = useMotionValue(0);
  const pyCardRaw = useMotionValue(0);
  const pxCard = useSpring(pxCardRaw, SPRING_SOFT);
  const pyCard = useSpring(pyCardRaw, SPRING_SOFT);

  useEffect(() => {
    if (reducedMotion) {
      setAligned(true);
      return;
    }

    if (use3D) {
      const timer = window.setTimeout(() => setAligned(true), 240);
      return () => window.clearTimeout(timer);
    }

    if (!inView) {
      return;
    }

    setAligned(true);
    const interval = window.setInterval(() => {
      setAligned((prev) => !prev);
    }, 3400);

    return () => window.clearInterval(interval);
  }, [use3D, reducedMotion, inView]);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!use3D || !stageRef.current) {
      return;
    }
    const rect = stageRef.current.getBoundingClientRect();
    const nx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const ny = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const cx = Math.max(-1, Math.min(1, nx));
    const cy = Math.max(-1, Math.min(1, ny));

    pxRaw.set(cx * -8);
    pyRaw.set(cy * -5);
    pxBRaw.set(cx * 8);
    pyBRaw.set(cy * 5);
    pxCardRaw.set(cx * 12);
    pyCardRaw.set(cy * 8);
  };

  const handlePointerLeave = () => {
    pxRaw.set(0);
    pyRaw.set(0);
    pxBRaw.set(0);
    pyBRaw.set(0);
    pxCardRaw.set(0);
    pyCardRaw.set(0);
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative mx-auto mt-14 w-full max-w-[1160px] overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--paper-2)] px-4 py-6 sm:px-8 sm:py-10 shadow-[var(--shadow-2)]"
    >
      {/* Faint 1px grid masked cleanly at edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, var(--line) 1px, transparent 1px), linear-gradient(to bottom, var(--line) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
          WebkitMaskImage:
            'radial-gradient(ellipse 75% 75% at 50% 50%, var(--ink) 25%, transparent 90%)',
          maskImage:
            'radial-gradient(ellipse 75% 75% at 50% 50%, var(--ink) 25%, transparent 90%)',
          opacity: 0.55,
        }}
      />

      {/* Single sample caption & interactive replay button */}
      <div className="relative z-20 mb-6 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[14px] text-[var(--text-3)]">
          Sample data. Nothing is uploaded.
        </span>
        {!reducedMotion && (
          <button
            type="button"
            onClick={() => {
              setAligned(false);
              window.setTimeout(() => setAligned(true), 220);
            }}
            className="min-h-[44px] rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-4 py-1.5 text-[14px] font-medium text-[var(--text-2)] shadow-[var(--shadow-1)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            Replay alignment
          </button>
        )}
      </div>

      {/* Stage grid (3D only on desktop fine pointers >= 1024px) */}
      <div
        className="relative z-10 grid gap-4 md:grid-cols-2 md:gap-5"
        style={use3D ? { perspective: '1200px' } : undefined}
      >
        {/* First file */}
        <motion.div
          style={use3D ? { x: pxA, y: pyA } : undefined}
          initial={
            !use3D
              ? false
              : { rotateY: 10, x: -16, opacity: 0.85 }
          }
          animate={
            aligned || !use3D
              ? { rotateY: 0, x: 0, opacity: 1 }
              : { rotateY: 10, x: -14, opacity: 0.88 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { ...SPRING_SOFT, duration: 1.2 }
          }
          className="min-w-0 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-4 sm:p-5 shadow-[var(--shadow-2)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
            <span className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-1 font-mono text-[12px] text-[var(--ink)]">
              invoices_march.xlsx
            </span>
            <span className="text-[14px] text-[var(--text-3)]">
              First file
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {FIRST_FILE_ROWS.map((row, idx) => (
              <motion.div
                key={row.id}
                initial={false}
                animate={{
                  opacity: aligned ? 1 : 0.85,
                }}
                transition={{
                  duration: reducedMotion ? 0 : 0.3,
                  delay: reducedMotion || !aligned ? 0 : 0.25 + idx * 0.045,
                }}
                className={[
                  'flex min-w-0 items-center justify-between gap-2 rounded-[10px] border px-2.5 py-2 transition-colors duration-300',
                  aligned
                    ? ROW_TINT_CLASSES[row.status]
                    : 'border-[var(--line)] bg-[var(--paper)]',
                ].join(' ')}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="font-mono text-[12px] text-[var(--text-2)] tabular-nums shrink-0">
                    {row.id}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-2 rounded-full bg-[var(--line-strong)]/70 hidden sm:block"
                    style={{ width: row.barWidth }}
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[12px] text-[var(--ink)] tabular-nums">
                    {row.amount}
                  </span>
                  <span
                    className={[
                      'transition-opacity duration-300',
                      aligned ? 'opacity-100' : 'opacity-0',
                    ].join(' ')}
                  >
                    <Badge tone={row.status} showIcon={false}>
                      {row.label}
                    </Badge>
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Second file */}
        <motion.div
          style={use3D ? { x: pxB, y: pyB } : undefined}
          initial={
            !use3D
              ? false
              : { rotateY: -10, x: 16, opacity: 0.85 }
          }
          animate={
            aligned || !use3D
              ? { rotateY: 0, x: 0, opacity: 1 }
              : { rotateY: -10, x: 14, opacity: 0.88 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { ...SPRING_SOFT, duration: 1.2 }
          }
          className="min-w-0 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-4 sm:p-5 shadow-[var(--shadow-2)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
            <span className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-1 font-mono text-[12px] text-[var(--ink)]">
              bank_export.csv
            </span>
            <span className="text-[14px] text-[var(--text-3)]">
              Second file
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {SECOND_FILE_ROWS.map((row, idx) => (
              <motion.div
                key={`${row.id}-${idx}`}
                initial={false}
                animate={{
                  opacity: aligned ? 1 : 0.85,
                }}
                transition={{
                  duration: reducedMotion ? 0 : 0.3,
                  delay: reducedMotion || !aligned ? 0 : 0.25 + idx * 0.045,
                }}
                className={[
                  'flex min-w-0 items-center justify-between gap-2 rounded-[10px] border px-2.5 py-2 transition-colors duration-300',
                  aligned
                    ? ROW_TINT_CLASSES[row.status]
                    : 'border-[var(--line)] bg-[var(--paper)]',
                ].join(' ')}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="font-mono text-[12px] text-[var(--text-2)] tabular-nums shrink-0">
                    {row.id}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-2 rounded-full bg-[var(--line-strong)]/70 hidden sm:block"
                    style={{ width: row.barWidth }}
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[12px] text-[var(--ink)] tabular-nums">
                    {row.amount}
                  </span>
                  <span
                    className={[
                      'transition-opacity duration-300',
                      aligned ? 'opacity-100' : 'opacity-0',
                    ].join(' ')}
                  >
                    <Badge tone={row.status} showIcon={false}>
                      {row.label}
                    </Badge>
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Floating result summary card */}
      <motion.div
        style={use3D ? { x: pxCard, y: pyCard } : undefined}
        initial={reducedMotion ? false : { opacity: 0, y: 14 }}
        animate={aligned || reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0.5, y: 10 }}
        transition={
          reducedMotion
            ? { duration: 0 }
            : { ...SPRING_SOFT, delay: aligned ? 0.45 : 0 }
        }
        className="relative z-20 mx-auto mt-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-5 py-3 shadow-[var(--shadow-3)]"
      >
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--cat-match-ink)]">
          Matched <CountUp value={6} durationSec={0.8} />
        </span>
        <span aria-hidden="true" className="text-[var(--line-strong)]">
          ·
        </span>
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--cat-differs-ink)]">
          Differs <CountUp value={2} durationSec={0.7} />
        </span>
        <span aria-hidden="true" className="text-[var(--line-strong)]">
          ·
        </span>
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--cat-only-a-ink)]">
          Missing <CountUp value={2} durationSec={0.7} />
        </span>
        <span aria-hidden="true" className="text-[var(--line-strong)]">
          ·
        </span>
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--cat-duplicate-ink)]">
          Duplicate <CountUp value={1} durationSec={0.6} />
        </span>
      </motion.div>
    </div>
  );
}
