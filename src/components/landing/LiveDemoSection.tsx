import { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { Badge, type ResultCategory } from '../ui/Badge';
import { Segmented } from '../ui/Segmented';
import { Switch } from '../ui/Switch';
import { SPRING_SOFT, usePrefersReducedMotion } from '../../design/motion';
import {
  runDeterministicDemoMatch,
  type MatchByMode,
} from './demoMatcher';

const MATCH_MODE_OPTIONS: { value: MatchByMode; label: string }[] = [
  { value: 'invoice', label: 'Invoice number' },
  { value: 'invoice-amount', label: 'Invoice number and amount' },
  { value: 'customer-date', label: 'Customer and date' },
];

type CategoryFilter = ResultCategory | 'all';

export function LiveDemoSection() {
  const [matchBy, setMatchBy] = useState<MatchByMode>('invoice');
  const [ignoreCaseAndSpaces, setIgnoreCaseAndSpaces] = useState(true);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const reducedMotion = usePrefersReducedMotion();

  const { rows, summary } = useMemo(
    () => runDeterministicDemoMatch(matchBy, ignoreCaseAndSpaces),
    [matchBy, ignoreCaseAndSpaces],
  );

  const visibleRows = useMemo(
    () =>
      filter === 'all' ? rows : rows.filter((r) => r.category === filter),
    [rows, filter],
  );

  const filterChips: {
    key: ResultCategory;
    label: string;
    count: number;
  }[] = [
    { key: 'match', label: 'Matches', count: summary.match },
    { key: 'differs', label: 'Different', count: summary.differs },
    { key: 'only-in-A', label: 'Only in file A', count: summary.onlyA },
    { key: 'only-in-B', label: 'Only in file B', count: summary.onlyB },
    { key: 'duplicate', label: 'Duplicates', count: summary.duplicate },
    { key: 'missing-key', label: 'Missing ID', count: summary.missingKey },
  ];

  return (
    <section
      id="try-it"
      data-theme="dark"
      data-surface="dark"
      className="px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-[1240px]">
        <div className="max-w-[54ch]">
          <h2 className="text-h2 text-[var(--text-on-dark)]">
            Try it right here.
          </h2>
          <p className="mt-3 text-[16px] text-[var(--text-on-dark-2)]">
            Sample data. Nothing is uploaded. Switch matching rules below to
            watch rows pair or separate in your browser.
          </p>
        </div>

        {/* Interactive control deck */}
        <div className="mt-8 rounded-[var(--radius-card-lg)] border border-[var(--line-dark)] bg-[var(--graphite)] p-4 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2 min-w-0">
              <span className="text-[13px] font-medium text-[var(--text-on-dark-2)]">
                Match by
              </span>
              <Segmented
                surface="dark"
                ariaLabel="Match by"
                options={MATCH_MODE_OPTIONS}
                value={matchBy}
                onChange={setMatchBy}
                wrap
              />
            </div>

            <div className="rounded-[16px] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-4 py-3">
              <Switch
                surface="dark"
                checked={ignoreCaseAndSpaces}
                onCheckedChange={setIgnoreCaseAndSpaces}
                label="Ignore capital letters and extra spaces"
              />
            </div>
          </div>

          {/* Summary chips */}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--line-dark)] pt-5">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={[
                'inline-flex min-h-[36px] items-center rounded-[var(--radius-pill)] border px-3 py-1 text-[13px] font-medium transition-colors cursor-pointer',
                filter === 'all'
                  ? 'border-[var(--lime)] bg-[var(--lime)] text-[var(--ink)]'
                  : 'border-[var(--line-dark)] bg-[var(--graphite-2)] text-[var(--text-on-dark-2)] hover:text-[var(--text-on-dark)]',
              ].join(' ')}
            >
              All ({rows.length})
            </button>
            {filterChips.map((chip) => {
              const active = filter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() =>
                    setFilter((prev) => (prev === chip.key ? 'all' : chip.key))
                  }
                  aria-pressed={active}
                  className={[
                    'rounded-[var(--radius-pill)] transition-opacity cursor-pointer',
                    filter !== 'all' && !active ? 'opacity-50 hover:opacity-85' : 'opacity-100',
                  ].join(' ')}
                >
                  <Badge
                    tone={chip.key}
                    surface="dark"
                    className={
                      active ? 'ring-2 ring-[var(--lime)] ring-offset-2 ring-offset-[var(--graphite)]' : ''
                    }
                  >
                    <span className="tabular-nums">
                      {chip.label} {chip.count}
                    </span>
                  </Badge>
                </button>
              );
            })}
          </div>

          {/* Desktop header row */}
          <div className="mt-6 hidden grid-cols-12 gap-3 border-b border-[var(--line-dark)] pb-2.5 text-[12px] font-medium text-[var(--text-on-dark-3)] md:grid">
            <div className="col-span-2">Invoice / ID</div>
            <div className="col-span-3">Customer &amp; date</div>
            <div className="col-span-2 text-right">File A</div>
            <div className="col-span-2 text-right">File B</div>
            <div className="col-span-3 text-right">Result</div>
          </div>

          {/* Merged deterministic results list (<= 24 items) */}
          <LayoutGroup id="live-demo-rows">
            <ul className="mt-2 flex flex-col gap-2">
              {visibleRows.map((row) => (
                <motion.li
                  key={row.id}
                  layout={!reducedMotion}
                  transition={reducedMotion ? { duration: 0 } : SPRING_SOFT}
                  className={[
                    'rounded-[14px] border border-[var(--line-dark)] px-3.5 py-3',
                    row.hatchClass,
                  ].join(' ')}
                >
                  {/* Desktop row */}
                  <div className="hidden grid-cols-12 items-center gap-3 md:grid">
                    <div className="col-span-2 min-w-0 font-mono text-[13px] font-medium text-[var(--text-on-dark)] wrap-anywhere">
                      {row.invoiceDisplay}
                    </div>
                    <div className="col-span-3 min-w-0">
                      <div className="truncate text-[13px] font-medium text-[var(--text-on-dark)]">
                        {row.customerDisplay}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-on-dark-3)]">
                        {row.dateDisplay} · {row.note}
                      </div>
                    </div>
                    <div className="col-span-2 text-right font-mono text-[13px] tabular-nums text-[var(--text-on-dark-2)]">
                      {row.fileAAmount}
                    </div>
                    <div className="col-span-2 text-right font-mono text-[13px] tabular-nums text-[var(--text-on-dark-2)]">
                      {row.fileBAmount}
                    </div>
                    <div className="col-span-3 flex justify-end">
                      <Badge tone={row.category} surface="dark">
                        {row.categoryLabel}
                      </Badge>
                    </div>
                  </div>

                  {/* Mobile stacked card (< md, readable at 360px, zero horizontal scroll) */}
                  <div className="flex flex-col gap-2 md:hidden">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[13px] font-medium text-[var(--text-on-dark)] wrap-anywhere">
                          {row.invoiceDisplay}
                        </div>
                        <div className="text-[13px] text-[var(--text-on-dark-2)] wrap-anywhere">
                          {row.customerDisplay}
                        </div>
                      </div>
                      <Badge tone={row.category} surface="dark">
                        {row.categoryLabel}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border-t border-[var(--line-dark)] pt-2 text-[12px]">
                      <div className="text-[var(--text-on-dark-3)]">
                        File A:{' '}
                        <span className="font-mono text-[var(--text-on-dark)] tabular-nums">
                          {row.fileAAmount}
                        </span>
                      </div>
                      <div className="text-[var(--text-on-dark-3)]">
                        File B:{' '}
                        <span className="font-mono text-[var(--text-on-dark)] tabular-nums">
                          {row.fileBAmount}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--text-on-dark-2)] wrap-anywhere">
                      {row.dateDisplay} · {row.note}
                    </div>
                  </div>
                </motion.li>
              ))}
            </ul>
          </LayoutGroup>
        </div>
      </div>
    </section>
  );
}
