import { parseExactDecimal } from '../model/decimal';
import type { DatasetVersion } from '../model/DatasetVersion';
import type { CoreColumnType } from '../model/types';
import { isCellBlank } from '../ops/shared';
import type { DatasetQualityScorecard } from './scorecard';

export interface ColumnProfileSnapshot {
  readonly columnId: string;
  readonly columnName: string;
  readonly columnType: CoreColumnType;
  readonly rowCount: number;
  readonly blankCount: number;
  readonly nullRatePct: number;
  readonly distinctCount: number;
  readonly minNumber?: number;
  readonly maxNumber?: number;
  readonly meanNumber?: number;
  readonly topCategories: readonly string[];
  readonly categorySharesPct: Readonly<Record<string, number>>;
}

export interface QualityProfileSnapshot {
  readonly id: string;
  readonly datasetKey: string; // e.g. filename or base datasetId for run-over-run comparison
  readonly datasetVersionId: string;
  readonly datasetLabel: string;
  readonly capturedAt: number;
  readonly rowCount: number;
  readonly overallScore: number;
  readonly columns: readonly ColumnProfileSnapshot[];
}

export type QualityDriftSeverity = 'info' | 'warning';

export interface QualityDriftItem {
  readonly kind:
    | 'added-column'
    | 'removed-column'
    | 'type-changed'
    | 'null-rate-jump'
    | 'new-categories'
    | 'numeric-range-shift'
    | 'row-count-change';
  readonly severity: QualityDriftSeverity;
  readonly columnName?: string;
  readonly message: string;
  readonly detail: string;
}

export interface QualityDriftComparison {
  readonly previousSnapshotId: string;
  readonly currentSnapshotId: string;
  readonly previousLabel: string;
  readonly currentLabel: string;
  readonly scoreDelta: number;
  readonly rowCountDelta: number;
  readonly addedColumns: readonly string[];
  readonly removedColumns: readonly string[];
  readonly typeChanges: readonly { columnName: string; previousType: CoreColumnType; currentType: CoreColumnType }[];
  readonly items: readonly QualityDriftItem[];
  readonly hasDrift: boolean;
}

export function buildQualityProfileSnapshot(params: {
  id: string;
  datasetKey: string;
  dataset: DatasetVersion;
  scorecard: DatasetQualityScorecard;
  capturedAt?: number;
}): QualityProfileSnapshot {
  const { id, datasetKey, dataset, scorecard } = params;
  const rowCount = dataset.rowCount;

  const columns: ColumnProfileSnapshot[] = dataset.schema.map((col) => {
    const colType = col.confirmedType ?? col.inferredType;
    let blankCount = 0;
    let numCount = 0;
    let numSum = 0;
    let minNum: number | undefined;
    let maxNum: number | undefined;
    const freq = new Map<string, number>();

    for (let r = 0; r < rowCount; r += 1) {
      const cell = dataset.getCell(col.id, r);
      if (isCellBlank(cell)) {
        blankCount += 1;
        continue;
      }
      const str = String(cell).trim();
      freq.set(str, (freq.get(str) ?? 0) + 1);

      if (colType === 'number' || colType === 'integer' || colType === 'currency') {
        const val =
          typeof cell === 'number' && Number.isFinite(cell)
            ? cell
            : (() => {
                const dec = parseExactDecimal(String(cell), { allowCurrency: true });
                return dec.ok ? dec.value.toNumber() : Number.NaN;
              })();
        if (Number.isFinite(val)) {
          numCount += 1;
          numSum += val;
          if (minNum === undefined || val < minNum) minNum = val;
          if (maxNum === undefined || val > maxNum) maxNum = val;
        }
      }
    }

    const nonBlank = Math.max(1, rowCount - blankCount);
    const nullRatePct =
      rowCount === 0 ? 0 : Math.round((blankCount / rowCount) * 1000) / 10;

    // Preserve category tracking for low/medium cardinality columns (<= 40 distinct)
    const sortedFreq = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
    const categorySharesPct: Record<string, number> = {};
    const topCategories: string[] = [];
    if (freq.size <= 40) {
      for (const [cat, cnt] of sortedFreq.slice(0, 25)) {
        topCategories.push(cat);
        categorySharesPct[cat] = Math.round((cnt / nonBlank) * 1000) / 10;
      }
    }

    return {
      columnId: col.id,
      columnName: col.displayName,
      columnType: colType,
      rowCount,
      blankCount,
      nullRatePct,
      distinctCount: freq.size,
      minNumber: minNum,
      maxNumber: maxNum,
      meanNumber: numCount > 0 ? Math.round((numSum / numCount) * 100) / 100 : undefined,
      topCategories,
      categorySharesPct,
    };
  });

  return {
    id,
    datasetKey,
    datasetVersionId: dataset.id,
    datasetLabel: dataset.label,
    capturedAt: params.capturedAt ?? scorecard.computedAt,
    rowCount,
    overallScore: scorecard.overallScore,
    columns,
  };
}

