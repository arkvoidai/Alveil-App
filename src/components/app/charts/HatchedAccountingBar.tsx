export interface AccountingBreakdownCounts {
  matched: number;
  differs: number;
  onlyA: number;
  onlyB: number;
  duplicates: number;
  ambiguous: number;
  missingKey: number;
}

export interface HatchedAccountingBarProps {
  counts: AccountingBreakdownCounts;
  onSelectCategory?: (categoryKey: keyof AccountingBreakdownCounts) => void;
}

interface SegmentMeta {
  key: keyof AccountingBreakdownCounts;
  label: string;
  colorVar: string;
  hatchPattern: 'diagonal' | 'solid' | 'cross' | 'dots';
}

const SEGMENTS: SegmentMeta[] = [
  { key: 'matched', label: 'Matches', colorVar: 'var(--cat-match-ink)', hatchPattern: 'solid' },
  { key: 'differs', label: 'Different', colorVar: 'var(--cat-differs-ink)', hatchPattern: 'diagonal' },
  { key: 'onlyA', label: 'Only in file A', colorVar: 'var(--cat-only-a-ink)', hatchPattern: 'diagonal' },
  { key: 'onlyB', label: 'Only in file B', colorVar: 'var(--cat-only-b-ink)', hatchPattern: 'diagonal' },
  { key: 'duplicates', label: 'Duplicates', colorVar: 'var(--cat-duplicate-ink)', hatchPattern: 'cross' },
  { key: 'ambiguous', label: 'Needs review', colorVar: 'var(--cat-ambiguous-ink)', hatchPattern: 'dots' },
  { key: 'missingKey', label: 'Missing ID', colorVar: 'var(--cat-missing-key-ink)', hatchPattern: 'cross' },
];

export function HatchedAccountingBar({
  counts,
  onSelectCategory,
}: HatchedAccountingBarProps) {
  const total =
    counts.matched +
    counts.differs +
    counts.onlyA +
    counts.onlyB +
    counts.duplicates +
    counts.ambiguous +
    counts.missingKey;

  const nonZero = SEGMENTS.filter((seg) => counts[seg.key] > 0);

  return (
    <div className="space-y-4">
      {/* Continuous hatched SVG breakdown bar */}
      <div className="overflow-hidden rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface-2)] p-1">
        {total === 0 ? (
          <div className="h-5 rounded-[var(--radius-pill)] bg-[var(--surface-2)]" />
        ) : (
          <svg
            viewBox="0 0 1000 22"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Comparison distribution across ${total.toLocaleString()} items`}
            className="block h-5 w-full rounded-[var(--radius-pill)]"
          >
            <defs>
              <pattern
                id="alveil-hatch-diag"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="10"
                  stroke="var(--canvas)"
                  strokeWidth="2.4"
                  strokeOpacity="0.45"
                />
              </pattern>
              <pattern
                id="alveil-hatch-cross"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="10"
                  stroke="var(--canvas)"
                  strokeWidth="2"
                  strokeOpacity="0.45"
                />
                <line
                  x1="0"
                  y1="0"
                  x2="10"
                  y2="0"
                  stroke="var(--canvas)"
                  strokeWidth="2"
                  strokeOpacity="0.45"
                />
              </pattern>
              <pattern
                id="alveil-hatch-dots"
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="4" cy="4" r="1.4" fill="var(--canvas)" fillOpacity="0.5" />
              </pattern>
            </defs>

            {(() => {
              let xCursor = 0;
              return nonZero.map((seg, i) => {
                const count = counts[seg.key];
                const rawWidth = (count / total) * 1000;
                const width =
                  i === nonZero.length - 1
                    ? Math.max(0, 1000 - xCursor)
                    : Math.max(6, rawWidth);
                const x = xCursor;
                xCursor += width;

                const patternUrl =
                  seg.hatchPattern === 'diagonal'
                    ? 'url(#alveil-hatch-diag)'
                    : seg.hatchPattern === 'cross'
                      ? 'url(#alveil-hatch-cross)'
                      : seg.hatchPattern === 'dots'
                        ? 'url(#alveil-hatch-dots)'
                        : null;

                return (
                  <g key={seg.key}>
                    <rect
                      x={x}
                      y={0}
                      width={width}
                      height={22}
                      fill={seg.colorVar}
                    />
                    {patternUrl && (
                      <rect
                        x={x}
                        y={0}
                        width={width}
                        height={22}
                        fill={patternUrl}
                      />
                    )}
                  </g>
                );
              });
            })()}
          </svg>
        )}
      </div>

      {/* Category legend with interactive drill-down */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {SEGMENTS.map((seg) => {
          const val = counts[seg.key];
          const pct = total > 0 ? Math.round((val / total) * 100) : 0;
          const Tag = onSelectCategory ? 'button' : 'div';
          return (
            <Tag
              key={seg.key}
              {...(onSelectCategory
                ? {
                    type: 'button' as const,
                    onClick: () => onSelectCategory(seg.key),
                  }
                : {})}
              className={[
                'flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-left min-h-[44px]',
                onSelectCategory
                  ? 'hover:border-[var(--line-strong)] cursor-pointer transition-colors'
                  : '',
              ].join(' ')}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.colorVar }}
                />
                <span className="truncate text-[13px] text-[var(--ink-2)]">
                  {seg.label}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[13px] font-medium text-[var(--ink)] tabular-nums">
                {val.toLocaleString()}
                <span className="ml-1 text-[11px] text-[var(--ink-3)]">
                  {pct}%
                </span>
              </span>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
