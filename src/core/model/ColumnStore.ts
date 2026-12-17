import type { Sha256Hasher } from './hash';
import type { CoreCell, CoreColumnType } from './types';

export const COLUMN_CHUNK_SIZE = 65_536;

export type ColumnChunkEncoding =
  | {
      readonly kind: 'float64';
      readonly length: number;
      readonly values: Float64Array;
      /** Bitmask: 1 = non-null finite numeric value, 0 = null (or see stringOverrides). */
      readonly validBits: Uint8Array;
      /** Preserved non-numeric/text cells if a mixed column uses float64 encoding. */
      readonly textFallback?: ReadonlyMap<number, string>;
    }
  | {
      readonly kind: 'bool';
      readonly length: number;
      readonly valueBits: Uint8Array;
      readonly validBits: Uint8Array;
      readonly textFallback?: ReadonlyMap<number, string>;
    }
  | {
      readonly kind: 'dict-string';
      readonly length: number;
      /** Index 0 = null; 1..dict.length = index + 1 into dict. */
      readonly codes: Uint32Array;
      readonly dict: readonly string[];
    }
  | {
      readonly kind: 'raw-array';
      readonly length: number;
      readonly values: readonly CoreCell[];
    };

export interface SparseTextChunk {
  readonly indices: Uint32Array;
  readonly values: readonly string[];
}

export interface ColumnChunkSet {
  readonly columnId: string;
  readonly chunks: readonly ColumnChunkEncoding[];
  readonly displayTextChunks?: readonly (SparseTextChunk | null)[];
  readonly formulaChunks?: readonly (SparseTextChunk | null)[];
}

export interface ColumnStore {
  readonly rowCount: number;
  readonly chunkSize: number;
  readonly columns: Readonly<Record<string, ColumnChunkSet>>;
  readonly columnOrder: readonly string[];
}

function getBit(bits: Uint8Array, idx: number): boolean {
  return ((bits[idx >>> 3]! >>> (idx & 7)) & 1) === 1;
}

function setBit(bits: Uint8Array, idx: number): void {
  bits[idx >>> 3] = bits[idx >>> 3]! | (1 << (idx & 7));
}

function encodeSparseTextChunk(
  values: readonly (string | undefined)[] | undefined,
  start: number,
  end: number,
): SparseTextChunk | null {
  if (!values) {
    return null;
  }
  const indices: number[] = [];
  const texts: string[] = [];
  for (let i = start; i < end; i += 1) {
    const v = values[i];
    if (v !== undefined) {
      indices.push(i - start);
      texts.push(v);
    }
  }
  if (indices.length === 0) {
    return null;
  }
  return {
    indices: new Uint32Array(indices),
    values: texts,
  };
}

function lookupSparseText(chunk: SparseTextChunk | null | undefined, localIdx: number): string | undefined {
  if (!chunk || chunk.indices.length === 0) {
    return undefined;
  }
  // Binary search over sorted local indices
  let lo = 0;
  let hi = chunk.indices.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const val = chunk.indices[mid]!;
    if (val === localIdx) {
      return chunk.values[mid];
    }
    if (val < localIdx) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return undefined;
}

/**
 * Adaptive chunk encoder selecting Float64Array, bitset boolean, Uint32Array dictionary strings,
 * or raw mixed arrays per 65,536-row block.
 */
export function encodeColumnChunk(
  slice: readonly CoreCell[],
  start: number,
  end: number,
  _hintType?: CoreColumnType,
): ColumnChunkEncoding {
  const len = end - start;
  let numCount = 0;
  let boolCount = 0;
  let strCount = 0;

  for (let i = start; i < end; i += 1) {
    const v = slice[i];
    if (v === null || v === undefined) {
      continue;
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      numCount += 1;
    } else if (typeof v === 'boolean') {
      boolCount += 1;
    } else {
      strCount += 1;
    }
  }

  // Pure numeric (or all null numeric-friendly) chunk -> packed Float64Array + bitmask
  if (numCount > 0 && strCount === 0 && boolCount === 0) {
    const values = new Float64Array(len);
    const validBits = new Uint8Array(Math.ceil(len / 8));
    for (let i = 0; i < len; i += 1) {
      const v = slice[start + i];
      if (typeof v === 'number' && Number.isFinite(v)) {
        values[i] = v;
        setBit(validBits, i);
      } else {
        values[i] = Number.NaN;
      }
    }
    return { kind: 'float64', length: len, values, validBits };
  }

  // Pure boolean chunk -> 2-bit-per-row bitset
  if (boolCount > 0 && strCount === 0 && numCount === 0) {
    const valueBits = new Uint8Array(Math.ceil(len / 8));
    const validBits = new Uint8Array(Math.ceil(len / 8));
    for (let i = 0; i < len; i += 1) {
      const v = slice[start + i];
      if (typeof v === 'boolean') {
        setBit(validBits, i);
        if (v) {
          setBit(valueBits, i);
        }
      }
    }
    return { kind: 'bool', length: len, valueBits, validBits };
  }

  // Predominantly string (with optional nulls): check dictionary cardinality
  if (numCount === 0 && boolCount === 0) {
    const dictMap = new Map<string, number>();
    const dict: string[] = [];
    const codes = new Uint32Array(len);
    let bailOutToRaw = false;

    for (let i = 0; i < len; i += 1) {
      const v = slice[start + i];
      if (v === null || v === undefined) {
        codes[i] = 0;
        continue;
      }
      const s = String(v);
      let code = dictMap.get(s);
      if (code === undefined) {
        // High-cardinality check once past small chunk prefix: avoid dict bloat when > 70% unique
        if (dict.length > 4096 && dict.length / Math.max(1, i + 1) > 0.7) {
          bailOutToRaw = true;
          break;
        }
        dict.push(s);
        code = dict.length; // 1-based; 0 reserved for null
        dictMap.set(s, code);
      }
      codes[i] = code;
    }

    if (!bailOutToRaw) {
      return { kind: 'dict-string', length: len, codes, dict };
    }
  }

  return {
    kind: 'raw-array',
    length: len,
    values: slice.slice(start, end).map((v) => (v === undefined ? null : v)),
  };
}

