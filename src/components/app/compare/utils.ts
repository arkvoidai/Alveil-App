import type { Column, DatasetId, ReconciliationCategory } from '../../../engine/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import { looksLikeMoneyColumn } from '../../../engine/reconciliation/normalize';
import {
  createDefaultKeyNormalisation,
  type ComparisonColumnRule,
  type KeyPartConfig,
  type MappedColumnPair,
} from '../../../engine/reconciliation/types';
import type { DatasetCleaningState } from '../../../store/workbenchStore';

export interface EffectiveDatasetResolution {
  dataset: ColumnarDataset;
  rowOriginIndices?: number[];
  usedCleaned: boolean;
  cleaningStepSummaries: string[];
}

export function resolveEffectiveDataset(
  datasets: Record<DatasetId, ColumnarDataset>,
  cleaningByDatasetId: Record<DatasetId, DatasetCleaningState>,
  datasetId: DatasetId | null,
): EffectiveDatasetResolution | null {
  if (!datasetId) {
    return null;
  }
  const original = datasets[datasetId];
  if (!original) {
    return null;
  }
  const cleaning = cleaningByDatasetId[datasetId];
  if (cleaning && cleaning.pointer >= 0 && cleaning.derived) {
    return {
      dataset: cleaning.derived.dataset,
      rowOriginIndices: cleaning.derived.rowOriginIndices,
      usedCleaned: true,
      cleaningStepSummaries: cleaning.steps
        .slice(0, cleaning.pointer + 1)
        .map((s) => s.summary),
    };
  }
  return {
    dataset: original,
    usedCleaned: false,
    cleaningStepSummaries: [],
  };
}

export function findColumnById(
  dataset: ColumnarDataset,
  columnId: string,
): Column | undefined {
  return dataset.meta.columns.find((c) => c.id === columnId);
}

export function pickDefaultIdPair(
  acceptedPairs: MappedColumnPair[],
  leftDataset: ColumnarDataset,
): MappedColumnPair | null {
  if (acceptedPairs.length === 0) {
    return null;
  }
  const preferred = acceptedPairs.find((pair) => {
    const col = findColumnById(leftDataset, pair.leftColumnId);
    const type = col?.confirmedType ?? col?.inferredType;
    const name = pair.leftColumnName.toLowerCase();
    return (
      type === 'identifier' ||
      /(^|\s)(id|invoice|reference|ref|code|number|no|key)(\s|$)/.test(name)
    );
  });
  return preferred ?? acceptedPairs[0] ?? null;
}

export function createKeyPartFromPair(pair: MappedColumnPair): KeyPartConfig {
  return {
    id: `key-${pair.id}`,
    mappingId: pair.id,
    leftColumnId: pair.leftColumnId,
    rightColumnId: pair.rightColumnId,
    leftColumnName: pair.leftColumnName,
    rightColumnName: pair.rightColumnName,
    normalisation: createDefaultKeyNormalisation(),
  };
}

export function createDefaultComparisonRule(
  pair: MappedColumnPair,
  leftCol: Column,
  rightCol: Column,
): ComparisonColumnRule {
  const leftType = leftCol.confirmedType ?? leftCol.inferredType;
  const rightType = rightCol.confirmedType ?? rightCol.inferredType;
  const isMoney = looksLikeMoneyColumn(leftCol) || looksLikeMoneyColumn(rightCol);
  const isNumeric =
    leftType === 'number' ||
    leftType === 'integer' ||
    leftType === 'currency' ||
    rightType === 'number' ||
    rightType === 'integer' ||
    rightType === 'currency';
  const isDate = leftType === 'date' || rightType === 'date';

  return {
    id: `cmp-${pair.id}`,
    mappingId: pair.id,
    leftColumnId: pair.leftColumnId,
    rightColumnId: pair.rightColumnId,
    leftColumnName: pair.leftColumnName,
    rightColumnName: pair.rightColumnName,
    leftType,
    rightType,
    looksLikeMoney: isMoney,
    rule: isNumeric ? 'number-tolerance' : isDate ? 'date-format' : 'exact',
    toleranceKind: 'absolute',
    toleranceValue: isNumeric ? 0 : 0,
    thousandsSeparator: ',',
    decimalSeparator: '.',
    stripCurrency: isMoney,
    dateSourceFormat: 'auto-strict',
  };
}

export function estimateComparisonDurationLabel(
  leftRows: number,
  rightRows: number,
): string {
  const maxRows = Math.max(leftRows, rightRows);
  if (maxRows <= 5000) {
    return '< 0.2s (local worker)';
  }
  if (maxRows <= 25000) {
    return '~0.3 – 0.8s (local worker)';
  }
  if (maxRows <= 75000) {
    return '~0.8 – 1.8s (local worker)';
  }
  return '~1.5 – 3.5s (local worker)';
}

export interface CategoryMeta {
  category: ReconciliationCategory;
  label: string;
  description: string;
  hatchClass: string;
  badgeTone: ReconciliationCategory;
  barBgVar: string;
}

export const CATEGORY_META: Record<ReconciliationCategory, CategoryMeta> = {
  match: {
    category: 'match',
    label: 'Matches',
    description: 'Unique IDs agreeing on every compared column',
    hatchClass: 'hatch-match',
    badgeTone: 'match',
    barBgVar: 'var(--cat-match-bg)',
  },
  differs: {
    category: 'differs',
    label: 'Different',
    description: 'Unique IDs matched, but values disagree',
    hatchClass: 'hatch-differs',
    badgeTone: 'differs',
    barBgVar: 'var(--cat-differs-bg)',
  },
  'only-in-A': {
    category: 'only-in-A',
    label: 'Only in file A',
    description: 'Present in file A with no matching ID in file B',
    hatchClass: 'hatch-only-a',
    badgeTone: 'only-in-A',
    barBgVar: 'var(--cat-only-a-bg)',
  },
  'only-in-B': {
    category: 'only-in-B',
    label: 'Only in file B',
    description: 'Present in file B with no matching ID in file A',
    hatchClass: 'hatch-only-b',
    badgeTone: 'only-in-B',
    barBgVar: 'var(--cat-only-b-bg)',
  },
  duplicate: {
    category: 'duplicate',
    label: 'Duplicates',
    description: 'Repeated IDs inside one file only',
    hatchClass: 'hatch-duplicate',
    badgeTone: 'duplicate',
    barBgVar: 'var(--cat-duplicate-bg)',
  },
  ambiguous: {
    category: 'ambiguous',
    label: 'Needs review',
    description: 'Repeated on both sides — never auto-joined',
    hatchClass: 'hatch-ambiguous',
    badgeTone: 'ambiguous',
    barBgVar: 'var(--cat-ambiguous-bg)',
  },
  'missing-key': {
    category: 'missing-key',
    label: 'Missing ID',
    description: 'Blank or unreadable ID — excluded cleanly',
    hatchClass: 'hatch-missing-key',
    badgeTone: 'missing-key',
    barBgVar: 'var(--cat-missing-key-bg)',
  },
};

export const CATEGORY_ORDER: ReconciliationCategory[] = [
  'match',
  'differs',
  'only-in-A',
  'only-in-B',
  'duplicate',
  'ambiguous',
  'missing-key',
];
