import { z } from 'zod';
import type { KeyPartNormalisation } from '../../engine/reconciliation/types';
import {
  normalizeKeyPartValue,
  serializeCompositeKey,
} from '../../engine/reconciliation/normalize';
import { parseExactDecimal } from '../model/decimal';
import { buildColumnStore } from '../model/ColumnStore';
import {
  createDatasetVersion,
  type DatasetVersion,
} from '../model/DatasetVersion';
import type { VersionLineage } from '../model/Lineage';
import {
  PlatformError,
  type ColumnDef,
  type CoreCell,
  type CoreColumnType,
  type CoreWarning,
  type RootOriginMeta,
} from '../model/types';

export const PREVIEW_ROW_LIMIT = 50;
export const SAFE_ROW_WARNING_THRESHOLD = 250_000;

export const KeyNormalisationRuleSchema = z.object({
  trimSpaces: z.boolean().default(true),
  collapseSpaces: z.boolean().default(true),
  ignoreCapitals: z.boolean().default(true),
  removeLeadingZeros: z.boolean().default(false),
  standardizeNumbers: z
    .object({
      enabled: z.boolean().default(false),
      thousandsSeparator: z.enum([',', '.', ' ', 'none']).default(','),
      decimalSeparator: z.enum(['.', ',']).default('.'),
    })
    .default({ enabled: false, thousandsSeparator: ',', decimalSeparator: '.' }),
  standardizeDates: z
    .object({
      enabled: z.boolean().default(false),
      sourceFormat: z
        .enum([
          'auto-strict',
          'YYYY-MM-DD',
          'MM/DD/YYYY',
          'DD/MM/YYYY',
          'DD-MM-YYYY',
          'MM-DD-YYYY',
          'MMM DD, YYYY',
          'EXCEL_SERIAL',
        ])
        .default('auto-strict'),
    })
    .default({ enabled: false, sourceFormat: 'auto-strict' }),
});

export const DEFAULT_KEY_NORMALISATION: KeyPartNormalisation = {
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

export function resolveKeyNormalisation(
  raw?: Partial<KeyPartNormalisation>,
): KeyPartNormalisation {
  return {
    trimSpaces: raw?.trimSpaces ?? DEFAULT_KEY_NORMALISATION.trimSpaces,
    collapseSpaces: raw?.collapseSpaces ?? DEFAULT_KEY_NORMALISATION.collapseSpaces,
    ignoreCapitals: raw?.ignoreCapitals ?? DEFAULT_KEY_NORMALISATION.ignoreCapitals,
    removeLeadingZeros:
      raw?.removeLeadingZeros ?? DEFAULT_KEY_NORMALISATION.removeLeadingZeros,
    standardizeNumbers: {
      enabled:
        raw?.standardizeNumbers?.enabled ??
        DEFAULT_KEY_NORMALISATION.standardizeNumbers.enabled,
      thousandsSeparator:
        raw?.standardizeNumbers?.thousandsSeparator ??
        DEFAULT_KEY_NORMALISATION.standardizeNumbers.thousandsSeparator,
      decimalSeparator:
        raw?.standardizeNumbers?.decimalSeparator ??
        DEFAULT_KEY_NORMALISATION.standardizeNumbers.decimalSeparator,
    },
    standardizeDates: {
      enabled:
        raw?.standardizeDates?.enabled ??
        DEFAULT_KEY_NORMALISATION.standardizeDates.enabled,
      sourceFormat:
        raw?.standardizeDates?.sourceFormat ??
        DEFAULT_KEY_NORMALISATION.standardizeDates.sourceFormat,
    },
  };
}

export function isCellBlank(cell: CoreCell): boolean {
  if (cell === null || cell === undefined) {
    return true;
  }
  if (typeof cell === 'string') {
    return cell.trim().length === 0;
  }
  return false;
}

export function inferColumnTypeFromCells(cells: readonly CoreCell[]): CoreColumnType {
  let seen = 0;
  let intCount = 0;
  let numCount = 0;
  let boolCount = 0;
  let dateCount = 0;
  let emailCount = 0;

  const limit = Math.min(cells.length, 250);
  for (let i = 0; i < limit; i += 1) {
    const v = cells[i] ?? null;
    if (isCellBlank(v)) {
      continue;
    }
    seen += 1;
    if (typeof v === 'boolean') {
      boolCount += 1;
      continue;
    }
    if (typeof v === 'number') {
      if (Number.isInteger(v)) {
        intCount += 1;
      } else {
        numCount += 1;
      }
      continue;
    }
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      dateCount += 1;
    } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
      emailCount += 1;
    } else {
      const dec = parseExactDecimal(s);
      if (dec.ok && !/^0\d+/.test(s)) {
        if (dec.value.isInteger()) {
          intCount += 1;
        } else {
          numCount += 1;
        }
      }
    }
  }

  if (seen === 0) return 'unknown';
  if (boolCount === seen) return 'boolean';
  if (dateCount >= seen * 0.8) return 'date';
  if (emailCount >= seen * 0.8) return 'email';
  if (intCount === seen) return 'integer';
  if (intCount + numCount >= seen * 0.85) return 'number';
  return 'string';
}

export function requireDatasetInput(
  inputs: Readonly<Record<string, DatasetVersion>>,
  slot: string,
  operationTitle: string,
): DatasetVersion {
  const ds = inputs[slot];
  if (!ds) {
    throw new PlatformError({
      code: 'MISSING_INPUT_VERSION',
      title: `Missing "${slot}" input table`,
      whatHappened: `${operationTitle} requires an active dataset in slot "${slot}".`,
      whatIsUntouched: 'No rows were processed and nothing was written to the ledger.',
      nextStep: 'Select a loaded dataset for each required input slot and run again.',
    });
  }
  return ds;
}

