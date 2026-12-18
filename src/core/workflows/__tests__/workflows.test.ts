import { describe, expect, it } from 'vitest';
import {
  buildRootDatasetVersion,
  type DatasetVersion,
} from '../../model/DatasetVersion';
import { createDeterministicIdGenerator } from '../../model/id';
import type { CoreCell } from '../../model/types';
import { CoreExecutor } from '../../engine/Executor';
import { defaultRegistry } from '../../operations/registry';
import {
  canDeleteWorkflowStep,
  deleteWorkflowStepSafely,
  reorderWorkflowStep,
  validateWorkflowDag,
} from '../dag';
import { buildWorkflowFromLedger } from '../ledgerExtractor';
import { computeWorkflowDrift, dryRunWorkflow, runWorkflow } from '../runner';
import { checkWorkflowSchemaContract } from '../schemaContract';
import {
  BANK_VS_INVOICES_TEMPLATE,
  CONTACT_DEDUP_TEMPLATE,
  MARKETPLACE_SETTLEMENT_TEMPLATE,
  SUPPLIER_PRICE_DIFF_TEMPLATE,
  WORKFLOW_TEMPLATES,
} from '../templates';
import {
  DEFAULT_DRIFT_THRESHOLDS,
  migrateWorkflow,
  serializeWorkflowJson,
  WORKFLOW_SCHEMA_VERSION,
} from '../types';

const WORKFLOW_TEST_ID_GEN = createDeterministicIdGenerator(1_740_000_500_000);

function makeTable(
  label: string,
  cols: Array<{ name: string; type?: 'string' | 'number' | 'currency' | 'date' | 'identifier' | 'email' }>,
  rows: CoreCell[][],
): DatasetVersion {
  const columnData: Record<string, { raw: CoreCell[] }> = {};
  cols.forEach((c, idx) => {
    columnData[c.name] = { raw: rows.map((r) => r[idx] ?? null) };
  });
  return buildRootDatasetVersion({
    id: WORKFLOW_TEST_ID_GEN.next('ver'),
    label,
    origin: {
      filename: `${label}.csv`,
      sheetName: null,
      format: 'csv',
      headerRowIndex: 0,
      byteSize: rows.length * 32,
      importedVia: 'sample',
    },
    createdAt: WORKFLOW_TEST_ID_GEN.now(),
    columns: cols.map((c, pos) => ({
      id: c.name,
      originalName: c.name,
      displayName: c.name,
      position: pos,
      inferredType: c.type ?? 'string',
      confirmedType: null,
      nullCount: 0,
      rawPreserved: true,
      sampleValues: [],
    })),
    columnData,
    rowCount: rows.length,
  });
}

function makeExecutor() {
  return new CoreExecutor({
    registry: defaultRegistry,
    idGen: createDeterministicIdGenerator(1_740_000_600_000),
  });
}

