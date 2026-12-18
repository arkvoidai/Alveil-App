import {
  DEFAULT_DRIFT_THRESHOLDS,
  WORKFLOW_SCHEMA_VERSION,
  type WorkflowDefinition,
} from '../types';

const DEFAULT_KEY_NORM = {
  trimSpaces: true,
  collapseSpaces: true,
  ignoreCapitals: true,
  removeLeadingZeros: false,
  standardizeNumbers: {
    enabled: false,
    thousandsSeparator: ',',
    decimalSeparator: '.',
  },
  standardizeDates: {
    enabled: false,
    sourceFormat: 'auto-strict',
  },
};

export interface WorkflowTemplateEntry {
  readonly workflow: WorkflowDefinition;
  readonly audience: string;
  readonly category: 'Finance' | 'Commerce' | 'Operations' | 'Procurement';
  readonly outcomeLabel: string;
}

export const BANK_VS_INVOICES_TEMPLATE: WorkflowDefinition = {
  schemaVersion: WORKFLOW_SCHEMA_VERSION,
  id: 'tpl_bank_vs_invoices',
  templateId: 'bank-vs-invoices',
  name: 'Bank statement vs invoices',
  description:
    'Trims invoice references, standardizes bank settlement amounts, reconciles both files with a ±$0.05 tolerance, and highlights rows requiring review.',
  createdAt: 1740000000000,
  updatedAt: 1740000000000,
  tags: ['finance', 'reconciliation', 'monthly'],
  inputSlots: [
    {
      slotId: 'invoices',
      label: 'Sales Invoices Export',
      description: 'AR invoice ledger exported from billing or accounting software.',
      expectedColumns: [
        { name: 'Invoice ID', inferredType: 'identifier', required: true },
        { name: 'Client', inferredType: 'string', required: false },
        { name: 'Date Issued', inferredType: 'date', required: false },
        { name: 'Total', inferredType: 'currency', required: true },
      ],
    },
    {
      slotId: 'bank_statement',
      label: 'Bank Statement CSV',
      description: 'Monthly cleared bank deposits / transactions export.',
      expectedColumns: [
        { name: 'Reference', inferredType: 'identifier', required: true },
        { name: 'Counterparty', inferredType: 'string', required: false },
        { name: 'Posted Date', inferredType: 'date', required: false },
        { name: 'Amount', inferredType: 'currency', required: true },
      ],
    },
  ],
  steps: [
    {
      id: 'step_1',
      operationId: 'prepare.trim',
      label: 'Trim whitespace on Invoice IDs',
      inputs: { dataset: { kind: 'input-slot', slotId: 'invoices' } },
      config: { targetColumnIds: ['Invoice ID'], mode: 'both' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_2',
      operationId: 'prepare.trim',
      label: 'Trim whitespace on Bank References',
      inputs: { dataset: { kind: 'input-slot', slotId: 'bank_statement' } },
      config: { targetColumnIds: ['Reference'], mode: 'both' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_3',
      operationId: 'prepare.standardize-number',
      label: 'Standardize Bank Amount numbers',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_2', outputSlot: 'dataset' } },
      config: {
        targetColumnIds: ['Amount'],
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: true,
        outputMode: 'number',
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_4',
      operationId: 'reconcile.match',
      label: 'Reconcile Invoice ID vs Reference (±$0.05)',
      inputs: {
        left: { kind: 'step-output', stepId: 'step_1', outputSlot: 'dataset' },
        right: { kind: 'step-output', stepId: 'step_3', outputSlot: 'dataset' },
      },
      config: {
        config: {
          leftDataset: {
            datasetId: 'invoices',
            filename: 'invoices.csv',
            sheetName: null,
            rowCount: 0,
            usedCleanedDataset: true,
            cleaningStepSummaries: [],
          },
          rightDataset: {
            datasetId: 'bank_statement',
            filename: 'bank.csv',
            sheetName: null,
            rowCount: 0,
            usedCleanedDataset: true,
            cleaningStepSummaries: [],
          },
          mappings: [],
          keyParts: [
            {
              id: 'kp_1',
              mappingId: 'm_1',
              leftColumnId: 'Invoice ID',
              rightColumnId: 'Reference',
              leftColumnName: 'Invoice ID',
              rightColumnName: 'Reference',
              normalisation: { ...DEFAULT_KEY_NORM, removeLeadingZeros: true },
            },
          ],
          comparisons: [
            {
              id: 'cmp_amt',
              mappingId: 'm_amt',
              leftColumnId: 'Total',
              rightColumnId: 'Amount',
              leftColumnName: 'Total',
              rightColumnName: 'Amount',
              rule: 'number-tolerance',
              toleranceKind: 'absolute',
              toleranceValue: 0.05,
              thousandsSeparator: ',',
              decimalSeparator: '.',
              stripCurrency: true,
              dateSourceFormat: 'auto-strict',
            },
          ],
        },
      },
      outputs: {
        matched: 'matched',
        differs: 'differs',
        onlyA: 'onlyA',
        onlyB: 'onlyB',
        duplicates: 'duplicates',
        ambiguous: 'ambiguous',
        missingKey: 'missingKey',
      },
    },
  ],
  driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
};

export const MARKETPLACE_SETTLEMENT_TEMPLATE: WorkflowDefinition = {
  schemaVersion: WORKFLOW_SCHEMA_VERSION,
  id: 'tpl_marketplace_settlement',
  templateId: 'marketplace-settlement',
  name: 'Marketplace settlement vs orders',
  description:
    'Joins store orders with marketplace payout settlements on Order ID and calculates exact net payout variance across amounts, platform fees, and refunds.',
  createdAt: 1740000000000,
  updatedAt: 1740000000000,
  tags: ['ecommerce', 'payouts', 'variance'],
  inputSlots: [
    {
      slotId: 'orders',
      label: 'Store Orders Export',
      expectedColumns: [
        { name: 'Order ID', inferredType: 'identifier', required: true },
        { name: 'Order Total', inferredType: 'currency', required: true },
        { name: 'Fee', inferredType: 'currency', required: false },
        { name: 'Refund Amount', inferredType: 'currency', required: false },
      ],
    },
    {
      slotId: 'settlement',
      label: 'Marketplace Payout Settlement',
      expectedColumns: [
        { name: 'Order ID', inferredType: 'identifier', required: true },
        { name: 'Settled Amount', inferredType: 'currency', required: true },
        { name: 'Platform Fee', inferredType: 'currency', required: false },
        { name: 'Refunded', inferredType: 'currency', required: false },
      ],
    },
  ],
  steps: [
    {
      id: 'step_1',
      operationId: 'prepare.trim',
      label: 'Trim Order IDs in Orders',
      inputs: { dataset: { kind: 'input-slot', slotId: 'orders' } },
      config: { targetColumnIds: ['Order ID'], mode: 'both' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_2',
      operationId: 'prepare.trim',
      label: 'Trim Order IDs in Settlement',
      inputs: { dataset: { kind: 'input-slot', slotId: 'settlement' } },
      config: { targetColumnIds: ['Order ID'], mode: 'both' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_3',
      operationId: 'combine.join',
      label: 'Left join Orders with Settlement by Order ID',
      inputs: {
        left: { kind: 'step-output', stepId: 'step_1', outputSlot: 'dataset' },
        right: { kind: 'step-output', stepId: 'step_2', outputSlot: 'dataset' },
      },
      config: {
        joinType: 'left',
        keyPairs: [
          {
            leftColumnId: 'Order ID',
            rightColumnId: 'Order ID',
            normalisation: DEFAULT_KEY_NORM,
          },
        ],
        duplicatePolicy: 'flag-duplicates',
        explosionThresholdFactor: 3,
        confirmedExplosion: false,
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_4',
      operationId: 'transform.compute',
      label: 'Calculate Payout Variance',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_3', outputSlot: 'dataset' } },
      config: {
        targetColumnName: 'Payout Variance',
        expression: 'ROUND([Order Total] - COALESCE([Settled Amount], 0) - COALESCE([Platform Fee], 0) - COALESCE([Refunded], 0), 2)',
        replaceIfExists: true,
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_5',
      operationId: 'transform.sort',
      label: 'Sort highest payout variances first',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_4', outputSlot: 'dataset' } },
      config: {
        keys: [
          {
            columnId: 'Payout Variance',
            direction: 'desc',
            mode: 'numeric',
            nullsPosition: 'last',
          },
        ],
      },
      outputs: { dataset: 'dataset' },
    },
  ],
  driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
};

export const CONTACT_DEDUP_TEMPLATE: WorkflowDefinition = {
  schemaVersion: WORKFLOW_SCHEMA_VERSION,
  id: 'tpl_contact_dedup',
  templateId: 'contact-dedup',
  name: 'Contact list de-duplication',
  description:
    'Normalizes whitespace and email casing, removes duplicate contact rows cleanly by Email while preserving lineage, and sorts alphabetically.',
  createdAt: 1740000000000,
  updatedAt: 1740000000000,
  tags: ['crm', 'contacts', 'cleaning'],
  inputSlots: [
    {
      slotId: 'contacts',
      label: 'Contacts Spreadsheet',
      expectedColumns: [
        { name: 'Email', inferredType: 'email', required: true },
        { name: 'Full Name', inferredType: 'string', required: false },
        { name: 'Company', inferredType: 'string', required: false },
        { name: 'Phone', inferredType: 'string', required: false },
      ],
    },
  ],
  steps: [
    {
      id: 'step_1',
      operationId: 'prepare.trim',
      label: 'Trim spaces across contact fields',
      inputs: { dataset: { kind: 'input-slot', slotId: 'contacts' } },
      config: { targetColumnIds: ['Email', 'Full Name', 'Company'], mode: 'both' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_2',
      operationId: 'prepare.change-case',
      label: 'Lowercase Email addresses',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_1', outputSlot: 'dataset' } },
      config: { targetColumnIds: ['Email'], mode: 'lower' },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_3',
      operationId: 'prepare.deduplicate',
      label: 'Deduplicate contacts by normalized Email',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_2', outputSlot: 'dataset' } },
      config: {
        targetColumnIds: ['Email'],
        scope: 'selected-columns',
        resolution: 'keep-first',
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_4',
      operationId: 'transform.sort',
      label: 'Sort contacts by Company and Full Name',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_3', outputSlot: 'dataset' } },
      config: {
        keys: [
          { columnId: 'Company', direction: 'asc', mode: 'text', nullsPosition: 'last' },
          { columnId: 'Full Name', direction: 'asc', mode: 'text', nullsPosition: 'last' },
        ],
      },
      outputs: { dataset: 'dataset' },
    },
  ],
  driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
};

export const SUPPLIER_PRICE_DIFF_TEMPLATE: WorkflowDefinition = {
  schemaVersion: WORKFLOW_SCHEMA_VERSION,
  id: 'tpl_supplier_price_diff',
  templateId: 'supplier-price-diff',
  name: 'Supplier price-list change detection',
  description:
    'Full-joins last month and this month supplier price catalogs by SKU, calculates exact unit price deltas, and filters down to changed, added, or discontinued SKUs.',
  createdAt: 1740000000000,
  updatedAt: 1740000000000,
  tags: ['procurement', 'pricing', 'catalog'],
  inputSlots: [
    {
      slotId: 'previous_prices',
      label: 'Previous Price List',
      expectedColumns: [
        { name: 'SKU', inferredType: 'identifier', required: true },
        { name: 'Product Name', inferredType: 'string', required: false },
        { name: 'Unit Price', inferredType: 'currency', required: true },
      ],
    },
    {
      slotId: 'current_prices',
      label: 'New Supplier Price List',
      expectedColumns: [
        { name: 'SKU', inferredType: 'identifier', required: true },
        { name: 'Product Name', inferredType: 'string', required: false },
        { name: 'Unit Price', inferredType: 'currency', required: true },
      ],
    },
  ],
  steps: [
    {
      id: 'step_1',
      operationId: 'combine.join',
      label: 'Full outer join previous & current catalogs by SKU',
      inputs: {
        left: { kind: 'input-slot', slotId: 'previous_prices' },
        right: { kind: 'input-slot', slotId: 'current_prices' },
      },
      config: {
        joinType: 'full',
        keyPairs: [
          {
            leftColumnId: 'SKU',
            rightColumnId: 'SKU',
            normalisation: DEFAULT_KEY_NORM,
          },
        ],
        duplicatePolicy: 'flag-duplicates',
        explosionThresholdFactor: 3,
        confirmedExplosion: false,
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_2',
      operationId: 'transform.compute',
      label: 'Compute exact Unit Price Delta',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_1', outputSlot: 'dataset' } },
      config: {
        targetColumnName: 'Price Delta',
        expression: 'IF(ISBLANK([Unit Price]) OR ISBLANK([Unit Price (B)]), NULL, ROUND([Unit Price (B)] - [Unit Price], 4))',
        replaceIfExists: true,
      },
      outputs: { dataset: 'dataset' },
    },
    {
      id: 'step_3',
      operationId: 'transform.filter',
      label: 'Keep only changed, added, or removed SKUs',
      inputs: { dataset: { kind: 'step-output', stepId: 'step_2', outputSlot: 'dataset' } },
      config: {
        root: {
          kind: 'group',
          combinator: 'OR',
          children: [
            { kind: 'condition', columnId: 'Price Delta', operator: 'not-equals', value: '0' },
            { kind: 'condition', columnId: 'Unit Price', operator: 'is-blank' },
            { kind: 'condition', columnId: 'Unit Price (B)', operator: 'is-blank' },
          ],
        },
      },
      outputs: { dataset: 'dataset' },
    },
  ],
  driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
};

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplateEntry[] = [
  {
    workflow: BANK_VS_INVOICES_TEMPLATE,
    audience: 'Finance & bookkeeping',
    category: 'Finance',
    outcomeLabel: '4 steps · Tolerance ±$0.05',
  },
  {
    workflow: MARKETPLACE_SETTLEMENT_TEMPLATE,
    audience: 'E-commerce & payout ops',
    category: 'Commerce',
    outcomeLabel: '5 steps · Orders vs Payouts',
  },
  {
    workflow: CONTACT_DEDUP_TEMPLATE,
    audience: 'CRM & vendor lists',
    category: 'Operations',
    outcomeLabel: '4 steps · Email normalization',
  },
  {
    workflow: SUPPLIER_PRICE_DIFF_TEMPLATE,
    audience: 'Procurement & purchasing',
    category: 'Procurement',
    outcomeLabel: '3 steps · SKU delta filter',
  },
];