export function requireColumnOnDataset(
  dataset: DatasetVersion,
  columnIdOrName: string,
  operationTitle: string,
): ColumnDef {
  const found =
    dataset.schema.find((c) => c.id === columnIdOrName) ??
    dataset.schema.find(
      (c) => c.displayName.toLowerCase() === columnIdOrName.trim().toLowerCase(),
    );
  if (!found) {
    throw new PlatformError({
      code: 'MISSING_COLUMN',
      title: 'Column not found in table',
      whatHappened: `${operationTitle} expected column "${columnIdOrName}" in "${dataset.label}", but it is absent.`,
      whatIsUntouched: 'Workspace tables and ledger history were not modified.',
      nextStep: 'Choose an existing column or update the column mapping.',
    });
  }
  return found;
}

export function buildCompositeKeyForRow(
  dataset: DatasetVersion,
  rowIndex: number,
  keySpecs: ReadonlyArray<{
    columnId: string;
    normalisation: KeyPartNormalisation;
  }>,
): { ok: true; serialized: string; display: string } | { ok: false; reason: 'MISSING_KEY' | 'INVALID_KEY'; detail: string } {
  const parts: string[] = [];
  for (const spec of keySpecs) {
    const cell = dataset.getCell(spec.columnId, rowIndex);
    const res = normalizeKeyPartValue(cell, spec.normalisation);
    if (!res.ok) {
      return {
        ok: false,
        reason: res.reason ?? 'MISSING_KEY',
        detail: res.detail ?? 'Missing key value.',
      };
    }
    parts.push(res.value);
  }
  return {
    ok: true,
    serialized: serializeCompositeKey(parts),
    display: parts.join(' · '),
  };
}

export function makeUniqueColumnName(
  desired: string,
  usedNamesLower: Set<string>,
): string {
  const clean = desired.trim() || 'Column';
  if (!usedNamesLower.has(clean.toLowerCase())) {
    usedNamesLower.add(clean.toLowerCase());
    return clean;
  }
  let suffix = 2;
  while (usedNamesLower.has(`${clean} (${suffix})`.toLowerCase())) {
    suffix += 1;
  }
  const unique = `${clean} (${suffix})`;
  usedNamesLower.add(unique.toLowerCase());
  return unique;
}

export function buildDerivedDatasetVersion(params: {
  id: string;
  parentIds: readonly string[];
  rootVersionId: string;
  operationRunId: string;
  label: string;
  origin: RootOriginMeta;
  createdAt: number;
  columns: ReadonlyArray<{
    id: string;
    originalName: string;
    displayName: string;
    inferredType?: CoreColumnType;
    confirmedType?: CoreColumnType | null;
    raw: readonly CoreCell[];
  }>;
  rowCount: number;
  lineage: VersionLineage;
  warnings?: readonly CoreWarning[];
}): DatasetVersion {
  const columnOrder = params.columns.map((c) => c.id);
  const schema: ColumnDef[] = params.columns.map((c, idx) => {
    let nullCount = 0;
    const samples: CoreCell[] = [];
    for (let r = 0; r < c.raw.length; r += 1) {
      const val = c.raw[r] ?? null;
      if (isCellBlank(val)) {
        nullCount += 1;
      } else if (samples.length < 5) {
        samples.push(val);
      }
    }
    const inferred = c.inferredType ?? inferColumnTypeFromCells(c.raw);
    return {
      id: c.id,
      originalName: c.originalName,
      displayName: c.displayName,
      position: idx,
      inferredType: inferred,
      confirmedType: c.confirmedType ?? null,
      nullCount,
      rawPreserved: true,
      sampleValues: samples,
    };
  });

  const storeInput: Record<
    string,
    { raw: readonly CoreCell[]; inferredType: CoreColumnType }
  > = {};
  for (let i = 0; i < params.columns.length; i += 1) {
    const col = params.columns[i]!;
    storeInput[col.id] = {
      raw: col.raw,
      inferredType: schema[i]!.inferredType,
    };
  }

  const store = buildColumnStore(columnOrder, storeInput, params.rowCount);
  return createDatasetVersion({
    id: params.id,
    parentIds: params.parentIds,
    rootVersionId: params.rootVersionId,
    operationRunId: params.operationRunId,
    label: params.label,
    origin: params.origin,
    createdAt: params.createdAt,
    schema,
    store,
    lineage: params.lineage,
    warnings: params.warnings ?? [],
  });
}

export function sliceDatasetVersionForPreview(
  version: DatasetVersion,
  limit = PREVIEW_ROW_LIMIT,
): DatasetVersion {
  if (version.rowCount <= limit) {
    return version;
  }
  const columns = version.schema.map((col) => {
    const sliced: CoreCell[] = new Array(limit);
    for (let r = 0; r < limit; r += 1) {
      sliced[r] = version.getCell(col.id, r);
    }
    return {
      id: col.id,
      originalName: col.originalName,
      displayName: col.displayName,
      inferredType: col.inferredType,
      confirmedType: col.confirmedType,
      raw: sliced,
    };
  });
  return buildDerivedDatasetVersion({
    id: `${version.id}_preview`,
    parentIds: [version.id],
    rootVersionId: version.rootVersionId,
    operationRunId: version.operationRunId ?? 'preview',
    label: `${version.label} (preview)`,
    origin: version.origin,
    createdAt: version.createdAt,
    columns,
    rowCount: limit,
    lineage: { kind: 'identity', parentVersionId: version.id },
  });
}