export function buildColumnStore(
  columnOrder: readonly string[],
  columnsInput: Readonly<
    Record<
      string,
      {
        raw: readonly CoreCell[];
        displayText?: readonly (string | undefined)[];
        formula?: readonly (string | undefined)[];
        inferredType?: CoreColumnType;
      }
    >
  >,
  rowCount: number,
): ColumnStore {
  const columns: Record<string, ColumnChunkSet> = {};
  const numChunks = Math.max(0, Math.ceil(rowCount / COLUMN_CHUNK_SIZE));

  for (const colId of columnOrder) {
    const input = columnsInput[colId];
    if (!input) {
      continue;
    }
    const chunks: ColumnChunkEncoding[] = [];
    const dispChunks: (SparseTextChunk | null)[] = [];
    const formChunks: (SparseTextChunk | null)[] = [];
    let anyDisp = false;
    let anyForm = false;

    for (let c = 0; c < numChunks; c += 1) {
      const start = c * COLUMN_CHUNK_SIZE;
      const end = Math.min(rowCount, start + COLUMN_CHUNK_SIZE);
      chunks.push(encodeColumnChunk(input.raw, start, end, input.inferredType));

      const dc = encodeSparseTextChunk(input.displayText, start, end);
      if (dc) {
        anyDisp = true;
      }
      dispChunks.push(dc);

      const fc = encodeSparseTextChunk(input.formula, start, end);
      if (fc) {
        anyForm = true;
      }
      formChunks.push(fc);
    }

    columns[colId] = {
      columnId: colId,
      chunks,
      displayTextChunks: anyDisp ? dispChunks : undefined,
      formulaChunks: anyForm ? formChunks : undefined,
    };
  }

  return {
    rowCount,
    chunkSize: COLUMN_CHUNK_SIZE,
    columns,
    columnOrder: [...columnOrder],
  };
}

export function readCellFromChunk(chunk: ColumnChunkEncoding, localIdx: number): CoreCell {
  switch (chunk.kind) {
    case 'float64': {
      if (getBit(chunk.validBits, localIdx)) {
        return chunk.values[localIdx] ?? null;
      }
      return chunk.textFallback?.get(localIdx) ?? null;
    }
    case 'bool': {
      if (getBit(chunk.validBits, localIdx)) {
        return getBit(chunk.valueBits, localIdx);
      }
      return chunk.textFallback?.get(localIdx) ?? null;
    }
    case 'dict-string': {
      const code = chunk.codes[localIdx] ?? 0;
      return code === 0 ? null : (chunk.dict[code - 1] ?? null);
    }
    case 'raw-array':
      return chunk.values[localIdx] ?? null;
  }
}

export function getColumnStoreCell(
  store: ColumnStore,
  columnId: string,
  rowIndex: number,
): CoreCell {
  if (rowIndex < 0 || rowIndex >= store.rowCount) {
    return null;
  }
  const col = store.columns[columnId];
  if (!col) {
    return null;
  }
  const chunkIdx = Math.floor(rowIndex / store.chunkSize);
  const localIdx = rowIndex - chunkIdx * store.chunkSize;
  const chunk = col.chunks[chunkIdx];
  return chunk ? readCellFromChunk(chunk, localIdx) : null;
}

export function getColumnStoreDisplayText(
  store: ColumnStore,
  columnId: string,
  rowIndex: number,
): string | undefined {
  if (rowIndex < 0 || rowIndex >= store.rowCount) {
    return undefined;
  }
  const col = store.columns[columnId];
  if (!col?.displayTextChunks) {
    return undefined;
  }
  const chunkIdx = Math.floor(rowIndex / store.chunkSize);
  const localIdx = rowIndex - chunkIdx * store.chunkSize;
  return lookupSparseText(col.displayTextChunks[chunkIdx], localIdx);
}

