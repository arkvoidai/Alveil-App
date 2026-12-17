import type { Cell, Column, ColumnId, Dataset, DatasetId, ImportWarning } from '../types';
import {
  createColumnarDataset,
  type ColumnarDataset,
  type ColumnStorage,
} from './types';
import { inferColumnTypeFromValues } from './warnings';

/**
 * Deterministic Mulberry32 PRNG so sample datasets are reproducible across sessions & tests.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VENDORS = [
  'Northwind Supply Co.',
  'Alder Logistics LLC',
  'Cairn Packaging Group',
  'Meridian Cloud Services',
  'Bramble Freight Partners',
  'Harborline Industrial',
  'Kestrel Precision Mfg',
  'Redwood Analytics Corp',
  'Vanguard Office Systems',
  'Solstice Energy Ltd',
];

const CATEGORIES = [
  'Logistics',
  'Cloud Hosting',
  'Materials',
  'Maintenance',
  'Advisory',
  'Packaging',
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDateVariant(year: number, month: number, day: number, style: number): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  if (style === 0) {
    return `${year}-${mm}-${dd}`;
  }
  if (style === 1) {
    return `${mm}/${dd}/${year}`;
  }
  if (style === 2) {
    return `${dd}-${mm}-${year}`;
  }
  const monName = MONTHS[month - 1] ?? 'Jan';
  return `${monName} ${dd}, ${year}`;
}

function buildDatasetFromColumns(params: {
  datasetId: DatasetId;
  sourceFilename: string;
  format: 'xlsx' | 'csv';
  sheetName: string | null;
  headers: string[];
  rows: Cell[][];
  displayTextRows?: (string | undefined)[][];
  formulaRows?: (string | undefined)[][];
  delimiter?: string;
  encoding?: string;
  warnings: ImportWarning[];
}): ColumnarDataset {
  const {
    datasetId,
    sourceFilename,
    format,
    sheetName,
    headers,
    rows,
    displayTextRows,
    formulaRows,
    delimiter,
    encoding,
    warnings,
  } = params;

  const rowCount = rows.length;
  const columns: Column[] = [];
  const storage: Record<ColumnId, ColumnStorage> = {} as Record<ColumnId, ColumnStorage>;

  for (let c = 0; c < headers.length; c += 1) {
    const colId = `${datasetId}-col-${c}` as ColumnId;
    const rawCol = rows.map((r) => r[c] ?? null);
    const dispCol = displayTextRows
      ? rows.map((_, idx) => displayTextRows[idx]?.[c])
      : undefined;
    const formCol = formulaRows
      ? rows.map((_, idx) => formulaRows[idx]?.[c])
      : undefined;

    storage[colId] = {
      columnId: colId,
      raw: rawCol,
      displayText: dispCol,
      formula: formCol,
    };

    const inferred = inferColumnTypeFromValues(rawCol);
    const nullCount = rawCol.reduce<number>(
      (acc, val) =>
        val === null || (typeof val === 'string' && val.trim().length === 0)
          ? acc + 1
          : acc,
      0,
    );

    columns.push({
      id: colId,
      originalName: headers[c] ?? `Column_${c + 1}`,
      displayName: headers[c] ?? `Column_${c + 1}`,
      position: c,
      inferredType: inferred.inferredType,
      confirmedType: null,
      nullCount,
      sampleValues: rawCol
        .filter((v) => v !== null)
        .slice(0, 5)
        .map((v) => ({ raw: v })),
    });
  }

  const meta: Dataset = {
    id: datasetId,
    sourceFilename,
    format,
    sheetName,
    columns,
    rowCount,
    createdAt: Date.now(),
    warnings,
    provenance: {
      byteSize: rowCount * 96,
      delimiter,
      encoding,
      importedVia: 'sample',
    },
  };

  return createColumnarDataset(meta, columns, storage);
}

/**
 * Generates two deterministic ~300-row sample datasets containing real reconciliation edge cases:
 * - Leading-zero invoice & account IDs
 * - Reordered rows across files
 * - Mixed date formats
 * - Case and leading/trailing whitespace differences
 * - Duplicate invoice numbers & missing keys
 * - Exact matches, small/large amount mismatches, and one-sided records
 */
