/**
 * ALVEIL Core Domain & Worker Contract Types
 *
 * Design invariants:
 * 1. Columns are always referenced by stable `ColumnId`, never by display name.
 * 2. Raw cell values (`Cell`) are preserved alongside optional `displayText` (e.g. XLSX formatted values).
 * 3. All worker messages include `requestId` for multiplexing and cancellation.
 */

export type BrandId<T extends string> = string & { readonly __brand: T };

export type DatasetId = BrandId<'DatasetId'>;
export type ColumnId = BrandId<'ColumnId'>;
export type RowId = BrandId<'RowId'>;
export type TransformationId = BrandId<'TransformationId'>;
export type ReconciliationRunId = BrandId<'ReconciliationRunId'>;
export type ValidationIssueId = BrandId<'ValidationIssueId'>;
export type ExportManifestId = BrandId<'ExportManifestId'>;

/** Raw primitive cell value preserved at import time. */
export type Cell = string | number | boolean | null;

/** Preserves both the raw parsed value and optional spreadsheet display text (e.g. XLSX number formats). */
export interface CellValue {
  raw: Cell;
  displayText?: string;
}

export type DatasetFormat = 'csv' | 'tsv' | 'xlsx' | 'xls' | 'ods' | 'json';

export type ColumnType =
  | 'string'
  | 'number'
  | 'integer'
  | 'currency'
  | 'date'
  | 'boolean'
  | 'email'
  | 'identifier'
  | 'unknown';

export type ImportWarningCode =
  | 'ENCODING_FALLBACK'
  | 'MERGED_CELLS_FLATTENED'
  | 'FORMULA_CACHED_VALUE'
  | 'JAGGED_ROWS'
  | 'TRUNCATED_PREVIEW'
  | 'EMPTY_HEADER_RENAMED';

export interface ImportWarning {
  id: string;
  code: ImportWarningCode;
  message: string;
  rowIndex?: number;
  columnId?: ColumnId;
}

export interface DatasetProvenance {
  byteSize: number;
  lastModifiedAt?: number;
  delimiter?: string;
  encoding?: string;
  importedVia: 'file-picker' | 'dropzone' | 'sample';
}

export interface Column {
  id: ColumnId;
  originalName: string;
  displayName: string;
  position: number;
  inferredType: ColumnType;
  confirmedType: ColumnType | null;
  nullCount: number;
  sampleValues: CellValue[];
}

export interface Dataset {
  id: DatasetId;
  sourceFilename: string;
  format: DatasetFormat;
  sheetName: string | null;
  columns: Column[];
  rowCount: number;
  createdAt: number;
  warnings: ImportWarning[];
  provenance: DatasetProvenance;
}

/** Row cells keyed strictly by stable ColumnId. */
export interface DatasetRow {
  rowId: RowId;
  rowIndex: number;
  cells: Record<ColumnId, CellValue>;
}

export type TransformationKind =
  | 'trim-whitespace'
  | 'collapse-spaces'
  | 'normalize-case'
  | 'parse-number'
  | 'parse-currency'
  | 'parse-date'
  | 'find-replace'
  | 'rename-column'
  | 'drop-column'
  | 'deduplicate-rows'
  | 'fill-missing';

export interface Transformation {
  id: TransformationId;
  datasetId: DatasetId;
  kind: TransformationKind;
  targetColumnIds: ColumnId[];
  params: Record<string, string | number | boolean | null>;
  createdAt: number;
  affectedRowCount: number;
  reversible: boolean;
  summary: string;
}

export interface KeyNormalizationRule {
  trim: boolean;
  caseInsensitive: boolean;
  stripPunctuation: boolean;
  collapseWhitespace: boolean;
}

export interface KeyMappingPair {
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  normalization: KeyNormalizationRule;
}

export interface ValueComparisonPair {
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  numericTolerance?: number;
  caseSensitive?: boolean;
  ignoreWhitespace?: boolean;
}