export function getColumnStoreFormula(
  store: ColumnStore,
  columnId: string,
  rowIndex: number,
): string | undefined {
  if (rowIndex < 0 || rowIndex >= store.rowCount) {
    return undefined;
  }
  const col = store.columns[columnId];
  if (!col?.formulaChunks) {
    return undefined;
  }
  const chunkIdx = Math.floor(rowIndex / store.chunkSize);
  const localIdx = rowIndex - chunkIdx * store.chunkSize;
  return lookupSparseText(col.formulaChunks[chunkIdx], localIdx);
}

export function materializeColumnRaw(store: ColumnStore, columnId: string): CoreCell[] {
  const out = new Array<CoreCell>(store.rowCount);
  const col = store.columns[columnId];
  if (!col) {
    return out.fill(null);
  }
  let rowCursor = 0;
  for (const chunk of col.chunks) {
    if (chunk.kind === 'dict-string') {
      for (let i = 0; i < chunk.length; i += 1) {
        const code = chunk.codes[i]!;
        out[rowCursor++] = code === 0 ? null : (chunk.dict[code - 1] ?? null);
      }
    } else if (chunk.kind === 'float64') {
      for (let i = 0; i < chunk.length; i += 1) {
        out[rowCursor++] = getBit(chunk.validBits, i)
          ? (chunk.values[i] ?? null)
          : (chunk.textFallback?.get(i) ?? null);
      }
    } else if (chunk.kind === 'bool') {
      for (let i = 0; i < chunk.length; i += 1) {
        out[rowCursor++] = getBit(chunk.validBits, i)
          ? getBit(chunk.valueBits, i)
          : (chunk.textFallback?.get(i) ?? null);
      }
    } else {
      for (let i = 0; i < chunk.length; i += 1) {
        out[rowCursor++] = chunk.values[i] ?? null;
      }
    }
  }
  return out;
}

export function materializeSparseSidecar(
  chunks: readonly (SparseTextChunk | null)[] | undefined,
  rowCount: number,
  chunkSize: number,
): (string | undefined)[] | undefined {
  if (!chunks) {
    return undefined;
  }
  const out = new Array<string | undefined>(rowCount);
  for (let c = 0; c < chunks.length; c += 1) {
    const ch = chunks[c];
    if (!ch) {
      continue;
    }
    const base = c * chunkSize;
    for (let i = 0; i < ch.indices.length; i += 1) {
      out[base + ch.indices[i]!] = ch.values[i];
    }
  }
  return out;
}

/**
 * Estimates retained heap bytes for the chunked ColumnStore accurately.
 */
export function estimateColumnStoreBytes(store: ColumnStore): number {
  let bytes = 64 + store.columnOrder.length * 32;

  for (const colId of store.columnOrder) {
    const col = store.columns[colId];
    if (!col) {
      continue;
    }
    bytes += 64;
    for (const chunk of col.chunks) {
      switch (chunk.kind) {
        case 'float64':
          bytes += chunk.values.byteLength + chunk.validBits.byteLength + 32;
          if (chunk.textFallback) {
            for (const s of chunk.textFallback.values()) {
              bytes += 40 + s.length * 2;
            }
          }
          break;
        case 'bool':
          bytes += chunk.valueBits.byteLength + chunk.validBits.byteLength + 32;
          break;
        case 'dict-string': {
          bytes += chunk.codes.byteLength + 64;
          for (const entry of chunk.dict) {
            bytes += 24 + entry.length * 2;
          }
          break;
        }
        case 'raw-array': {
          bytes += chunk.length * 8 + 32;
          for (const v of chunk.values) {
            if (typeof v === 'string') {
              bytes += 24 + v.length * 2;
            }
          }
          break;
        }
      }
    }

    if (col.displayTextChunks) {
      for (const sc of col.displayTextChunks) {
        if (!sc) {
          continue;
        }
        bytes += sc.indices.byteLength + 24;
        for (const s of sc.values) {
          bytes += 24 + s.length * 2;
        }
      }
    }
    if (col.formulaChunks) {
      for (const sc of col.formulaChunks) {
        if (!sc) {
          continue;
        }
        bytes += sc.indices.byteLength + 24;
        for (const s of sc.values) {
          bytes += 24 + s.length * 2;
        }
      }
    }
  }

  return bytes;
}

/**
 * Streams every column and cell into a SHA-256 hasher cleanly without cloning rows.
 */
export function hashColumnStoreInto(hasher: Sha256Hasher, store: ColumnStore): void {
  hasher.updateString(`rows:${store.rowCount}|cols:${store.columnOrder.length}\n`);
  for (const colId of store.columnOrder) {
    hasher.updateString(`col:${colId}\n`);
    const col = store.columns[colId];
    if (!col) {
      continue;
    }
    for (const chunk of col.chunks) {
      for (let i = 0; i < chunk.length; i += 1) {
        const cell = readCellFromChunk(chunk, i);
        if (cell === null) {
          hasher.updateString('\u0000N');
        } else if (typeof cell === 'number') {
          hasher.updateString('\u0001D');
          hasher.updateNumber(cell);
        } else if (typeof cell === 'boolean') {
          hasher.updateString(cell ? '\u0002T' : '\u0002F');
        } else {
          hasher.updateString(`\u0003${cell.length}:${cell}`);
        }
      }
    }
  }
}
