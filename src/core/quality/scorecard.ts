import { parseExactDecimal } from '../model/decimal';
import type { DatasetVersion } from '../model/DatasetVersion';
import type { CoreCell, CoreColumnType } from '../model/types';
import { isCellBlank } from '../ops/shared';
import type { ValidationReport } from '../validation/types';

export interface QualityWeights {
  readonly completeness: number;
  readonly uniqueness: number;
  readonly validity: number;
  readonly consistency: number;
}

export const DEFAULT_QUALITY_WEIGHTS: QualityWeights = {
  completeness: 0.3,
  uniqueness: 0.2,
  validity: 0.3,
  consistency: 0.2,
};

export interface ColumnQualityMetrics {
  readonly columnId: string;
  readonly columnName: string;
  readonly columnType: CoreColumnType;
  readonly nonBlankCount: number;
  readonly blankCount: number;
  readonly distinctCount: number;
  readonly completeness: number; // 0..100
  readonly uniqueness: number; // 0..100
  readonly validity: number; // 0..100
  readonly validitySource: 'rules' | 'type-conformance';
  readonly consistency: number; // 0..100
  readonly dominantPattern: string;
  readonly compositeScore: number; // weighted 0..100
}

export interface DatasetQualityScorecard {
  readonly datasetVersionId: string;
  readonly datasetLabel: string;
  readonly computedAt: number;
  readonly rowCount: number;
  readonly columnCount: number;
  readonly weights: QualityWeights;
  readonly normalizedWeights: QualityWeights;
  readonly dimensionAverages: {
    readonly completeness: number;
    readonly uniqueness: number;
    readonly validity: number;
    readonly consistency: number;
  };
  readonly overallScore: number;
  readonly formulaDisplay: string;
  readonly formulaNumericDisplay: string;
  readonly validationRunId?: string;
  readonly columns: readonly ColumnQualityMetrics[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, round1(n)));
}

/**
 * Classifies a non-blank cell into a deterministic structural pattern signature
 * for measuring structural consistency within a column.
 */
export function structuralPatternSignature(cell: CoreCell): string {
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return 'number:invalid';
    return Number.isInteger(cell) ? 'num:int' : 'num:dec';
  }
  if (typeof cell === 'boolean') {
    return 'bool';
  }
  const s = String(cell);
  const hasEdgeWs = s !== s.trim();
  const trimmed = s.trim();
  if (trimmed.length === 0) return 'blank';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'date:iso';
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) return 'date:slash';
  if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(trimmed)) return 'date:dash';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return hasEdgeWs ? 'email:ws' : 'email';
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return trimmed.includes('.') ? 'str:dec' : 'str:int';
  }
  if (/^[$€£¥₹]\s*-?[\d,]+(?:\.\d+)?$/.test(trimmed)) {
    return 'currency:prefix';
  }
  // Structural token collapse: upper -> A, lower -> a, digits -> 9
  const shape = trimmed
    .slice(0, 24)
    .replace(/[A-Z]+/g, (m) => `A${m.length}`)
    .replace(/[a-z]+/g, (m) => `a${m.length}`)
    .replace(/\d+/g, (m) => `9${m.length}`);
  return `${hasEdgeWs ? 'ws:' : ''}${shape}`;
}

function isCellTypeConformant(cell: CoreCell, expectedType: CoreColumnType): boolean {
  if (expectedType === 'unknown' || expectedType === 'string') return true;
  if (expectedType === 'integer' || expectedType === 'number' || expectedType === 'currency') {
    if (typeof cell === 'number') {
      return expectedType === 'integer' ? Number.isInteger(cell) : Number.isFinite(cell);
    }
    const dec = parseExactDecimal(cell === null ? '' : String(cell), {
      allowCurrency: expectedType === 'currency',
    });
    if (!dec.ok) return false;
    return expectedType === 'integer' ? dec.value.isInteger() : true;
  }
  if (expectedType === 'boolean') {
    if (typeof cell === 'boolean') return true;
    const lower = String(cell).trim().toLowerCase();
    return ['true', 'false', 'yes', 'no', '1', '0'].includes(lower);
  }
  if (expectedType === 'date') {
    const s = String(cell).trim();
    return (
      /^\d{4}-\d{2}-\d{2}/.test(s) ||
      /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(s) ||
      /^[A-Za-z]{3}\s+\d{1,2},\s*\d{4}$/.test(s)
    );
  }
  if (expectedType === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(cell).trim());
  }
  if (expectedType === 'identifier') {
    return String(cell).trim().length > 0 && !/\s{2,}/.test(String(cell).trim());
  }
  return true;
}

export function normalizeQualityWeights(weights: QualityWeights): QualityWeights {
  const c = Math.max(0, Number.isFinite(weights.completeness) ? weights.completeness : 0);
  const u = Math.max(0, Number.isFinite(weights.uniqueness) ? weights.uniqueness : 0);
  const v = Math.max(0, Number.isFinite(weights.validity) ? weights.validity : 0);
  const k = Math.max(0, Number.isFinite(weights.consistency) ? weights.consistency : 0);
  const sum = c + u + v + k;
  if (sum <= 0) {
    return DEFAULT_QUALITY_WEIGHTS;
  }
  return {
    completeness: c / sum,
    uniqueness: u / sum,
    validity: v / sum,
    consistency: k / sum,
  };
}