export function compareQualitySnapshots(
  previous: QualityProfileSnapshot,
  current: QualityProfileSnapshot,
  thresholds?: {
    nullRateJumpPct?: number;
    numericMeanShiftPct?: number;
  },
): QualityDriftComparison {
  const nullJumpThresh = thresholds?.nullRateJumpPct ?? 5;
  const meanShiftThresh = thresholds?.numericMeanShiftPct ?? 20;

  const items: QualityDriftItem[] = [];
  const prevByName = new Map(previous.columns.map((c) => [c.columnName.toLowerCase(), c]));
  const curByName = new Map(current.columns.map((c) => [c.columnName.toLowerCase(), c]));

  const addedColumns: string[] = [];
  const removedColumns: string[] = [];
  const typeChanges: { columnName: string; previousType: CoreColumnType; currentType: CoreColumnType }[] = [];

  const rowCountDelta = current.rowCount - previous.rowCount;
  if (rowCountDelta !== 0) {
    const pct =
      previous.rowCount > 0
        ? Math.round((Math.abs(rowCountDelta) / previous.rowCount) * 1000) / 10
        : 100;
    if (pct >= 15) {
      items.push({
        kind: 'row-count-change',
        severity: pct >= 30 ? 'warning' : 'info',
        message: `Row volume shifted by ${rowCountDelta >= 0 ? '+' : ''}${rowCountDelta.toLocaleString()} (${pct}%).`,
        detail: `Previous: ${previous.rowCount.toLocaleString()} rows -> Current: ${current.rowCount.toLocaleString()} rows.`,
      });
    }
  }

  for (const c of current.columns) {
    if (!prevByName.has(c.columnName.toLowerCase())) {
      addedColumns.push(c.columnName);
      items.push({
        kind: 'added-column',
        severity: 'info',
        columnName: c.columnName,
        message: `New column "${c.columnName}" (${c.columnType}) appeared.`,
        detail: `Not present in baseline snapshot "${previous.datasetLabel}".`,
      });
    }
  }

  for (const p of previous.columns) {
    const c = curByName.get(p.columnName.toLowerCase());
    if (!c) {
      removedColumns.push(p.columnName);
      items.push({
        kind: 'removed-column',
        severity: 'warning',
        columnName: p.columnName,
        message: `Column "${p.columnName}" is missing from the new snapshot.`,
        detail: `Present in baseline snapshot "${previous.datasetLabel}" (${p.columnType}).`,
      });
      continue;
    }

    if (p.columnType !== c.columnType) {
      typeChanges.push({
        columnName: c.columnName,
        previousType: p.columnType,
        currentType: c.columnType,
      });
      items.push({
        kind: 'type-changed',
        severity: 'warning',
        columnName: c.columnName,
        message: `Column "${c.columnName}" inferred type changed from ${p.columnType} to ${c.columnType}.`,
        detail: 'Verify formatting or mixed data in the newer file.',
      });
    }

    const nullDelta = Math.round((c.nullRatePct - p.nullRatePct) * 10) / 10;
    if (nullDelta >= nullJumpThresh) {
      items.push({
        kind: 'null-rate-jump',
        severity: 'warning',
        columnName: c.columnName,
        message: `Null rate in "${c.columnName}" jumped +${nullDelta}% (${p.nullRatePct}% -> ${c.nullRatePct}%).`,
        detail: `${c.blankCount.toLocaleString()} blank cell(s) in current snapshot vs ${p.blankCount.toLocaleString()} in baseline.`,
      });
    }

    if (p.topCategories.length > 0 && c.topCategories.length > 0) {
      const prevCatSet = new Set(p.topCategories);
      const newCats = c.topCategories.filter((cat) => !prevCatSet.has(cat));
      if (newCats.length > 0) {
        items.push({
          kind: 'new-categories',
          severity: 'info',
          columnName: c.columnName,
          message: `New value(s) in "${c.columnName}": ${newCats.slice(0, 4).join(', ')}${newCats.length > 4 ? ` (+${newCats.length - 4})` : ''}.`,
          detail: 'Categories not seen in baseline snapshot.',
        });
      }
    }

    if (
      p.minNumber !== undefined &&
      p.maxNumber !== undefined &&
      c.minNumber !== undefined &&
      c.maxNumber !== undefined
    ) {
      const expandedMin = c.minNumber < p.minNumber;
      const expandedMax = c.maxNumber > p.maxNumber;
      const meanShiftPct =
        p.meanNumber !== undefined && c.meanNumber !== undefined && Math.abs(p.meanNumber) > 1e-9
          ? Math.round((Math.abs(c.meanNumber - p.meanNumber) / Math.abs(p.meanNumber)) * 1000) / 10
          : 0;
      if (meanShiftPct >= meanShiftThresh || expandedMin || expandedMax) {
        const rangeChanged =
          expandedMin || expandedMax
            ? `Range [${p.minNumber}..${p.maxNumber}] -> [${c.minNumber}..${c.maxNumber}]`
            : `Range stayed within [${c.minNumber}..${c.maxNumber}]`;
        items.push({
          kind: 'numeric-range-shift',
          severity: meanShiftPct >= meanShiftThresh ? 'warning' : 'info',
          columnName: c.columnName,
          message: `Numeric distribution shifted in "${c.columnName}"${meanShiftPct >= meanShiftThresh ? ` (mean ${meanShiftPct}% shift)` : ''}.`,
          detail: `${rangeChanged}${p.meanNumber !== undefined && c.meanNumber !== undefined ? ` · Mean ${p.meanNumber} -> ${c.meanNumber}` : ''}.`,
        });
      }
    }
  }

  return {
    previousSnapshotId: previous.id,
    currentSnapshotId: current.id,
    previousLabel: previous.datasetLabel,
    currentLabel: current.datasetLabel,
    scoreDelta: Math.round((current.overallScore - previous.overallScore) * 10) / 10,
    rowCountDelta,
    addedColumns,
    removedColumns,
    typeChanges,
    items,
    hasDrift: items.length > 0,
  };
}
