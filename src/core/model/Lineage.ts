import type { CoreCell, RootOriginMeta } from './types';

/**
 * Compact lineage encoding per DatasetVersion.
 * - `root`: imported directly from an external source file; row i maps to source sheet row `(headerRowIndex + 2 + i)`
 * - `identity`: 1:1 row correspondence with `parentVersionId` (e.g. column transform, rename, confirm type) -> O(1) bytes
 * - `mapped`: explicit compact typed arrays (`Uint16Array` parent ref + `Uint32Array` row index)
 * - `reconciled`: points cleanly to both left (side A) and right (side B) input parent row indices
 */
export type VersionLineage =
  | {
      readonly kind: 'root';
      readonly origin: RootOriginMeta;
    }
  | {
      readonly kind: 'identity';
      readonly parentVersionId: string;
    }
  | {
      readonly kind: 'mapped';
      readonly parentVersionIds: readonly string[];
      readonly parentRefIndices: Uint16Array;
      readonly parentRowIndices: Uint32Array;
    }
  | {
      readonly kind: 'reconciled';
      readonly leftVersionId: string;
      readonly rightVersionId: string;
      /** 0xFFFFFFFF sentinel indicates no source row on that side (e.g. ONLY_IN_B / ONLY_IN_A). */
      readonly leftRowIndices: Uint32Array;
      readonly rightRowIndices: Uint32Array;
    }
  | {
      readonly kind: 'composite';
      readonly parentVersionIds: readonly string[];
      /** For each output row i: packed flat array or per-row pairs `[parentRefIdx, parentRowIndex]`. */
      readonly contributorsByRow: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
    };

export const NO_ROW_SENTINEL = 0xffffffff;

export interface MinimalVersionForTrace {
  readonly id: string;
  readonly label: string;
  readonly lineage: VersionLineage;
  readonly origin: RootOriginMeta;
  getCellRecord?: (rowIndex: number) => Record<string, CoreCell>;
}

export interface LineageHop {
  readonly versionId: string;
  readonly label: string;
  readonly rowIndex: number;
}

export interface RootRowOrigin {
  readonly rootVersionId: string;
  readonly filename: string;
  readonly sheetName: string | null;
  readonly originalRowIndex: number; // 0-based data row index in root DatasetVersion
  readonly sourceRowNumber: number; // 1-based physical row number in source spreadsheet
  readonly rawSnapshot?: Record<string, CoreCell>;
}

export interface RowTraceResult {
  readonly versionId: string;
  readonly rowIndex: number;
  readonly hops: readonly LineageHop[];
  readonly sources: readonly RootRowOrigin[];
}

export type VersionLookup = (versionId: string) => MinimalVersionForTrace | undefined;

export function createIdentityLineage(parentVersionId: string): VersionLineage {
  return { kind: 'identity', parentVersionId };
}

export function createSingleParentMappedLineage(
  parentVersionId: string,
  rowOriginIndices: readonly number[],
): VersionLineage {
  const len = rowOriginIndices.length;
  const parentRefIndices = new Uint16Array(len); // defaults to 0
  const parentRowIndices = new Uint32Array(len);
  for (let i = 0; i < len; i += 1) {
    parentRowIndices[i] = rowOriginIndices[i] ?? i;
  }
  return {
    kind: 'mapped',
    parentVersionIds: [parentVersionId],
    parentRefIndices,
    parentRowIndices,
  };
}

export function createMultiParentMappedLineage(
  parentVersionIds: readonly string[],
  entries: ReadonlyArray<{ parentRefIndex: number; parentRowIndex: number }>,
): VersionLineage {
  const len = entries.length;
  const parentRefIndices = new Uint16Array(len);
  const parentRowIndices = new Uint32Array(len);
  for (let i = 0; i < len; i += 1) {
    const e = entries[i]!;
    parentRefIndices[i] = e.parentRefIndex;
    parentRowIndices[i] = e.parentRowIndex;
  }
  return {
    kind: 'mapped',
    parentVersionIds: [...parentVersionIds],
    parentRefIndices,
    parentRowIndices,
  };
}

export function createCompositeLineage(
  parentVersionIds: readonly string[],
  contributorsByRow: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
): VersionLineage {
  return {
    kind: 'composite',
    parentVersionIds: [...parentVersionIds],
    contributorsByRow,
  };
}

