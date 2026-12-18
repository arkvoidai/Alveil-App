export type CoreCell = string | number | boolean | null;

export type CoreColumnType =
  | 'string'
  | 'number'
  | 'integer'
  | 'currency'
  | 'date'
  | 'boolean'
  | 'email'
  | 'identifier'
  | 'unknown';

export type CoreWarningCode =
  | 'ENCODING_FALLBACK'
  | 'MERGED_CELLS_FLATTENED'
  | 'FORMULA_CACHED_VALUE'
  | 'JAGGED_ROWS'
  | 'TRUNCATED_PREVIEW'
  | 'EMPTY_HEADER_RENAMED'
  | 'NOTICE';

export interface CoreWarning {
  readonly id: string;
  readonly code: CoreWarningCode;
  readonly message: string;
  readonly rowIndex?: number;
  readonly columnId?: string;
}

export interface ColumnDef {
  readonly id: string;
  readonly originalName: string;
  readonly displayName: string;
  readonly position: number;
  readonly inferredType: CoreColumnType;
  readonly confirmedType: CoreColumnType | null;
  readonly nullCount: number;
  readonly rawPreserved: boolean;
  readonly sampleValues: readonly CoreCell[];
}

export interface RootOriginMeta {
  readonly filename: string;
  readonly format: 'csv' | 'tsv' | 'xlsx' | 'xls' | 'ods' | 'json';
  readonly sheetName: string | null;
  readonly headerRowIndex: number;
  readonly byteSize: number;
  readonly lastModifiedAt?: number;
  readonly delimiter?: string;
  readonly encoding?: string;
  readonly importedVia: 'file-picker' | 'dropzone' | 'sample' | 'connector';
}

export interface StructuredPlatformErrorPayload {
  readonly code: string;
  readonly title: string;
  readonly whatHappened: string;
  readonly whatIsUntouched: string;
  readonly nextStep: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export class PlatformError extends Error {
  public readonly payload: StructuredPlatformErrorPayload;

  constructor(payload: StructuredPlatformErrorPayload) {
    super(payload.whatHappened);
    this.name = 'PlatformError';
    this.payload = payload;
  }
}
