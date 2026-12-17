import { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';
import { Reveal } from '../motion/Reveal';
import { Badge, type ResultCategory } from '../ui/Badge';
import { Card } from '../ui/Card';
import { Segmented, type SegmentedOption } from '../ui/Segmented';
import { Switch } from '../ui/Switch';

type MatchMode = 'invoice' | 'invoice-amount' | 'customer-date';

interface SampleRow {
  rowId: string;
  invoiceNo: string;
  customer: string;
  amount: number;
  date: string;
}

interface MatchedRecord {
  id: string;
  category: ResultCategory;
  left: SampleRow | null;
  right: SampleRow | null;
  reason: string;
}

const SHEET_A: SampleRow[] = [
  { rowId: 'A-01', invoiceNo: '00417', customer: 'Northwind Supply', amount: 1420.0, date: '2026-03-01' },
  { rowId: 'A-02', invoiceNo: 'INV-0412', customer: 'Harbor Freight Ltd', amount: 890.0, date: '2026-03-02' },
  { rowId: 'A-03', invoiceNo: 'INV-0414', customer: 'Kestrel Systems', amount: 3100.0, date: '2026-03-03' },
  { rowId: 'A-04', invoiceNo: 'INV-0415', customer: '  acme  CORP ', amount: 450.0, date: '2026-03-04' },
  { rowId: 'A-05', invoiceNo: 'INV-0416', customer: 'Vanguard Paper', amount: 2240.0, date: '2026-03-05' },
  { rowId: 'A-06', invoiceNo: 'INV-0418', customer: 'Meridian Logistics', amount: 1980.0, date: '2026-03-06' },
  { rowId: 'A-07', invoiceNo: 'INV-0419', customer: 'Solstice Retail', amount: 540.0, date: '2026-03-07' },
  { rowId: 'A-08', invoiceNo: 'INV-0420', customer: 'Cedar & Co', amount: 1120.0, date: '2026-03-08' },
  { rowId: 'A-09', invoiceNo: 'INV-0422', customer: 'Boreal Glass', amount: 675.0, date: '2026-03-09' },
  { rowId: 'A-10', invoiceNo: '', customer: 'Alder Partners', amount: 310.0, date: '2026-03-10' },
];

const SHEET_B: SampleRow[] = [
  { rowId: 'B-01', invoiceNo: '00417', customer: '  northwind supply ', amount: 1420.0, date: '2026-03-01' },
  { rowId: 'B-02', invoiceNo: 'INV-0412', customer: 'Harbor Freight Ltd', amount: 890.0, date: '2026-03-02' },
  { rowId: 'B-03', invoiceNo: 'INV-0414', customer: 'Kestrel Systems', amount: 3040.0, date: '2026-03-03' },
  { rowId: 'B-04', invoiceNo: 'INV-0415', customer: 'Acme Corp', amount: 450.0, date: '2026-03-04' },
  { rowId: 'B-05', invoiceNo: 'INV-0418', customer: 'Meridian Logistics', amount: 1950.0, date: '2026-03-06' },
  { rowId: 'B-06', invoiceNo: 'INV-0419', customer: 'Solstice Retail', amount: 540.0, date: '2026-03-07' },
  { rowId: 'B-07', invoiceNo: 'INV-0419', customer: 'Solstice Retail', amount: 560.0, date: '2026-03-07' },
  { rowId: 'B-08', invoiceNo: 'INV-0420', customer: 'Cedar & Co', amount: 1120.0, date: '2026-03-08' },
  { rowId: 'B-09', invoiceNo: 'INV-0421', customer: 'Linden Hardware', amount: 760.0, date: '2026-03-09' },
  { rowId: 'B-10', invoiceNo: 'INV-0422', customer: 'Boreal Glass', amount: 675.0, date: '2026-03-09' },
];

const MATCH_OPTIONS: SegmentedOption<MatchMode>[] = [
  { value: 'invoice', label: 'Invoice No' },
  { value: 'invoice-amount', label: 'Invoice No + Amount' },
  { value: 'customer-date', label: 'Customer + Date' },
];

const CATEGORY_ORDER: ResultCategory[] = [
  'match',
  'differs',
  'duplicate',
  'only-in-A',
  'only-in-B',
  'missing-key',
  'ambiguous',
];

const CATEGORY_LABEL: Record<ResultCategory, string> = {
  match: 'Match',
  differs: 'Differs',
  'only-in-A': 'Only in first',
  'only-in-B': 'Only in second',
  duplicate: 'Duplicate',
  ambiguous: 'Ambiguous',
  'missing-key': 'Missing key',
};

function normText(value: string, ignoreCaseAndSpacing: boolean): string {
  if (!ignoreCaseAndSpacing) {
    return value;
  }
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildKey(
  row: SampleRow,
  mode: MatchMode,
  ignoreCaseAndSpacing: boolean,
): string | null {
  const inv = normText(row.invoiceNo, ignoreCaseAndSpacing);
  const cust = normText(row.customer, ignoreCaseAndSpacing);

  if (mode === 'invoice') {
    return inv.trim().length === 0 ? null : inv;
  }
  if (mode === 'invoice-amount') {
    if (inv.trim().length === 0) {
      return null;
    }
    return `${inv}::${row.amount.toFixed(2)}`;
  }
  if (cust.trim().length === 0 || row.date.trim().length === 0) {
    return null;
  }
  return `${cust}::${row.date}`;
}

function reconcileSampleSheets(
  leftRows: SampleRow[],
  rightRows: SampleRow[],
  mode: MatchMode,
  ignoreCaseAndSpacing: boolean,
): MatchedRecord[] {
  const results: MatchedRecord[] = [];
  const leftGroups = new Map<string, SampleRow[]>();
  const rightGroups = new Map<string, SampleRow[]>();

  for (const row of leftRows) {
    const key = buildKey(row, mode, ignoreCaseAndSpacing);
    if (key === null) {
      results.push({
        id: `missing-a-${row.rowId}`,
        category: 'missing-key',
        left: row,
        right: null,
        reason: 'Key cell is empty in first file',
      });
      continue;
    }
    const existing = leftGroups.get(key) ?? [];
    existing.push(row);
    leftGroups.set(key, existing);
  }

  for (const row of rightRows) {
    const key = buildKey(row, mode, ignoreCaseAndSpacing);
    if (key === null) {
      results.push({
        id: `missing-b-${row.rowId}`,
        category: 'missing-key',
        left: null,
        right: row,
        reason: 'Key cell is empty in second file',
      });
      continue;
    }
    const existing = rightGroups.get(key) ?? [];
    existing.push(row);
    rightGroups.set(key, existing);
  }

  const allKeys = new Set<string>([
    ...leftGroups.keys(),
    ...rightGroups.keys(),
  ]);

  for (const key of allKeys) {
    const left = leftGroups.get(key) ?? [];
    const right = rightGroups.get(key) ?? [];

    if (left.length > 0 && right.length === 0) {
      for (const l of left) {
        results.push({
          id: `only-a-${l.rowId}`,
          category: left.length > 1 ? 'duplicate' : 'only-in-A',
          left: l,
          right: null,
          reason:
            left.length > 1
              ? 'Duplicate key inside first file'
              : 'No matching key found in second file',
        });
      }
      continue;
    }

    if (right.length > 0 && left.length === 0) {
      for (const r of right) {
        results.push({
          id: `only-b-${r.rowId}`,
          category: right.length > 1 ? 'duplicate' : 'only-in-B',
          left: null,
          right: r,
          reason:
            right.length > 1
              ? 'Duplicate key inside second file'
              : 'No matching key found in first file',
        });
      }
      continue;
    }

    if (left.length > 1 || right.length > 1) {
      results.push({
        id: `dup-${key}`,
        category: left.length > 1 && right.length > 1 ? 'ambiguous' : 'duplicate',
        left: left[0] ?? null,
        right: right[0] ?? null,
        reason: `${left.length} row(s) in first vs ${right.length} row(s) in second share key`,
      });
      continue;
    }

    const l = left[0]!;
    const r = right[0]!;
    const diffs: string[] = [];

    if (normText(l.invoiceNo, ignoreCaseAndSpacing) !== normText(r.invoiceNo, ignoreCaseAndSpacing)) {
      diffs.push('Invoice No');
    }
    if (normText(l.customer, ignoreCaseAndSpacing) !== normText(r.customer, ignoreCaseAndSpacing)) {
      diffs.push('Customer');
    }
    if (Math.abs(l.amount - r.amount) > 0.001) {
      diffs.push('Amount');
    }
    if (l.date !== r.date) {
      diffs.push('Date');
    }

    if (diffs.length === 0) {
      results.push({
        id: `match-${l.rowId}-${r.rowId}`,
        category: 'match',
        left: l,
        right: r,
        reason: 'All compared columns agree',
      });
    } else {
      results.push({
        id: `diff-${l.rowId}-${r.rowId}`,
        category: 'differs',
        left: l,
        right: r,
        reason: `${diffs.join(', ')} differ`,
      });
    }
  }

  return results.sort(
    (a, b) =>
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
  );
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount);
}

export function LiveDemoSection() {
  const [matchMode, setMatchMode] = useState<MatchMode>('invoice');
  const [ignoreCaseAndSpacing, setIgnoreCaseAndSpacing] = useState(true);
  const reducedMotion = usePrefersReducedMotion();

  const records = useMemo(
    () => reconcileSampleSheets(SHEET_A, SHEET_B, matchMode, ignoreCaseAndSpacing),
    [matchMode, ignoreCaseAndSpacing],
  );

  const counts = useMemo(() => {
    const map: Record<ResultCategory, number> = {
      match: 0,
      differs: 0,
      'only-in-A': 0,
      'only-in-B': 0,
      duplicate: 0,
      ambiguous: 0,
      'missing-key': 0,
    };
    for (const rec of records) {
      map[rec.category] += 1;
    }
    return map;
  }, [records]);

  return (
    <section
      id="live-demo"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <p className="text-label-subtle">Interactive sample</p>
              <h2 className="mt-3 max-w-[20ch] text-h2 text-[var(--ink)]">
                Switch the match key. Watch the comparison move.
              </h2>
              <p className="mt-3 max-w-[54ch] text-[15px] text-[var(--text-2)]">
                Sample data. Nothing is uploaded. This runs a real browser
                comparison across ten ledger rows and ten bank rows, including
                leading-zero ID{' '}
                <code className="font-mono text-[13px] text-[var(--ink)]">
                  00417
                </code>{' '}
                and duplicate{' '}
                <code className="font-mono text-[13px] text-[var(--ink)]">
                  INV-0419
                </code>
                .
              </p>
            </div>
            <span className="text-[14px] text-[var(--text-3)] shrink-0">
              10 × 10 rows
            </span>
          </div>
        </Reveal>

        {/* Controls */}
        <Card radius="lg" elevation={2} padding="md" className="mt-10">
          <div className="flex flex-col gap-5 border-b border-[var(--line)] pb-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 min-w-0">
              <span className="text-label-subtle shrink-0">Match on</span>
              <Segmented
                ariaLabel="Match on"
                options={MATCH_OPTIONS}
                value={matchMode}
                onChange={setMatchMode}
              />
            </div>

            <div className="sm:max-w-[320px]">
              <Switch
                label="Ignore case and spacing"
                checked={ignoreCaseAndSpacing}
                onCheckedChange={setIgnoreCaseAndSpacing}
              />
            </div>
          </div>

          {/* Live counts bar */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {CATEGORY_ORDER.filter((cat) => counts[cat] > 0).map((cat) => (
              <Badge
                key={cat}
                tone={cat}
                hatched={cat === 'ambiguous'}
                className="tabular-nums"
              >
                {CATEGORY_LABEL[cat]} · {counts[cat]}
              </Badge>
            ))}
          </div>

          {/* Result groups with horizontal fade-edge scrolling */}
          <div className="scroll-fade-x mt-5">
            <div className="scroll-fade-x-inner">
              <LayoutGroup id="live-demo-rows">
                <table className="w-full min-w-[680px] border-collapse text-left text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[14px] text-[var(--text-3)]">
                      <th className="py-2.5 pr-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Invoice No</th>
                      <th className="py-2.5 px-3 font-medium">Customer</th>
                      <th className="py-2.5 px-3 text-right font-medium">First file</th>
                      <th className="py-2.5 px-3 text-right font-medium">Second file</th>
                      <th className="py-2.5 pl-3 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {records.map((rec) => {
                      const primary = rec.left ?? rec.right;
                      return (
                        <motion.tr
                          key={rec.id}
                          layout={!reducedMotion}
                          transition={SPRING_SNAPPY}
                          className="hover:bg-[var(--row-hover)]"
                        >
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <Badge
                              tone={rec.category}
                              hatched={rec.category === 'ambiguous'}
                            >
                              {CATEGORY_LABEL[rec.category]}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[13px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                            {primary?.invoiceNo ? primary.invoiceNo : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-2)]">
                            {primary?.customer ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[13px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                            {rec.left ? formatMoney(rec.left.amount) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[13px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                            {rec.right ? formatMoney(rec.right.amount) : '—'}
                          </td>
                          <td className="py-2.5 pl-3 text-[var(--text-2)]">
                            {rec.reason}
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </LayoutGroup>
            </div>
          </div>
        </Card>

        {/* Source input tables side-by-side */}
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          {[
            { label: 'First file · Ledger export', rows: SHEET_A },
            { label: 'Second file · Bank export', rows: SHEET_B },
          ].map((sheet) => (
            <Card key={sheet.label} radius="md" elevation={1} surface="subtle" padding="md">
              <p className="text-label-subtle">{sheet.label}</p>
              <div className="scroll-fade-x mt-3">
                <div className="scroll-fade-x-inner">
                  <table className="w-full min-w-[460px] border-collapse text-left text-[14px]">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[14px] text-[var(--text-3)]">
                        <th className="py-2 pr-2 font-medium">Invoice No</th>
                        <th className="py-2 px-2 font-medium">Customer</th>
                        <th className="py-2 px-2 text-right font-medium">Amount</th>
                        <th className="py-2 pl-2 text-right font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {sheet.rows.map((r) => (
                        <tr key={r.rowId}>
                          <td className="py-2 pr-2 font-mono text-[13px] text-[var(--ink)] tabular-nums">
                            {r.invoiceNo || <span className="text-[var(--text-3)]">(empty)</span>}
                          </td>
                          <td className="py-2 px-2 font-mono text-[13px] text-[var(--text-2)]">
                            {r.customer}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-[13px] text-[var(--ink)] tabular-nums">
                            {formatMoney(r.amount)}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono text-[13px] text-[var(--text-3)] tabular-nums">
                            {r.date}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