export function createReconciledLineage(
  leftVersionId: string,
  rightVersionId: string,
  pairs: ReadonlyArray<{ leftRowIndex: number | null; rightRowIndex: number | null }>,
): VersionLineage {
  const len = pairs.length;
  const leftRowIndices = new Uint32Array(len);
  const rightRowIndices = new Uint32Array(len);
  for (let i = 0; i < len; i += 1) {
    const p = pairs[i]!;
    leftRowIndices[i] = p.leftRowIndex === null ? NO_ROW_SENTINEL : p.leftRowIndex;
    rightRowIndices[i] = p.rightRowIndex === null ? NO_ROW_SENTINEL : p.rightRowIndex;
  }
  return {
    kind: 'reconciled',
    leftVersionId,
    rightVersionId,
    leftRowIndices,
    rightRowIndices,
  };
}

export function resolveParentStep(
  lineage: VersionLineage,
  rowIndex: number,
): Array<{ versionId: string; rowIndex: number }> {
  switch (lineage.kind) {
    case 'root':
      return [];
    case 'identity':
      return [{ versionId: lineage.parentVersionId, rowIndex }];
    case 'mapped': {
      const refIdx = lineage.parentRefIndices[rowIndex];
      const targetRow = lineage.parentRowIndices[rowIndex];
      if (refIdx === undefined || targetRow === undefined || targetRow === NO_ROW_SENTINEL) {
        return [];
      }
      const vid = lineage.parentVersionIds[refIdx];
      return vid ? [{ versionId: vid, rowIndex: targetRow }] : [];
    }
    case 'reconciled': {
      const out: Array<{ versionId: string; rowIndex: number }> = [];
      const lr = lineage.leftRowIndices[rowIndex];
      const rr = lineage.rightRowIndices[rowIndex];
      if (lr !== undefined && lr !== NO_ROW_SENTINEL) {
        out.push({ versionId: lineage.leftVersionId, rowIndex: lr });
      }
      if (rr !== undefined && rr !== NO_ROW_SENTINEL) {
        out.push({ versionId: lineage.rightVersionId, rowIndex: rr });
      }
      return out;
    }
    case 'composite': {
      const pairs = lineage.contributorsByRow[rowIndex];
      if (!pairs) {
        return [];
      }
      const out: Array<{ versionId: string; rowIndex: number }> = [];
      for (const [refIdx, rIdx] of pairs) {
        const vid = lineage.parentVersionIds[refIdx];
        if (vid !== undefined && rIdx !== NO_ROW_SENTINEL) {
          out.push({ versionId: vid, rowIndex: rIdx });
        }
      }
      return out;
    }
  }
}

/**
 * Traces any row inside any DatasetVersion back through intermediate transforms
 * to original source file(s), sheet name(s), physical row number(s), and preserved raw text.
 */
export function traceRow(
  lookup: VersionLookup,
  versionId: string,
  rowIndex: number,
): RowTraceResult {
  const hops: LineageHop[] = [];
  const sources: RootRowOrigin[] = [];
  const seenKeys = new Set<string>();

  const visit = (vid: string, rIdx: number, depth: number): void => {
    if (depth > 256) {
      return;
    }
    const visitKey = `${vid}:${rIdx}`;
    if (seenKeys.has(visitKey)) {
      return;
    }
    seenKeys.add(visitKey);

    const ver = lookup(vid);
    if (!ver) {
      return;
    }
    hops.push({ versionId: ver.id, label: ver.label, rowIndex: rIdx });

    if (ver.lineage.kind === 'root') {
      const headerOffset = ver.lineage.origin.headerRowIndex >= 0 ? ver.lineage.origin.headerRowIndex + 1 : 0;
      sources.push({
        rootVersionId: ver.id,
        filename: ver.lineage.origin.filename,
        sheetName: ver.lineage.origin.sheetName,
        originalRowIndex: rIdx,
        sourceRowNumber: headerOffset + rIdx + 1,
        rawSnapshot: ver.getCellRecord?.(rIdx),
      });
      return;
    }

    const parents = resolveParentStep(ver.lineage, rIdx);
    for (const p of parents) {
      visit(p.versionId, p.rowIndex, depth + 1);
    }
  };

  visit(versionId, rowIndex, 0);

  return {
    versionId,
    rowIndex,
    hops,
    sources,
  };
}

export function estimateLineageBytes(lineage: VersionLineage): number {
  switch (lineage.kind) {
    case 'root':
    case 'identity':
      return 64;
    case 'mapped':
      return (
        64 +
        lineage.parentRefIndices.byteLength +
        lineage.parentRowIndices.byteLength
      );
    case 'reconciled':
      return (
        64 +
        lineage.leftRowIndices.byteLength +
        lineage.rightRowIndices.byteLength
      );
    case 'composite': {
      let count = 0;
      for (const arr of lineage.contributorsByRow) {
        count += arr.length;
      }
      return 64 + lineage.contributorsByRow.length * 16 + count * 16;
    }
  }
}
