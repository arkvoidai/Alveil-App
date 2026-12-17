import type {
  Cell,
  Column,
  ColumnId,
  ColumnType,
  Dataset,
  DatasetFormat,
  ImportWarning,
} from '../types';

export type CsvDelimiterOption = 'auto' | ',' | ';' | '\t' | '|';
export type EncodingOption = 'auto' | 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

export interface ColumnStorage {
  columnId: ColumnId;
  raw: Cell[];
  displayText?: (string | undefined)[];
  formula?: (string | undefined)[];
}

export interface ColumnarDataset {
  meta: Dataset;
  columnsById: Record<ColumnId, ColumnStorage>;
  columnOrder: ColumnId[];
  rowCount: number;
}

export interface SheetCandidate {
  sheetName: string;
  estimatedRows: number;
  estimatedCols: number;
  previewRows: Cell[][];
  previewDisplayText?: (string | undefined)[][];
  previewFormulas?: (string | undefined)[][];
  suggestedHeaderRow: number;
  hasFormulas: boolean;
  hasMergedCells: boolean;
  isBlank: boolean;
}

export interface HeaderEditItem {
  position: number;
  originalName: string;
  resolvedName: string;
  issue: 'ok' | 'empty' | 'duplicate';
}

export interface ParsedFileInspection {
  fileId: string;
  filename: string;
  format: DatasetFormat;
  byteSize: number;
  lastModifiedAt: number;
  detectedDelimiter?: string;
  detectedEncoding?: string;
  sheets: SheetCandidate[];
  warnings: ImportWarning[];
}

export interface ImportFinalizationSheetConfig {
  sheetName: string;
  headerRowIndex: number;
  columnNames: string[];
}

export interface ColumnProfile {
  datasetId: string;
  columnId: ColumnId;
  totalRows: number;
  nullCount: number;
  distinctCount: number;
  duplicateCount: number;
  inferredType: ColumnType;
  confidence: number;
  topValues: Array<{ value: string; count: number }>;
  minValue: string | null;
  maxValue: string | null;
  mixedTypes: boolean;
  detectedTypesBreakdown: Partial<Record<ColumnType, number>>;
  hasLeadingZeros: boolean;
  possibleDateFormats: string[];
  formulaCount: number;
}

export interface ImportErrorPayload {
  code:
    | 'UNSUPPORTED_FORMAT'
    | 'MACRO_REJECTED'
    | 'ZIP_BOMB_REJECTED'
    | 'EMPTY_FILE'
    | 'PARSE_FAILED'
    | 'CANCELLED';
  filename: string;
  sheetName?: string;
  whatHappened: string;
  sourceUnchangedNote: string;
  nextStep: string;
}

export class AlveilImportError extends Error {
  public readonly payload: ImportErrorPayload;

  constructor(payload: ImportErrorPayload) {
    super(payload.whatHappened);
    this.name = 'AlveilImportError';
    this.payload = payload;
  }
}

export function createColumnarDataset(
  meta: Dataset,
  columns: Column[],
  storage: Record<ColumnId, ColumnStorage>,
): ColumnarDataset {
  return {
    meta: {
      ...meta,
      columns,
    },
    columnsById: storage,
    columnOrder: columns.map((c) => c.id),
    rowCount: meta.rowCount,
  };
}
