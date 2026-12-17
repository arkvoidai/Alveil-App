import type { ColumnStore } from '../core/model/ColumnStore';
import {
  createDatasetVersion,
  type DatasetVersion,
} from '../core/model/DatasetVersion';
import type { VersionLineage } from '../core/model/Lineage';
import type {
  ColumnDef,
  CoreWarning,
  RootOriginMeta,
} from '../core/model/types';

export interface SerializedDatasetVersion {
  readonly id: string;
  readonly parentIds: readonly string[];
  readonly rootVersionId: string;
  readonly operationRunId: string | null;
  readonly label: string;
  readonly origin: RootOriginMeta;
  readonly createdAt: number;
  readonly schema: readonly ColumnDef[];
  readonly store: ColumnStore;
  readonly lineage: VersionLineage;
  readonly warnings: readonly CoreWarning[];
  readonly cachedHash?: string;
}

export function serializeDatasetVersion(
  version: DatasetVersion,
): SerializedDatasetVersion {
  return {
    id: version.id,
    parentIds: version.parentIds,
    rootVersionId: version.rootVersionId,
    operationRunId: version.operationRunId,
    label: version.label,
    origin: version.origin,
    createdAt: version.createdAt,
    schema: version.schema,
    store: version.store,
    lineage: version.lineage,
    warnings: version.warnings,
    cachedHash: version.getContentHash(),
  };
}

export function deserializeDatasetVersion(
  ser: SerializedDatasetVersion,
): DatasetVersion {
  return createDatasetVersion({
    id: ser.id,
    parentIds: ser.parentIds,
    rootVersionId: ser.rootVersionId,
    operationRunId: ser.operationRunId,
    label: ser.label,
    origin: ser.origin,
    createdAt: ser.createdAt,
    schema: ser.schema,
    store: ser.store,
    lineage: ser.lineage,
    warnings: ser.warnings,
    precomputedHash: ser.cachedHash,
  });
}