export interface MatchConfiguration {
  leftDatasetId: DatasetId;
  rightDatasetId: DatasetId;
  keyMappings: KeyMappingPair[];
  valueComparisons: ValueComparisonPair[];
  duplicateHandling: 'flag-all' | 'first-wins' | 'mark-ambiguous';
}

export type ReconciliationCategory =
  | 'match'
  | 'differs'
  | 'only-in-A'
  | 'only-in-B'
  | 'duplicate'
  | 'ambiguous'
  | 'missing-key';

export interface CellDiff {
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  leftValue: CellValue;
  rightValue: CellValue;
  numericDelta?: number;
}

export interface ReconciliationRowResult {
  id: string;
  category: ReconciliationCategory;
  compositeKey: string | null;
  leftRowId: RowId | null;
  rightRowId: RowId | null;
  diffs: CellDiff[];
}

export interface ReconciliationRun {
  id: ReconciliationRunId;
  config: MatchConfiguration;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  startedAt: number;
  completedAt?: number;
  counts: Record<ReconciliationCategory, number>;
  resultsPreview?: ReconciliationRowResult[];
  errorMessage?: string;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export type ValidationRuleKind =
  | 'required'
  | 'unique'
  | 'type-match'
  | 'numeric-range'
  | 'regex'
  | 'allowed-values';

export interface ValidationIssue {
  id: ValidationIssueId;
  datasetId: DatasetId;
  columnId: ColumnId;
  rowId: RowId;
  rowIndex: number;
  ruleKind: ValidationRuleKind;
  severity: ValidationSeverity;
  message: string;
  value: CellValue;
}

export interface ExportManifest {
  id: ExportManifestId;
  createdAt: number;
  format: 'csv' | 'xlsx' | 'json';
  filename: string;
  sourceDatasetIds: DatasetId[];
  transformationIds: TransformationId[];
  reconciliationRunId?: ReconciliationRunId;
  exportedColumnIds: ColumnId[];
  rowCount: number;
  warnings: string[];
}

/* ==========================================================================
   Web Worker Typed Message Contract
   ========================================================================== */

export interface WorkerProgressPayload {
  stage: 'parsing' | 'inferring' | 'transforming' | 'validating' | 'reconciling' | 'exporting';
  processedRows: number;
  totalRows: number | null;
  percent: number;
}

export type WorkerRequest =
  | {
      type: 'import-file';
      requestId: string;
      filename: string;
      buffer: ArrayBuffer;
      sheetName?: string;
      delimiter?: string;
    }
  | {
      type: 'apply-transformation';
      requestId: string;
      datasetId: DatasetId;
      transformation: Transformation;
    }
  | {
      type: 'run-validation';
      requestId: string;
      datasetId: DatasetId;
      columnIds: ColumnId[];
    }
  | {
      type: 'run-reconciliation';
      requestId: string;
      runId: ReconciliationRunId;
      config: MatchConfiguration;
    }
  | {
      type: 'build-export';
      requestId: string;
      datasetId: DatasetId;
      format: ExportManifest['format'];
      columnIds: ColumnId[];
    }
  | {
      type: 'cancel';
      requestId: string;
    };

export type WorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      progress: WorkerProgressPayload;
    }
  | {
      type: 'import-complete';
      requestId: string;
      dataset: Dataset;
      previewRows: DatasetRow[];
    }
  | {
      type: 'transformation-complete';
      requestId: string;
      datasetId: DatasetId;
      transformation: Transformation;
      affectedRowCount: number;
    }
  | {
      type: 'validation-complete';
      requestId: string;
      datasetId: DatasetId;
      issues: ValidationIssue[];
    }
  | {
      type: 'reconciliation-complete';
      requestId: string;
      run: ReconciliationRun;
    }
  | {
      type: 'export-complete';
      requestId: string;
      manifest: ExportManifest;
      bytes: Uint8Array;
    }
  | {
      type: 'cancelled';
      requestId: string;
    }
  | {
      type: 'error';
      requestId: string;
      code: string;
      message: string;
    };
