import type { Column, ColumnType } from '../types';
import type { ColumnarDataset } from '../import/types';
import type {
  ColumnMappingSuggestion,
  ConfidenceLevel,
  MappedColumnPair,
} from './types';

const SYNONYM_GROUPS: string[][] = [
  [
    'invoice',
    'invoice id',
    'invoice no',
    'invoice number',
    'inv no',
    'inv id',
    'bill reference',
    'bill ref',
    'reference',
    'reference number',
    'ref no',
    'document no',
    'voucher',
  ],
  [
    'account',
    'account code',
    'acct',
    'acct no',
    'account number',
    'gl code',
  ],
  [
    'client',
    'customer',
    'customer name',
    'vendor',
    'vendor name',
    'counterparty',
    'merchant',
    'payee',
    'payer',
    'party',
  ],
  [
    'total',
    'total due',
    'amount',
    'settled amount',
    'paid amount',
    'net amount',
    'gross amount',
    'sum',
    'balance',
  ],
  [
    'date issued',
    'issue date',
    'invoice date',
    'settlement date',
    'posted date',
    'transaction date',
    'date',
  ],
  ['status', 'state', 'memo', 'notes', 'description', 'category'],
];

function normalizeHeader(name: string): string {
  return name
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getBigrams(str: string): string[] {
  const clean = str.replace(/\s+/g, '');
  if (clean.length < 2) {
    return clean ? [clean] : [];
  }
  const res: string[] = [];
  for (let i = 0; i < clean.length - 1; i += 1) {
    res.push(clean.slice(i, i + 2));
  }
  return res;
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  const bigramsA = getBigrams(a);
  const bigramsB = getBigrams(b);
  if (bigramsA.length === 0 || bigramsB.length === 0) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (const bg of bigramsA) {
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (const bg of bigramsB) {
    const c = counts.get(bg) ?? 0;
    if (c > 0) {
      matches += 1;
      counts.set(bg, c - 1);
    }
  }
  return (2 * matches) / (bigramsA.length + bigramsB.length);
}

function findSynonymGroup(normalized: string): number {
  for (let g = 0; g < SYNONYM_GROUPS.length; g += 1) {
    const group = SYNONYM_GROUPS[g]!;
    if (group.some((alias) => normalized === alias || normalized.includes(alias))) {
      return g;
    }
  }
  return -1;
}

function areTypesCompatible(a: ColumnType, b: ColumnType): boolean {
  if (a === b) {
    return true;
  }
  const numeric = new Set<ColumnType>(['number', 'integer', 'currency']);
  if (numeric.has(a) && numeric.has(b)) {
    return true;
  }
  const textId = new Set<ColumnType>(['string', 'identifier', 'email']);
  if (textId.has(a) && textId.has(b)) {
    return true;
  }
  return false;
}

function sampleOverlapScore(colA: Column, colB: Column): number {
  const valsA = new Set(
    colA.sampleValues
      .map((s) => (s.raw === null ? '' : String(s.raw).trim().toLowerCase()))
      .filter(Boolean),
  );
  if (valsA.size === 0) {
    return 0;
  }
  let hits = 0;
  const valsB = colB.sampleValues
    .map((s) => (s.raw === null ? '' : String(s.raw).trim().toLowerCase()))
    .filter(Boolean);
  if (valsB.length === 0) {
    return 0;
  }
  for (const val of valsB) {
    if (valsA.has(val)) {
      hits += 1;
    }
  }
  return hits / Math.max(valsA.size, valsB.length);
}

/**
 * Generates deterministic 1-to-1 column mapping suggestions based on normalized header similarity,
 * domain naming patterns, type compatibility, and sample-value overlap.
 * Low-confidence suggestions are never auto-accepted.
 */
export function suggestColumnMappings(
  leftDataset: ColumnarDataset,
  rightDataset: ColumnarDataset,
): {
  suggestions: ColumnMappingSuggestion[];
  initialPairs: MappedColumnPair[];
} {
  interface Candidate {
    left: Column;
    right: Column;
    score: number;
    reason: string;
  }

  const candidates: Candidate[] = [];

  for (const left of leftDataset.meta.columns) {
    const normL = normalizeHeader(left.displayName);
    const groupL = findSynonymGroup(normL);
    const typeL = left.confirmedType ?? left.inferredType;

    for (const right of rightDataset.meta.columns) {
      const normR = normalizeHeader(right.displayName);
      const groupR = findSynonymGroup(normR);
      const typeR = right.confirmedType ?? right.inferredType;

      let score = 0;
      const reasons: string[] = [];

      if (normL === normR && normL.length > 0) {
        score += 0.62;
        reasons.push('Identical header');
      } else {
        const dice = diceSimilarity(normL, normR);
        score += dice * 0.44;
        if (dice >= 0.45) {
          reasons.push('Similar column names');
        }
      }

      if (groupL !== -1 && groupL === groupR) {
        score += 0.36;
        reasons.push('Matching domain naming pattern');
      }

      if (areTypesCompatible(typeL, typeR)) {
        score += 0.14;
        reasons.push('Compatible data types');
      } else {
        score -= 0.18;
      }

      const overlap = sampleOverlapScore(left, right);
      if (overlap > 0) {
        score += Math.min(0.22, overlap * 0.35);
        reasons.push('Overlapping sample values');
      }

      if (score >= 0.25) {
        candidates.push({
          left,
          right,
          score: Math.min(1, score),
          reason: reasons[0] ?? 'Heuristic column match',
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const usedLeft = new Set<string>();
  const usedRight = new Set<string>();
  const suggestions: ColumnMappingSuggestion[] = [];

  for (const cand of candidates) {
    if (usedLeft.has(cand.left.id) || usedRight.has(cand.right.id)) {
      continue;
    }
    usedLeft.add(cand.left.id);
    usedRight.add(cand.right.id);

    const confidence: ConfidenceLevel =
      cand.score >= 0.68 ? 'High' : cand.score >= 0.44 ? 'Medium' : 'Low';

    suggestions.push({
      id: `sug-${cand.left.id}-${cand.right.id}`,
      leftColumnId: cand.left.id,
      rightColumnId: cand.right.id,
      confidence,
      score: Math.round(cand.score * 100) / 100,
      reason: cand.reason,
    });
  }

  // Only High & Medium confidence suggestions are pre-accepted; Low-confidence are NEVER auto-accepted
  const initialPairs: MappedColumnPair[] = suggestions
    .filter((s) => s.confidence !== 'Low')
    .map((s) => {
      const leftCol = leftDataset.meta.columns.find((c) => c.id === s.leftColumnId)!;
      const rightCol = rightDataset.meta.columns.find((c) => c.id === s.rightColumnId)!;
      return {
        id: `map-${s.leftColumnId}-${s.rightColumnId}`,
        leftColumnId: s.leftColumnId,
        rightColumnId: s.rightColumnId,
        leftColumnName: leftCol.displayName,
        rightColumnName: rightCol.displayName,
        confidence: s.confidence,
        accepted: true,
      };
    });

  return { suggestions, initialPairs };
}
