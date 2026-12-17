import {
  buildColumnStore,
  estimateColumnStoreBytes,
  getColumnStoreCell,
  hashColumnStoreInto,
  type ColumnStore,
} from './ColumnStore';
import { Sha256Hasher } from './hash';
import {
  estimateLineageBytes,
  traceRow as traceRowCore,
  type MinimalVersionForTrace,
  type RowTraceResult,
  type VersionLineage,
} from './Lineage';
import type {
  ColumnDef,
  CoreCell,
  CoreWarning,
  RootOriginMeta,
} from './types';

export interface DatasetVersion {
  readonly id: string;
  readonly parentIds: readonly string[];
  readonly rootVersionId: string;
  readonly operationRunId: string | null;
  readonly label: string;
  readonly origin: RootOriginMeta;
  readonly createdAt: number;
  readonly schema: readonly ColumnDef[];
  readonly rowCount: number;
  readonly store: ColumnStore;
  readonly lineage: VersionLineage;
  readonly warnings: readonly CoreWarning[];
  /** Lazy deterministic SHA-256 content digest across schema + columnar storage. */
  getContentHash(): string;
  getCell(columnId: string, rowIndex: number): CoreCell;
  getRowRecord(rowIndex: number): Record<string, CoreCell>;
  estimateMemoryBytes(): number;
}

export interface CreateDatasetVersionInput {
  id: string;
  parentIds: readonly string[];
  rootVersionId?: string;
  operationRunId?: string | null;
  label: string;
  origin: RootOriginMeta;
  createdAt: number;
  schema: readonly ColumnDef[];
  store: ColumnStore;
  lineage: VersionLineage;
  warnings?: readonly CoreWarning[];
  precomputedHash?: string;
}

export function computeDatasetContentHash(
  schema: readonly ColumnDef[],
  store: ColumnStore,
): string {
  const hasher = new Sha256Hasher();
  hasher.updateString(`schema:${schema.length}\n`);
  for (const col of schema) {
    hasher.updateString(
      `${col.id}|${col.displayName}|${col.inferredType}|${col.confirmedType ?? ''}|${col.position}\n`,
    );
  }
  hashColumnStoreInto(hasher, store);
  return hasher.digestHex();
}

export function createDatasetVersion(input: CreateDatasetVersionInput): DatasetVersion {
  let cachedHash = input.precomputedHash;
  const schema = input.schema;
  const store = input.store;

  return {
    id: input.id,
    parentIds: [...input.parentIds],
    rootVersionId: input.rootVersionId ?? input.id,
    operationRunId: input.operationRunId ?? null,
    label: input.label,
    origin: input.origin,
    createdAt: input.createdAt,
    schema,
    rowCount: store.rowCount,
    store,
    lineage: input.lineage,
    warnings: input.warnings ?? [],
    getContentHash(): string {
      if (cachedHash === undefined) {
        cachedHash = computeDatasetContentHash(schema, store);
      }
      return cachedHash;
    },
    getCell(columnId: string, rowIndex: number): CoreCell {
      return getColumnStoreCell(store, columnId, rowIndex);
    },
    getRowRecord(rowIndex: number): Record<string, CoreCell> {
      const rec: Record<string, CoreCell> = {};
      for (const col of schema) {
        rec[col.displayName] = getColumnStoreCell(store, col.id, rowIndex);
      }
      return rec;
    },
    estimateMemoryBytes(): number {
      return (
        256 +
        schema.length * 128 +
        estimateColumnStoreBytes(store) +
        estimateLineageBytes(input.lineage)
      );
    },
  };
}

/**
 * Convenience builder for tests and adapters turning row/column vectors directly into an immutable DatasetVersion.
 */
export function buildRootDatasetVersion(params: {
  id: string;
  label: string;
  origin: RootOriginMeta;
  createdAt: number;
  columns: readonly ColumnDef[];
  columnData: Readonly<
    Record<
      string,
      {
        raw: readonly CoreCell[];
        displayText?: readonly (string | undefined)[];
        formula?: readonly (string | undefined)[];
      }
    >
  >;
  rowCount: number;
  warnings?: readonly CoreWarning[];
}): DatasetVersion {
  const columnOrder = params.columns.map((c) => c.id);
  const storeInput: Record<
    string,
    {
      raw: readonly CoreCell[];
      displayText?: readonly (string | undefined)[];
      formula?: readonly (string | undefined)[];
      inferredType: ColumnDef['inferredType'];
    }
  > = {};

  for (const col of params.columns) {
    const colVec = params.columnData[col.id];
    storeInput[col.id] = {
      raw: colVec?.raw ?? new Array<CoreCell>(params.rowCount).fill(null),
      displayText: colVec?.displayText,
      formula: colVec?.formula,
      inferredType: col.inferredType,
    };
  }

  const store = buildColumnStore(columnOrder, storeInput, params.rowCount);
  return createDatasetVersion({
    id: params.id,
    parentIds: [],
    rootVersionId: params.id,
    operationRunId: null,
    label: params.label,
    origin: params.origin,
    createdAt: params.createdAt,
    schema: params.columns,
    store,
    lineage: { kind: 'root', origin: params.origin },
    warnings: params.warnings ?? [],
  });
}

export class InMemoryVersionStore {
  private readonly versions = new Map<string, DatasetVersion>();

  public put(version: DatasetVersion): DatasetVersion {
    this.versions.set(version.id, version);
    return version;
  }

  public get(versionId: string): DatasetVersion | undefined {
    return this.versions.get(versionId);
  }

  public has(versionId: string): boolean {
    return this.versions.has(versionId);
  }

  public delete(versionId: string): boolean {
    return this.versions.delete(versionId);
  }

  public list(): DatasetVersion[] {
    return Array.from(this.versions.values());
  }

  public clear(): void {
    this.versions.clear();
  }

  public traceRow(versionId: string, rowIndex: number): RowTraceResult {
    return traceRowCore(
      (id): MinimalVersionForTrace | undefined => {
        const v = this.versions.get(id);
        if (!v) {
          return undefined;
        }
        return {
          id: v.id,
          label: v.label,
          lineage: v.lineage,
          origin: v.origin,
          getCellRecord: (idx) => v.getRowRecord(idx),
        };
      },
      versionId,
      rowIndex,
    );
  }
}
