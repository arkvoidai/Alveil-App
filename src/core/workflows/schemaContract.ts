import type { DatasetVersion } from '../model/DatasetVersion';
import type { CoreColumnType } from '../model/types';
import type { WorkflowDefinition, WorkflowExpectedColumn } from './types';

export type ContractColumnStatus = 'matched' | 'missing' | 'type-changed';

export interface ColumnContractSuggestion {
  readonly actualColumnName: string;
  readonly actualColumnId: string;
  readonly actualType: CoreColumnType;
  readonly score: number;
  readonly reason: string;
}

export interface ExpectedColumnContractCheck {
  readonly expectedName: string;
  readonly expectedType?: CoreColumnType;
  readonly required: boolean;
  readonly status: ContractColumnStatus;
  readonly matchedColumnName?: string;
  readonly matchedColumnId?: string;
  readonly actualType?: CoreColumnType;
  readonly suggestions: readonly ColumnContractSuggestion[];
}

export interface SlotContractReport {
  readonly slotId: string;
  readonly slotLabel: string;
  readonly boundDatasetLabel: string;
  readonly columnChecks: readonly ExpectedColumnContractCheck[];
  readonly extraColumns: readonly { name: string; id: string; type: CoreColumnType }[];
  readonly missingRequiredCount: number;
  readonly typeChangedCount: number;
}

export interface WorkflowContractCheckResult {
  readonly canRunSafely: boolean;
  readonly slots: readonly SlotContractReport[];
  readonly suggestedRemappingsBySlot: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const SYNONYM_BUCKETS: readonly (readonly string[])[] = [
  ['invoice', 'invoice id', 'invoice no', 'invoice number', 'inv no', 'inv id', 'reference', 'ref', 'ref no', 'document no'],
  ['order', 'order id', 'order no', 'order number'],
  ['sku', 'item code', 'product code', 'part number', 'article'],
  ['amount', 'total', 'total due', 'settled amount', 'paid amount', 'net amount', 'gross amount', 'price', 'unit price'],
  ['fee', 'platform fee', 'charges', 'commission'],
  ['refund', 'refund amount', 'refunded'],
  ['date', 'issue date', 'date issued', 'invoice date', 'settlement date', 'posted date', 'effective date', 'transaction date'],
  ['client', 'customer', 'customer name', 'vendor', 'counterparty', 'merchant', 'payee', 'company'],
  ['email', 'email address', 'e mail', 'contact email'],
  ['name', 'full name', 'contact name', 'product name', 'title'],
  ['phone', 'telephone', 'mobile', 'phone number'],
];

function normHeader(s: string): string {
  return s
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diceScore(a: string, b: string): number {
  const ca = a.replace(/\s+/g, '');
  const cb = b.replace(/\s+/g, '');
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.length < 2 || cb.length < 2) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < ca.length - 1; i += 1) {
    const bg = ca.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i < cb.length - 1; i += 1) {
    const bg = cb.slice(i, i + 2);
    const c = counts.get(bg) ?? 0;
    if (c > 0) {
      hit += 1;
      counts.set(bg, c - 1);
    }
  }
  return (2 * hit) / (ca.length - 1 + (cb.length - 1));
}

function synonymBucket(norm: string): number {
  for (let i = 0; i < SYNONYM_BUCKETS.length; i += 1) {
    if (SYNONYM_BUCKETS[i]!.some((alias) => norm === alias || norm.includes(alias))) {
      return i;
    }
  }
  return -1;
}

function typesCompatible(a?: CoreColumnType, b?: CoreColumnType): boolean {
  if (!a || !b || a === 'unknown' || b === 'unknown' || a === b) return true;
  const numeric = new Set<CoreColumnType>(['number', 'integer', 'currency']);
  if (numeric.has(a) && numeric.has(b)) return true;
  const textId = new Set<CoreColumnType>(['string', 'identifier', 'email']);
  if (textId.has(a) && textId.has(b)) return true;
  return false;
}

function scoreMatch(
  expected: WorkflowExpectedColumn,
  actual: { displayName: string; id: string; type: CoreColumnType },
): ColumnContractSuggestion | null {
  const normE = normHeader(expected.name);
  const normA = normHeader(actual.displayName);
  let score = 0;
  const reasons: string[] = [];

  if (normE === normA && normE.length > 0) {
    score += 0.72;
    reasons.push('Normalized header match');
  } else {
    const d = diceScore(normE, normA);
    score += d * 0.48;
    if (d >= 0.45) reasons.push('Similar column name');
  }

  const gE = synonymBucket(normE);
  const gA = synonymBucket(normA);
  if (gE !== -1 && gE === gA) {
    score += 0.34;
    reasons.push('Matching business domain term');
  }

  if (typesCompatible(expected.inferredType, actual.type)) {
    score += 0.14;
  } else {
    score -= 0.18;
  }

  if (score < 0.3) return null;
  return {
    actualColumnName: actual.displayName,
    actualColumnId: actual.id,
    actualType: actual.type,
    score: Math.min(1, Math.round(score * 100) / 100),
    reason: reasons[0] ?? 'Suggested column match',
  };
}

