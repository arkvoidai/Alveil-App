import type { ResultCategory } from '../ui/Badge';

export type MatchByMode = 'invoice' | 'invoice-amount' | 'customer-date';

export interface SampleRow {
  rowId: string;
  invoice: string;
  customer: string;
  date: string;
  amount: number;
}

export interface DemoMatchResultRow {
  id: string;
  category: ResultCategory;
  categoryLabel: string;
  hatchClass: string;
  invoiceDisplay: string;
  customerDisplay: string;
  dateDisplay: string;
  fileAAmount: string;
  fileBAmount: string;
  note: string;
}

export interface DemoMatchSummary {
  match: number;
  differs: number;
  onlyA: number;
  onlyB: number;
  duplicate: number;
  missingKey: number;
}

// File A: 10 realistic invoice ledger rows
export const SAMPLE_FILE_A: SampleRow[] = [
  {
    rowId: 'a1',
    invoice: 'INV-1001',
    customer: 'Northwind Freight',
    date: '2026-03-01',
    amount: 1420.0,
  },
  {
    rowId: 'a2',
    invoice: 'INV-1002',
    customer: 'Harbor Logistics',
    date: '2026-03-02',
    amount: 890.0,
  },
  {
    rowId: 'a3',
    invoice: '00417',
    customer: 'Cedar Supply Co',
    date: '2026-03-03',
    amount: 640.0,
  },
  {
    rowId: 'a4',
    invoice: 'INV-1004',
    customer: 'Beacon Retail',
    date: '2026-03-04',
    amount: 1150.0,
  },
  {
    rowId: 'a5',
    invoice: 'inv-1005 ',
    customer: 'acme CORP ',
    date: '2026-03-05',
    amount: 2180.0,
  },
  {
    rowId: 'a6',
    invoice: 'INV-1006',
    customer: 'Pacific Paper',
    date: '2026-03-06',
    amount: 760.0,
  },
  {
    rowId: 'a7',
    invoice: 'INV-1007',
    customer: 'Ridgeway Parts',
    date: '2026-03-07',
    amount: 530.0,
  },
  {
    rowId: 'a8',
    invoice: 'INV-1008',
    customer: 'Atlas Cold Storage',
    date: '2026-03-08',
    amount: 920.0,
  },
  {
    rowId: 'a9',
    invoice: '',
    customer: 'Unassigned Draft',
    date: '2026-03-09',
    amount: 310.0,
  },
  {
    rowId: 'a10',
    invoice: 'INV-1010',
    customer: 'Metro Printworks',
    date: '2026-03-10',
    amount: 1640.0,
  },
];

// File B: 10 realistic bank / payout export rows
export const SAMPLE_FILE_B: SampleRow[] = [
  {
    rowId: 'b1',
    invoice: 'INV-1001',
    customer: 'Northwind Freight',
    date: '2026-03-01',
    amount: 1420.0,
  },
  {
    rowId: 'b2',
    invoice: 'INV-1002',
    customer: 'Harbor Logistics',
    date: '2026-03-02',
    amount: 845.0,
  },
  {
    rowId: 'b3',
    invoice: '00417',
    customer: 'Cedar Supply Co',
    date: '2026-03-03',
    amount: 640.0,
  },
  {
    rowId: 'b4',
    invoice: 'INV-1004',
    customer: 'Beacon Retail',
    date: '2026-03-04',
    amount: 1150.0,
  },
  {
    rowId: 'b5',
    invoice: 'INV-1004',
    customer: 'Beacon Retail',
    date: '2026-03-04',
    amount: 1150.0,
  },
  {
    rowId: 'b6',
    invoice: 'INV-1005',
    customer: 'Acme Corp',
    date: '2026-03-05',
    amount: 2180.0,
  },
  {
    rowId: 'b7',
    invoice: 'INV-1006',
    customer: 'Pacific Paper',
    date: '2026-03-06',
    amount: 760.0,
  },
  {
    rowId: 'b8',
    invoice: 'INV-1007',
    customer: 'Ridgeway Parts',
    date: '2026-03-07',
    amount: 530.0,
  },
  {
    rowId: 'b9',
    invoice: 'INV-1009',
    customer: 'Summit Couriers',
    date: '2026-03-08',
    amount: 475.0,
  },
  {
    rowId: 'b10',
    invoice: 'INV-1010',
    customer: 'Metro Printworks',
    date: '2026-03-10',
    amount: 1640.0,
  },
];