describe('Batch 2 Workflows: Extraction, DAG Guards, Contracts, Drift & Templates', () => {
  it('extracts a multi-step workflow from the Ledger and replays to an identical SHA-256 contentHash', async () => {
    const ex1 = makeExecutor();
    const raw = makeTable(
      'invoices',
      [
        { name: 'Invoice ID', type: 'identifier' },
        { name: 'Amount', type: 'currency' },
      ],
      [
        ['  inv-100  ', 100],
        ['  inv-200 ', 250],
        [' inv-300', 50],
      ],
    );
    ex1.versions.put(raw);

    const trimmed = await ex1.run({
      operationId: 'prepare.trim',
      inputs: { dataset: raw.id },
      config: { targetColumnIds: ['Invoice ID'], mode: 'both' },
    });
    const computed = await ex1.run({
      operationId: 'transform.compute',
      inputs: { dataset: trimmed.outputs.versions!.dataset!.id },
      config: { targetColumnName: 'Taxed', expression: 'ROUND([Amount] * 1.1, 2)' },
    });
    const filtered = await ex1.run({
      operationId: 'transform.filter',
      inputs: { dataset: computed.outputs.versions!.dataset!.id },
      config: {
        root: {
          kind: 'group',
          combinator: 'AND',
          children: [{ kind: 'condition', columnId: 'Amount', operator: 'gte', value: '100' }],
        },
      },
    });
    const expectedHash = filtered.outputs.versions!.dataset!.getContentHash();

    const { workflow, includedRunIds } = buildWorkflowFromLedger({
      ledger: ex1.ledger,
      versions: ex1.versions,
      name: 'Monthly Tax Filter',
    });
    expect(includedRunIds.length).toBe(3);
    expect(workflow.steps.length).toBe(3);
    expect(workflow.inputSlots.length).toBe(1);

    // Replay on fresh executor
    const ex2 = makeExecutor();
    const replay = await runWorkflow({
      workflow,
      executor: ex2,
      boundInputs: { [workflow.inputSlots[0]!.slotId]: raw },
    });
    expect(replay.finalVersion).not.toBeNull();
    expect(replay.finalVersion!.getContentHash()).toBe(expectedHash);
  });

  it('enforces DAG safety on step reordering and dependency-guarded deletion', () => {
    const wf = MARKETPLACE_SETTLEMENT_TEMPLATE;
    expect(validateWorkflowDag(wf).valid).toBe(true);

    // step_3 (join) depends on step_1 and step_2; moving step_3 before step_2 must fail
    const badMove = reorderWorkflowStep(wf, 'step_3', 0);
    expect(badMove.ok).toBe(false);

    // Moving step_2 before step_1 is independent -> valid
    const goodMove = reorderWorkflowStep(wf, 'step_2', 0);
    expect(goodMove.ok).toBe(true);

    // Deleting step_1 while step_3 depends on it must be blocked
    const guard = canDeleteWorkflowStep(wf, 'step_1');
    expect(guard.allowed).toBe(false);
    expect(guard.dependents.map((d) => d.id)).toContain('step_3');
    expect(() => deleteWorkflowStepSafely(wf, 'step_1')).toThrow(
      /Cannot delete while downstream step/,
    );

    // Deleting terminal step_5 (no dependents) succeeds
    const afterDelete = deleteWorkflowStepSafely(wf, 'step_5');
    expect(afterDelete.steps.length).toBe(wf.steps.length - 1);
  });

  it('validates schema contracts, suggests synonyms for renamed columns, and remaps workflow runs', async () => {
    const renamedFile = makeTable(
      'renamed_orders',
      [
        { name: 'Order No', type: 'identifier' },
        { name: 'Gross Total', type: 'currency' },
        { name: 'Email', type: 'email' },
      ],
      [['O-1', 120, 'a@b.com']],
    );

    const contactsOnly = makeTable(
      'crm_export',
      [
        { name: 'E-mail Address', type: 'string' },
        { name: 'Full Name', type: 'string' },
        { name: 'Company', type: 'string' },
      ],
      [
        [' alice@acme.io ', 'Alice', 'Acme'],
        ['ALICE@ACME.IO', 'Alice', 'Acme'],
      ],
    );

    const contractOrders = checkWorkflowSchemaContract(CONTACT_DEDUP_TEMPLATE, {
      contacts: contactsOnly,
    });
    expect(contractOrders.canRunSafely).toBe(false);
    const emailCheck = contractOrders.slots[0]!.columnChecks.find(
      (c) => c.expectedName === 'Email',
    )!;
    expect(emailCheck.status).toBe('missing');
    expect(emailCheck.suggestions.length).toBeGreaterThan(0);
    expect(emailCheck.suggestions[0]!.actualColumnName).toBe('E-mail Address');

    // Run workflow with manual/suggested remapping and verify clean execution
    const ex = makeExecutor();
    const res = await runWorkflow({
      workflow: CONTACT_DEDUP_TEMPLATE,
      executor: ex,
      boundInputs: { contacts: contactsOnly },
      remappingsBySlot: contractOrders.suggestedRemappingsBySlot,
    });
    expect(res.finalVersion!.rowCount).toBe(1);
    expect(renamedFile.rowCount).toBe(1);
  });

  it('computes drift report alerts accurately across runs', () => {
    const drift = computeWorkflowDrift(
      {
        runId: 'r1',
        timestamp: 1000,
        inputRowCounts: { a: 100 },
        outputRowCount: 100,
        outputColumns: ['ID', 'Amount', 'LegacyCol'],
        categoryCounts: { matched: 90, differs: 10 },
      },
      {
        runId: 'r2',
        timestamp: 2000,
        inputRowCounts: { a: 160 },
        outputRowCount: 160,
        outputColumns: ['ID', 'Amount', 'NewFee'],
        categoryCounts: { matched: 100, differs: 60 },
      },
      DEFAULT_DRIFT_THRESHOLDS,
    );

    expect(drift.hasDrift).toBe(true);
    expect(drift.rowCountDelta).toBe(60);
    expect(drift.addedColumns).toEqual(['NewFee']);
    expect(drift.removedColumns).toEqual(['LegacyCol']);
    expect(drift.alerts.map((a) => a.kind)).toContain('row-count-delta');
    expect(drift.alerts.map((a) => a.kind)).toContain('added-columns');
    expect(drift.alerts.map((a) => a.kind)).toContain('removed-columns');
    expect(drift.alerts.map((a) => a.kind)).toContain('category-shift');
  });

  it('migrates legacy v1 workflow JSON cleanly to v2 and round-trips JSON serialization', () => {
    const v1 = {
      schemaVersion: 1,
      id: 'legacy_wf',
      name: 'Legacy Pipeline',
      inputSlots: [{ slotId: 'src', label: 'Source' }],
      steps: [
        {
          id: 's1',
          operationId: 'prepare.trim',
          inputs: { dataset: { kind: 'input-slot', slotId: 'src' } },
          config: { targetColumnIds: ['Name'] },
        },
      ],
    };
    const migrated = migrateWorkflow(v1);
    expect(migrated.schemaVersion).toBe(WORKFLOW_SCHEMA_VERSION);
    expect(migrated.driftThresholds).toEqual(DEFAULT_DRIFT_THRESHOLDS);

    const json = serializeWorkflowJson(BANK_VS_INVOICES_TEMPLATE);
    const parsedBack = migrateWorkflow(JSON.parse(json));
    expect(parsedBack.id).toBe(BANK_VS_INVOICES_TEMPLATE.id);
    expect(parsedBack.steps.length).toBe(BANK_VS_INVOICES_TEMPLATE.steps.length);
  });

  it('executes all 4 built-in domain templates end-to-end cleanly (dryRun + runWorkflow)', async () => {
    expect(WORKFLOW_TEMPLATES.length).toBe(4);
    const ex = makeExecutor();

    // 1. Bank vs Invoices
    const inv = makeTable(
      'invoices',
      [
        { name: 'Invoice ID', type: 'identifier' },
        { name: 'Client' },
        { name: 'Date Issued', type: 'date' },
        { name: 'Total', type: 'currency' },
      ],
      [
        [' 1001 ', 'Acme', '2025-02-01', 500],
        ['1002', 'Beta', '2025-02-03', 200],
      ],
    );
    const bank = makeTable(
      'bank',
      [
        { name: 'Reference', type: 'identifier' },
        { name: 'Counterparty' },
        { name: 'Posted Date', type: 'date' },
        { name: 'Amount', type: 'currency' },
      ],
      [
        ['001001', 'ACME CO', '2025-02-02', '$499.98'],
        ['1002', 'BETA INC', '2025-02-04', '$190.00'],
      ],
    );
    const dry1 = await dryRunWorkflow({
      workflow: BANK_VS_INVOICES_TEMPLATE,
      executor: ex,
      boundInputs: { invoices: inv, bank_statement: bank },
    });
    expect(dry1.steps.length).toBe(4);
    const res1 = await runWorkflow({
      workflow: BANK_VS_INVOICES_TEMPLATE,
      executor: ex,
      boundInputs: { invoices: inv, bank_statement: bank },
    });
    expect(res1.metrics.categoryCounts?.matched).toBe(1);
    expect(res1.metrics.categoryCounts?.differs).toBe(1);

    // 2. Marketplace settlement
    const orders = makeTable(
      'orders',
      [
        { name: 'Order ID', type: 'identifier' },
        { name: 'Order Total', type: 'currency' },
        { name: 'Fee', type: 'currency' },
        { name: 'Refund Amount', type: 'currency' },
      ],
      [
        ['ORD-1', 100, 3, 0],
        ['ORD-2', 50, 1.5, 0],
      ],
    );
    const settlement = makeTable(
      'settlement',
      [
        { name: 'Order ID', type: 'identifier' },
        { name: 'Settled Amount', type: 'currency' },
        { name: 'Platform Fee', type: 'currency' },
        { name: 'Refunded', type: 'currency' },
      ],
      [
        [' ORD-1 ', 97, 3, 0],
        ['ORD-2', 45, 1.5, 0],
      ],
    );
    const res2 = await runWorkflow({
      workflow: MARKETPLACE_SETTLEMENT_TEMPLATE,
      executor: ex,
      boundInputs: { orders, settlement },
    });
    const payoutVarCol = res2.finalVersion!.schema.find(
      (c) => c.displayName === 'Payout Variance',
    )!;
    expect(res2.finalVersion!.rowCount).toBe(2);
    expect(res2.finalVersion!.getCell(payoutVarCol.id, 0)).toBe(3.5);

    // 3. Contact dedup
    const contacts = makeTable(
      'contacts',
      [
        { name: 'Email', type: 'email' },
        { name: 'Full Name' },
        { name: 'Company' },
        { name: 'Phone' },
      ],
      [
        [' ops@acme.com ', 'Sam', 'Acme', '555'],
        ['OPS@ACME.COM', 'Sam', 'Acme', '555'],
        ['hi@beta.io', 'Pat', 'Beta', '777'],
      ],
    );
    const res3 = await runWorkflow({
      workflow: CONTACT_DEDUP_TEMPLATE,
      executor: ex,
      boundInputs: { contacts },
    });
    expect(res3.finalVersion!.rowCount).toBe(2);

    // 4. Supplier price diff
    const prevPrices = makeTable(
      'prev_prices',
      [
        { name: 'SKU', type: 'identifier' },
        { name: 'Product Name' },
        { name: 'Unit Price', type: 'currency' },
      ],
      [
        ['A1', 'Bolt', 1.25],
        ['A2', 'Nut', 0.5],
        ['A3', 'Legacy Part', 5],
      ],
    );
    const curPrices = makeTable(
      'cur_prices',
      [
        { name: 'SKU', type: 'identifier' },
        { name: 'Product Name' },
        { name: 'Unit Price', type: 'currency' },
      ],
      [
        ['A1', 'Bolt', 1.25], // unchanged -> filtered out
        ['A2', 'Nut', 0.65], // changed -> kept
        ['A4', 'New Washer', 0.8], // added -> kept
      ],
    );
    const res4 = await runWorkflow({
      workflow: SUPPLIER_PRICE_DIFF_TEMPLATE,
      executor: ex,
      boundInputs: { previous_prices: prevPrices, current_prices: curPrices },
    });
    expect(res4.finalVersion!.rowCount).toBe(3); // A2 changed, A3 removed, A4 added
  });
});