export function computeDatasetQualityScorecard(params: {
  dataset: DatasetVersion;
  weights?: QualityWeights;
  validationReport?: ValidationReport | null;
  computedAt?: number;
}): DatasetQualityScorecard {
  const { dataset, validationReport } = params;
  const rawWeights = params.weights ?? DEFAULT_QUALITY_WEIGHTS;
  const nw = normalizeQualityWeights(rawWeights);
  const rowCount = dataset.rowCount;

  const columns: ColumnQualityMetrics[] = dataset.schema.map((col) => {
    const colType = col.confirmedType ?? col.inferredType;
    let nonBlankCount = 0;
    let conformantCount = 0;
    const distinct = new Set<string>();
    const patternCounts = new Map<string, number>();

    for (let r = 0; r < rowCount; r += 1) {
      const cell = dataset.getCell(col.id, r);
      if (isCellBlank(cell)) continue;
      nonBlankCount += 1;
      distinct.add(String(cell));
      if (isCellTypeConformant(cell, colType)) {
        conformantCount += 1;
      }
      const sig = structuralPatternSignature(cell);
      patternCounts.set(sig, (patternCounts.get(sig) ?? 0) + 1);
    }

    const blankCount = rowCount - nonBlankCount;
    const completeness = rowCount === 0 ? 100 : clampPct((nonBlankCount / rowCount) * 100);
    const uniqueness =
      rowCount === 0
        ? 100
        : nonBlankCount === 0
          ? 0
          : clampPct((distinct.size / nonBlankCount) * 100);

    const rulePassRate = validationReport?.columnPassRates[col.id];
    const hasRuleValidity =
      rulePassRate !== undefined &&
      validationReport?.ruleSummaries.some(
        (rs) =>
          rs.columnLabel === col.displayName ||
          rs.columnLabel.includes(col.displayName),
      );
    const validity =
      rowCount === 0
        ? 100
        : hasRuleValidity && rulePassRate !== undefined
          ? clampPct(rulePassRate)
          : nonBlankCount === 0
            ? 0
            : clampPct((conformantCount / nonBlankCount) * 100);
    const validitySource: ColumnQualityMetrics['validitySource'] =
      hasRuleValidity && rulePassRate !== undefined ? 'rules' : 'type-conformance';

    let dominantPattern = '—';
    let dominantCount = 0;
    for (const [pat, cnt] of patternCounts.entries()) {
      if (cnt > dominantCount) {
        dominantCount = cnt;
        dominantPattern = pat;
      }
    }
    const consistency =
      rowCount === 0
        ? 100
        : nonBlankCount === 0
          ? 0
          : clampPct((dominantCount / nonBlankCount) * 100);

    const compositeScore = clampPct(
      completeness * nw.completeness +
        uniqueness * nw.uniqueness +
        validity * nw.validity +
        consistency * nw.consistency,
    );

    return {
      columnId: col.id,
      columnName: col.displayName,
      columnType: colType,
      nonBlankCount,
      blankCount,
      distinctCount: distinct.size,
      completeness,
      uniqueness,
      validity,
      validitySource,
      consistency,
      dominantPattern,
      compositeScore,
    };
  });

  const colDenom = Math.max(1, columns.length);
  const avgC = clampPct(columns.reduce((s, c) => s + c.completeness, 0) / colDenom);
  const avgU = clampPct(columns.reduce((s, c) => s + c.uniqueness, 0) / colDenom);
  const avgV = clampPct(columns.reduce((s, c) => s + c.validity, 0) / colDenom);
  const avgK = clampPct(columns.reduce((s, c) => s + c.consistency, 0) / colDenom);

  const overallScore =
    columns.length === 0
      ? 100
      : clampPct(
          avgC * nw.completeness +
            avgU * nw.uniqueness +
            avgV * nw.validity +
            avgK * nw.consistency,
        );

  const fmtW = (w: number) => w.toFixed(2);
  const formulaDisplay = `Score = Completeness × ${fmtW(nw.completeness)} + Uniqueness × ${fmtW(nw.uniqueness)} + Validity × ${fmtW(nw.validity)} + Consistency × ${fmtW(nw.consistency)}`;
  const formulaNumericDisplay = `(${avgC.toFixed(1)} × ${fmtW(nw.completeness)}) + (${avgU.toFixed(1)} × ${fmtW(nw.uniqueness)}) + (${avgV.toFixed(1)} × ${fmtW(nw.validity)}) + (${avgK.toFixed(1)} × ${fmtW(nw.consistency)}) = ${overallScore.toFixed(1)}`;

  return {
    datasetVersionId: dataset.id,
    datasetLabel: dataset.label,
    computedAt: params.computedAt ?? dataset.createdAt,
    rowCount,
    columnCount: columns.length,
    weights: rawWeights,
    normalizedWeights: nw,
    dimensionAverages: {
      completeness: avgC,
      uniqueness: avgU,
      validity: avgV,
      consistency: avgK,
    },
    overallScore,
    formulaDisplay,
    formulaNumericDisplay,
    validationRunId: validationReport?.runId,
    columns,
  };
}