function formatMoney(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeToken(raw: string, ignoreCaseAndSpaces: boolean): string {
  if (!ignoreCaseAndSpaces) {
    return raw;
  }
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildKey(
  row: SampleRow,
  mode: MatchByMode,
  ignoreCaseAndSpaces: boolean,
): string | null {
  if (mode === 'invoice') {
    const inv = normalizeToken(row.invoice, ignoreCaseAndSpaces);
    return inv.trim().length === 0 ? null : `inv:${inv}`;
  }
  if (mode === 'invoice-amount') {
    const inv = normalizeToken(row.invoice, ignoreCaseAndSpaces);
    if (inv.trim().length === 0) {
      return null;
    }
    return `inv-amt:${inv}|${row.amount.toFixed(2)}`;
  }
  const cust = normalizeToken(row.customer, ignoreCaseAndSpaces);
  if (cust.trim().length === 0 || row.date.trim().length === 0) {
    return null;
  }
  return `cust-date:${cust}|${row.date}`;
}

const HATCH_BY_CATEGORY: Record<ResultCategory, string> = {
  match: 'hatch-dark-match',
  differs: 'hatch-dark-differs',
  'only-in-A': 'hatch-dark-only-a',
  'only-in-B': 'hatch-dark-only-b',
  duplicate: 'hatch-dark-duplicate',
  ambiguous: 'hatch-dark-missing-key',
  'missing-key': 'hatch-dark-missing-key',
};

const LABEL_BY_CATEGORY: Record<ResultCategory, string> = {
  match: 'Match',
  differs: 'Differs',
  'only-in-A': 'Only in A',
  'only-in-B': 'Only in B',
  duplicate: 'Duplicate',
  ambiguous: 'Ambiguous',
  'missing-key': 'Missing ID',
};

export function runDeterministicDemoMatch(
  mode: MatchByMode,
  ignoreCaseAndSpaces: boolean,
): { rows: DemoMatchResultRow[]; summary: DemoMatchSummary } {
  const results: DemoMatchResultRow[] = [];
  const groupsA = new Map<string, SampleRow[]>();
  const groupsB = new Map<string, SampleRow[]>();
  const keyOrder: string[] = [];

  const registerKey = (key: string) => {
    if (!keyOrder.includes(key)) {
      keyOrder.push(key);
    }
  };

  for (const row of SAMPLE_FILE_A) {
    const key = buildKey(row, mode, ignoreCaseAndSpaces);
    if (key === null) {
      results.push({
        id: `missing-${row.rowId}`,
        category: 'missing-key',
        categoryLabel: LABEL_BY_CATEGORY['missing-key'],
        hatchClass: HATCH_BY_CATEGORY['missing-key'],
        invoiceDisplay: '(blank)',
        customerDisplay: row.customer,
        dateDisplay: row.date,
        fileAAmount: formatMoney(row.amount),
        fileBAmount: '—',
        note: 'Empty ID in File A — flagged, never guessed',
      });
      continue;
    }
    registerKey(key);
    const list = groupsA.get(key) ?? [];
    list.push(row);
    groupsA.set(key, list);
  }

  for (const row of SAMPLE_FILE_B) {
    const key = buildKey(row, mode, ignoreCaseAndSpaces);
    if (key === null) {
      results.push({
        id: `missing-${row.rowId}`,
        category: 'missing-key',
        categoryLabel: LABEL_BY_CATEGORY['missing-key'],
        hatchClass: HATCH_BY_CATEGORY['missing-key'],
        invoiceDisplay: '(blank)',
        customerDisplay: row.customer,
        dateDisplay: row.date,
        fileAAmount: '—',
        fileBAmount: formatMoney(row.amount),
        note: 'Empty ID in File B — flagged, never guessed',
      });
      continue;
    }
    registerKey(key);
    const list = groupsB.get(key) ?? [];
    list.push(row);
    groupsB.set(key, list);
  }

  for (const key of keyOrder) {
    const listA = groupsA.get(key) ?? [];
    const listB = groupsB.get(key) ?? [];

    if (listA.length > 1 || listB.length > 1) {
      const ref = listA[0] ?? listB[0];
      results.push({
        id: `dup-${key}`,
        category: 'duplicate',
        categoryLabel: LABEL_BY_CATEGORY.duplicate,
        hatchClass: HATCH_BY_CATEGORY.duplicate,
        invoiceDisplay: ref.invoice.trim() || '(blank)',
        customerDisplay: ref.customer.trim(),
        dateDisplay: ref.date,
        fileAAmount:
          listA.length > 0
            ? `${formatMoney(listA[0].amount)}${listA.length > 1 ? ` (${listA.length}x)` : ''}`
            : '—',
        fileBAmount:
          listB.length > 0
            ? `${formatMoney(listB[0].amount)}${listB.length > 1 ? ` (${listB.length}x)` : ''}`
            : '—',
        note: 'Duplicate key in File B — halted for review',
      });
      continue;
    }

    if (listA.length === 1 && listB.length === 0) {
      const a = listA[0];
      results.push({
        id: `a-${a.rowId}`,
        category: 'only-in-A',
        categoryLabel: LABEL_BY_CATEGORY['only-in-A'],
        hatchClass: HATCH_BY_CATEGORY['only-in-A'],
        invoiceDisplay: a.invoice,
        customerDisplay: a.customer,
        dateDisplay: a.date,
        fileAAmount: formatMoney(a.amount),
        fileBAmount: '—',
        note: 'Present only in File A',
      });
      continue;
    }

    if (listA.length === 0 && listB.length === 1) {
      const b = listB[0];
      results.push({
        id: `b-${b.rowId}`,
        category: 'only-in-B',
        categoryLabel: LABEL_BY_CATEGORY['only-in-B'],
        hatchClass: HATCH_BY_CATEGORY['only-in-B'],
        invoiceDisplay: b.invoice,
        customerDisplay: b.customer,
        dateDisplay: b.date,
        fileAAmount: '—',
        fileBAmount: formatMoney(b.amount),
        note: 'Present only in File B',
      });
      continue;
    }

    const a = listA[0];
    const b = listB[0];
    const amountDiffers = Math.abs(a.amount - b.amount) > 0.005;
    const cat: ResultCategory = amountDiffers ? 'differs' : 'match';
    const note =
      cat === 'differs'
        ? `Amount differs by ${formatMoney(Math.abs(a.amount - b.amount))}`
        : a.invoice === '00417'
          ? 'Leading zeros preserved as text'
          : ignoreCaseAndSpaces && a.invoice !== b.invoice
            ? 'Matched after spacing & case normalisation'
            : 'Exact field match';

    results.push({
      id: `pair-${a.rowId}-${b.rowId}`,
      category: cat,
      categoryLabel: LABEL_BY_CATEGORY[cat],
      hatchClass: HATCH_BY_CATEGORY[cat],
      invoiceDisplay: b.invoice,
      customerDisplay: b.customer,
      dateDisplay: a.date,
      fileAAmount: formatMoney(a.amount),
      fileBAmount: formatMoney(b.amount),
      note,
    });
  }

  // Keep missing-ID rows ordered naturally at the end
  results.sort((x, y) => {
    const rank = (r: DemoMatchResultRow) =>
      r.category === 'missing-key' ? 1 : 0;
    return rank(x) - rank(y);
  });

  const summary: DemoMatchSummary = {
    match: results.filter((r) => r.category === 'match').length,
    differs: results.filter((r) => r.category === 'differs').length,
    onlyA: results.filter((r) => r.category === 'only-in-A').length,
    onlyB: results.filter((r) => r.category === 'only-in-B').length,
    duplicate: results.filter((r) => r.category === 'duplicate').length,
    missingKey: results.filter((r) => r.category === 'missing-key').length,
  };

  return { rows: results, summary };
}
