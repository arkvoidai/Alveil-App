import type {
  Column,
  ColumnId,
  Dataset,
  DatasetId,
  ImportWarning,
} from '../../engine/types';
import type { ColumnarDataset, ColumnStorage } from '../../engine/import/types';
import {
  buildColumnStore,
  materializeColumnRaw,
  materializeSparseSidecar,
} from '../model/ColumnStore';
import {
  createDatasetVersion,
  type DatasetVersion,
} from '../model/DatasetVersion';
import type { VersionLineage } from '../model/Lineage';
import type {
  ColumnDef,
  CoreCell,
  CoreWarning,
  CoreWarningCode,
  RootOriginMeta,
} from '../model/types';

export function datasetVersionToColumnarDataset(
  version: DatasetVersion,
  datasetIdOverride?: DatasetId,
): ColumnarDataset {
  const dsId = (datasetIdOverride ?? version.id) as DatasetId;
  const columns: Column[] = version.schema.map((col) => ({
    id: col.id as ColumnId,
    originalName: col.originalName,
    displayName: col.displayName,
    position: col.position,
    inferredType: col.inferredType,
    confirmedType: col.confirmedType,
    nullCount: col.nullCount,
    sampleValues: col.sampleValues.map((s) => ({ raw: s })),
  }));

  const columnsById: Record<ColumnId, ColumnStorage> = {} as Record<
    ColumnId,
    ColumnStorage
  >;
  for (const col of version.schema) {
    const colId = col.id as ColumnId;
    const chunkSet = version.store.columns[col.id];
    const displayText = materializeSparseSidecar(
      chunkSet?.displayTextChunks,
      version.rowCount,
      version.store.chunkSize,
    );
    const formula = materializeSparseSidecar(
      chunkSet?.formulaChunks,
      version.rowCount,
      version.store.chunkSize,
    );
    columnsById[colId] = {
      columnId: colId,
      raw: materializeColumnRaw(version.store, col.id),
      displayText,
      formula,
    };
  }

  const format: Dataset['format'] =
    version.origin.format === 'xlsx' || version.origin.format === 'tsv'
      ? version.origin.format
      : 'csv';

  const importedVia: Dataset['provenance']['importedVia'] =
    version.origin.importedVia === 'connector'
      ? 'file-picker'
      : version.origin.importedVia;

  const meta: Dataset = {
    id: dsId,
    sourceFilename: version.origin.filename,
    format,
    sheetName: version.origin.sheetName,
    columns,
    rowCount: version.rowCount,
    createdAt: version.createdAt,
    warnings: version.warnings.map(
      (w): ImportWarning => ({
        id: w.id,
        code: (w.code === 'NOTICE' ? 'JAGGED_ROWS' : w.code) as ImportWarning['code'],
        message: w.message,
      }),
    ),
    provenance: {
      byteSize: version.origin.byteSize,
      lastModifiedAt: version.origin.lastModifiedAt,
      delimiter: version.origin.delimiter,
      encoding: version.origin.encoding,
      importedVia,
    },
  };

  return {
    meta,
    columnsById,
    columnOrder: [...version.store.columnOrder] as ColumnId[],
    rowCount: version.rowCount,
  };
}

export function columnarDatasetToDatasetVersion(params: {
  dataset: ColumnarDataset;
  versionId: string;
  label: string;
  parentIds: readonly string[];
  rootVersionId?: string;
  operationRunId?: string | null;
  lineage: VersionLineage;
  originOverride?: RootOriginMeta;
  headerRowIndex?: number;
  createdAt?: number;
}): DatasetVersion {
  const { dataset } = params;
  const origin: RootOriginMeta = params.originOverride ?? {
    filename: dataset.meta.sourceFilename,
    sheetName: dataset.meta.sheetName,
    format: dataset.meta.format,
    headerRowIndex: params.headerRowIndex ?? 0,
    byteSize: dataset.meta.provenance.byteSize,
    lastModifiedAt: dataset.meta.provenance.lastModifiedAt,
    delimiter: dataset.meta.provenance.delimiter,
    encoding: dataset.meta.provenance.encoding,
    importedVia: dataset.meta.provenance.importedVia,
  };

  const schema: ColumnDef[] = dataset.meta.columns.map((col) => ({
    id: col.id,
    originalName: col.originalName,
    displayName: col.displayName,
    position: col.position,
    inferredType: col.inferredType,
    confirmedType: col.confirmedType,
    nullCount: col.nullCount,
    rawPreserved: true,
    sampleValues: col.sampleValues.map((s): CoreCell => s.raw),
  }));

  const storeInput: Record<
    string,
    {
      raw: readonly CoreCell[];
      displayText?: readonly (string | undefined)[];
      formula?: readonly (string | undefined)[];
      inferredType: ColumnDef['inferredType'];
    }
  > = {};

  for (const col of schema) {
    const colStorage = dataset.columnsById[col.id as ColumnId];
    storeInput[col.id] = {
      raw: colStorage?.raw ?? [],
      displayText: colStorage?.displayText,
      formula: colStorage?.formula,
      inferredType: col.inferredType,
    };
  }

  const store = buildColumnStore(
    dataset.columnOrder,
    storeInput,
    dataset.rowCount,
  );

  const warnings: CoreWarning[] = dataset.meta.warnings.map((w) => ({
    id: w.id,
    code: w.code as CoreWarningCode,
    message: w.message,
  }));

  return createDatasetVersion({
    id: params.versionId,
    parentIds: params.parentIds,
    rootVersionId: params.rootVersionId ?? params.versionId,
    operationRunId: params.operationRunId ?? null,
    label: params.label,
    origin,
    createdAt: params.createdAt ?? dataset.meta.createdAt,
    schema,
    store,
    lineage: params.lineage,
    warnings,
  });
}