/**
 * Checks every workflow input slot against newly bound monthly files, identifying
 * exact matches, renamed columns (with suggestions), type shifts, and extra columns.
 */
export function checkWorkflowSchemaContract(
  workflow: WorkflowDefinition,
  boundInputs: Readonly<Record<string, DatasetVersion>>,
  manualRemappingsBySlot?: Readonly<Record<string, Readonly<Record<string, string>>>>,
): WorkflowContractCheckResult {
  const slots: SlotContractReport[] = [];
  const suggestedRemappingsBySlot: Record<string, Record<string, string>> = {};
  let canRunSafely = true;

  for (const slot of workflow.inputSlots) {
    const bound = boundInputs[slot.slotId];
    if (!bound) {
      canRunSafely = false;
      slots.push({
        slotId: slot.slotId,
        slotLabel: slot.label,
        boundDatasetLabel: '(Unassigned)',
        columnChecks: slot.expectedColumns.map((ec) => ({
          expectedName: ec.name,
          expectedType: ec.inferredType,
          required: ec.required,
          status: 'missing',
          suggestions: [],
        })),
        extraColumns: [],
        missingRequiredCount: slot.expectedColumns.filter((c) => c.required).length,
        typeChangedCount: 0,
      });
      continue;
    }

    const manual = manualRemappingsBySlot?.[slot.slotId] ?? {};
    const actualList = bound.schema.map((c) => ({
      id: c.id,
      displayName: c.displayName,
      type: c.confirmedType ?? c.inferredType,
    }));

    const matchedActualIds = new Set<string>();
    const columnChecks: ExpectedColumnContractCheck[] = [];
    const autoRemap: Record<string, string> = {};
    let missingRequiredCount = 0;
    let typeChangedCount = 0;

    for (const ec of slot.expectedColumns) {
      const manualTarget = manual[ec.name];
      const manualMatch = manualTarget
        ? actualList.find(
            (a) =>
              a.displayName.toLowerCase() === manualTarget.trim().toLowerCase() ||
              a.id === manualTarget,
          )
        : undefined;

      const exactMatch =
        manualMatch ??
        actualList.find(
          (a) => a.displayName.trim().toLowerCase() === ec.name.trim().toLowerCase(),
        );

      if (exactMatch) {
        matchedActualIds.add(exactMatch.id);
        if (manualMatch && manualMatch.displayName !== ec.name) {
          autoRemap[ec.name] = manualMatch.displayName;
        }
        const compat = typesCompatible(ec.inferredType, exactMatch.type);
        if (!compat) {
          typeChangedCount += 1;
        }
        columnChecks.push({
          expectedName: ec.name,
          expectedType: ec.inferredType,
          required: ec.required,
          status: compat ? 'matched' : 'type-changed',
          matchedColumnName: exactMatch.displayName,
          matchedColumnId: exactMatch.id,
          actualType: exactMatch.type,
          suggestions: [],
        });
        continue;
      }

      const suggestions = actualList
        .map((a) => scoreMatch(ec, a))
        .filter((s): s is ColumnContractSuggestion => s !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      if (ec.required) {
        missingRequiredCount += 1;
        canRunSafely = false;
      }
      if (suggestions[0] && suggestions[0].score >= 0.72) {
        autoRemap[ec.name] = suggestions[0].actualColumnName;
      }

      columnChecks.push({
        expectedName: ec.name,
        expectedType: ec.inferredType,
        required: ec.required,
        status: 'missing',
        suggestions,
      });
    }

    const extraColumns = actualList
      .filter((a) => !matchedActualIds.has(a.id))
      .map((a) => ({ name: a.displayName, id: a.id, type: a.type }));

    suggestedRemappingsBySlot[slot.slotId] = autoRemap;
    slots.push({
      slotId: slot.slotId,
      slotLabel: slot.label,
      boundDatasetLabel: bound.label,
      columnChecks,
      extraColumns,
      missingRequiredCount,
      typeChangedCount,
    });
  }

  return {
    canRunSafely,
    slots,
    suggestedRemappingsBySlot,
  };
}