export function generateSampleDatasets(): {
  invoices: ColumnarDataset;
  bankExport: ColumnarDataset;
} {
  const rng = createSeededRng(20260401);

  const invoiceHeaders = [
    'Invoice ID',
    'Account Code',
    'Vendor Name',
    'Issue Date',
    'Net Amount',
    'Tax Amount',
    'Total Due',
    'Category',
    'Status',
  ];

  const invoiceRows: Cell[][] = [];
  const invoiceDisplayRows: (string | undefined)[][] = [];
  const invoiceFormulaRows: (string | undefined)[][] = [];

  interface BaseRecord {
    invoiceId: string;
    accountCode: string;
    vendor: string;
    year: number;
    month: number;
    day: number;
    net: number;
    tax: number;
    total: number;
    category: string;
  }

  const sharedRecords: BaseRecord[] = [];

  // Create 280 base records + 20 invoice-only/duplicate/missing-key edge records = 300 rows
  for (let i = 0; i < 292; i += 1) {
    const seq = i + 1;
    // Preserve leading zeros explicitly on small sequence numbers and account codes
    const invoiceId =
      i < 45
        ? `00${String(100 + seq).slice(-3)}`
        : `INV-${String(1000 + seq)}`;
    const accountCode = `00${String((seq % 89) + 10)}`;
    const vendor = VENDORS[Math.floor(rng() * VENDORS.length)] ?? VENDORS[0]!;
    const category = CATEGORIES[Math.floor(rng() * CATEGORIES.length)] ?? CATEGORIES[0]!;
    const month = (seq % 12) + 1;
    const day = ((seq * 7) % 28) + 1;
    const year = 2025;
    const net = Math.round((180 + rng() * 4800) * 100) / 100;
    const tax = Math.round(net * 0.0825 * 100) / 100;
    const total = Math.round((net + tax) * 100) / 100;

    // Deliberately inject edge cases at deterministic indices
    let rowInvoiceId: Cell = invoiceId;
    let rowVendor: Cell = vendor;
    let dateStyle = i % 7 === 0 ? 1 : i % 11 === 0 ? 2 : 0;
    if (i === 14 || i === 128 || i === 241) {
      rowInvoiceId = null; // Missing key
    } else if (i === 33) {
      rowInvoiceId = '00105'; // Duplicate of i=4
    } else if (i === 177) {
      rowInvoiceId = 'INV-1048'; // Duplicate of i=47
    }

    if (i % 9 === 0) {
      rowVendor = `  ${vendor} `; // Leading/trailing whitespace
    } else if (i % 13 === 0) {
      rowVendor = vendor.toUpperCase();
    }

    const rowNum = i + 2;
    const issueDate = formatDateVariant(year, month, day, dateStyle);
    const status = i < 240 ? 'Posted' : 'Pending';

    invoiceRows.push([
      rowInvoiceId,
      accountCode,
      rowVendor,
      issueDate,
      net,
      tax,
      total,
      category,
      status,
    ]);

    invoiceDisplayRows.push([
      undefined,
      undefined,
      undefined,
      undefined,
      `$${net.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `$${tax.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `$${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      undefined,
      undefined,
    ]);

    invoiceFormulaRows.push([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      `=ROUND(E${rowNum}*0.0825,2)`,
      `=E${rowNum}+F${rowNum}`,
      undefined,
      undefined,
    ]);

    if (i < 274 && rowInvoiceId !== null) {
      sharedRecords.push({
        invoiceId: String(rowInvoiceId),
        accountCode,
        vendor,
        year,
        month,
        day,
        net,
        tax,
        total,
        category,
      });
    }
  }

  // Add 8 extra trailing records only in invoices to reach exact 300 rows
  for (let k = 0; k < 8; k += 1) {
    const seq = 900 + k;
    const net = Math.round((320 + rng() * 1400) * 100) / 100;
    const tax = Math.round(net * 0.0825 * 100) / 100;
    const total = Math.round((net + tax) * 100) / 100;
    const rowNum = 293 + k + 1;
    invoiceRows.push([
      `INV-0${seq}`,
      `00${70 + k}`,
      VENDORS[k % VENDORS.length]!,
      formatDateVariant(2025, 11, 10 + k, 0),
      net,
      tax,
      total,
      CATEGORIES[k % CATEGORIES.length]!,
      'Awaiting Bank Clear',
    ]);
    invoiceDisplayRows.push([
      undefined,
      undefined,
      undefined,
      undefined,
      `$${net.toFixed(2)}`,
      `$${tax.toFixed(2)}`,
      `$${total.toFixed(2)}`,
      undefined,
      undefined,
    ]);
    invoiceFormulaRows.push([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      `=ROUND(E${rowNum}*0.0825,2)`,
      `=E${rowNum}+F${rowNum}`,
      undefined,
      undefined,
    ]);
  }

  // Build bank_export_sample.csv-like (~298 rows, reordered, mixed format quirks)
  const bankHeaders = [
    'Reference Number',
    'Acct',
    'Counterparty',
    'Settlement Date',
    'Settled Amount',
    'Bank Memo',
  ];

  interface BankTempRow {
    cells: Cell[];
  }

  const bankEntries: BankTempRow[] = [];

  sharedRecords.forEach((rec, idx) => {
    let settled = rec.total;
    if (idx % 16 === 0) {
      // Bank fee / FX penny difference
      settled = Math.round((rec.total - (idx % 32 === 0 ? 15.0 : 0.42)) * 100) / 100;
    }

    const counterparty =
      idx % 5 === 0
        ? rec.vendor.toLowerCase()
        : idx % 8 === 0
          ? ` ${rec.vendor}  `
          : rec.vendor;

    const refValue = idx % 19 === 0 ? ` ${rec.invoiceId} ` : rec.invoiceId;
    const dateStyle = idx % 3 === 0 ? 1 : idx % 5 === 0 ? 3 : 0;

    bankEntries.push({
      cells: [
        refValue,
        rec.accountCode,
        counterparty,
        formatDateVariant(rec.year, rec.month, rec.day, dateStyle),
        settled.toFixed(2),
        `ACH SETTLEMENT ${rec.category.toUpperCase()}`,
      ],
    });
  });

  // Add duplicate bank settlement + missing key + 22 bank-only items (fees, unallocated wires)
  bankEntries.push({
    cells: [
      '00101',
      '0011',
      VENDORS[0]!,
      '2025-02-08',
      sharedRecords[0]?.total.toFixed(2) ?? '240.00',
      'DUPLICATE ACH CLEARING',
    ],
  });
  bankEntries.push({
    cells: [null, '0042', 'Unmatched Wire Transfer', '11/19/2025', '1250.00', 'NO INVOICE REF'],
  });

  for (let b = 0; b < 22; b += 1) {
    const amt = Math.round((25 + rng() * 980) * 100) / 100;
    bankEntries.push({
      cells: [
        `BNK-${7400 + b}`,
        `00${20 + b}`,
        b % 3 === 0 ? 'Bank Service Fee' : VENDORS[(b + 3) % VENDORS.length]!,
        formatDateVariant(2025, (b % 12) + 1, (b % 27) + 1, b % 2),
        amt.toFixed(2),
        b % 3 === 0 ? 'MONTHLY TREASURY FEE' : 'UNMATCHED BANK ENTRY',
      ],
    });
  }

  // Deterministic Fisher-Yates shuffle on bank rows so ordering differs from invoices
  for (let i = bankEntries.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = bankEntries[i]!;
    bankEntries[i] = bankEntries[j]!;
    bankEntries[j] = tmp;
  }

  const bankRows = bankEntries.map((e) => e.cells);

  const invoices = buildDatasetFromColumns({
    datasetId: 'sample-invoices' as DatasetId,
    sourceFilename: 'invoices_sample.xlsx-like',
    format: 'xlsx',
    sheetName: 'Q4 Invoices',
    headers: invoiceHeaders,
    rows: invoiceRows,
    displayTextRows: invoiceDisplayRows,
    formulaRows: invoiceFormulaRows,
    warnings: [
      {
        id: 'sample-label-invoices',
        code: 'FORMULA_CACHED_VALUE',
        message:
          'Illustrative sample data — synthetic 300-row ledger with formulas, leading-zero IDs, duplicates, and missing keys.',
      },
    ],
  });

  const bankExport = buildDatasetFromColumns({
    datasetId: 'sample-bank-export' as DatasetId,
    sourceFilename: 'bank_export_sample.csv-like',
    format: 'csv',
    sheetName: null,
    headers: bankHeaders,
    rows: bankRows,
    delimiter: ',',
    encoding: 'UTF-8',
    warnings: [
      {
        id: 'sample-label-bank',
        code: 'JAGGED_ROWS',
        message:
          'Illustrative sample data — synthetic reordered bank export with mixed date formats, whitespace drift, and unmatched wires.',
      },
    ],
  });

  return { invoices, bankExport };
}
