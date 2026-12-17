import type { Cell, ColumnId, ColumnType } from '../types';
import type { ColumnarDataset } from '../import/types';

export type CleaningOperationType =
  | 'trim'
  | 'collapse-whitespace'
  | 'change-case'
  | 'unicode-normalize'
  | 'remove-characters'
  | 'find-replace'
  | 'normalize-placeholders'
  | 'remove-blank-rows'
  | 'remove-empty-columns'
  | 'deduplicate'
  | 'standardize-number'
  | 'standardize-date'
  | 'rename-column'
  | 'reorder-columns'
  | 'remove-column'
  | 'derived-column'
  | 'confirm-type';

export type CleaningOperationGroup =
  | 'Text'
  | 'Empty values'
  | 'Duplicates'
  | 'Numbers'
  | 'Dates'
  | 'Columns';

export interface TrimConfig {
  mode: 'both' | 'leading' | 'trailing';
}

export interface CollapseWhitespaceConfig {
  collapseNewlines: boolean;
}

export interface ChangeCaseConfig {
  mode: 'lower' | 'upper' | 'title' | 'sentence';
}

export interface UnicodeNormalizeConfig {
  form: 'NFC' | 'NFKC';
}

export interface RemoveCharactersConfig {
  mode: 'preset' | 'custom-chars' | 'regex';
  preset?: 'digits' | 'punctuation' | 'non-ascii' | 'control';
  customChars?: string;
  regexPattern?: string;
  regexFlags?: string;
}

export interface FindReplaceConfig {
  find: string;
  replace: string;
  useRegex: boolean;
  caseSensitive: boolean;
  replaceAll: boolean;
}

export interface NormalizePlaceholdersConfig {
  tokens: string[];
  caseSensitive: boolean;
  action: 'to-empty' | 'keep';
}

export interface DeduplicateConfig {
  scope: 'all-columns' | 'selected-columns';
  resolution: 'keep-first' | 'keep-last' | 'manual';
  /** Map from groupKey -> explicitly retained original 0-based row indices when resolution === 'manual'. */
  manualKeepByGroup?: Record<string, number[]>;
}

export interface StandardizeNumberConfig {
  thousandsSeparator: ',' | '.' | ' ' | 'none';
  decimalSeparator: '.' | ',';
  stripCurrency: boolean;
  outputMode: 'number' | 'fixed-2';
}

export type DateFormatPattern =
  | 'auto-strict'
  | 'YYYY-MM-DD'
  | 'MM/DD/YYYY'
  | 'DD/MM/YYYY'
  | 'DD-MM-YYYY'
  | 'MM-DD-YYYY'
  | 'MMM DD, YYYY'
  | 'EXCEL_SERIAL';

export interface StandardizeDateConfig {
  sourceFormat: DateFormatPattern;
  targetFormat: Exclude<DateFormatPattern, 'auto-strict' | 'EXCEL_SERIAL'>;
}

export interface RenameColumnConfig {
  newName: string;
}

export interface ReorderColumnsConfig {
  orderedColumnIds: ColumnId[];
}

export type DerivedRule =
  | {
      kind: 'concatenate';
      sourceColumnIds: ColumnId[];
      separator: string;
    }
  | {
      kind: 'extract-left';
      sourceColumnId: ColumnId;
      count: number;
    }
  | {
      kind: 'extract-right';
      sourceColumnId: ColumnId;
      count: number;
    }
  | {
      kind: 'split-delimiter';
      sourceColumnId: ColumnId;
      delimiter: string;
      partIndex: number;
    }
  | {
      kind: 'constant';
      value: string;
    }
  | {
      kind: 'coalesce';
      sourceColumnIds: ColumnId[];
      fallback: string;
    };

export interface DerivedColumnConfig {
  newColumnName: string;
  rule: DerivedRule;
}

export interface ConfirmTypeConfig {
  targetType: 'string' | 'number' | 'date' | 'identifier';
}

export type CleaningOperationConfig =
  | TrimConfig
  | CollapseWhitespaceConfig
  | ChangeCaseConfig
  | UnicodeNormalizeConfig
  | RemoveCharactersConfig
  | FindReplaceConfig
  | NormalizePlaceholdersConfig
  | Record<string, never>
  | DeduplicateConfig
  | StandardizeNumberConfig
  | StandardizeDateConfig
  | RenameColumnConfig
  | ReorderColumnsConfig
  | DerivedColumnConfig
  | ConfirmTypeConfig;

export interface CleaningStepStats {
  affectedCount: number;
  unchangedCount: number;
  unparseableCount: number;
  ambiguousCount: number;
  removedRowCount: number;
  removedColumnCount: number;
}

export interface CleaningTransformation {
  id: string;
  operationType: CleaningOperationType;
  targetColumnIds: ColumnId[];
  config: Record<string, unknown>;
  createdAt: number;
  status: 'applied' | 'skipped';
  stats: CleaningStepStats;
  summary: string;
}

export interface PreviewDiffSample {
  rowNumber: number; // 1-based original row index
  columnId: ColumnId;
  columnName: string;
  before: string;
  after: string;
  /** Highlight slices inside `after` string representing characters changed/added. */
  changedRanges: Array<[number, number]>;
}

export interface CleaningRowIssue {
  originalRowIndex: number; // 0-based original row index
  columnId: ColumnId;
  columnName: string;
  rawValue: string;
  category: 'unparseable' | 'ambiguous';
  detail: string;
}

export interface DuplicateGroup {
  groupKey: string;
  /** Row indices inside current derived dataset (0-based). */
  currentRowIndices: number[];
  /** Original 0-based row indices for lineage tracking. */
  originalRowIndices: number[];
  previewLabel: string;
}

export interface CandidateDateFormatStat {
  format: Exclude<DateFormatPattern, 'auto-strict'>;
  count: number;
  example: string;
}

export interface CleaningPreviewResult {
  operationType: CleaningOperationType;
  targetColumnIds: ColumnId[];
  stats: CleaningStepStats;
  samples: PreviewDiffSample[];
  issues: CleaningRowIssue[];
  duplicateGroups: DuplicateGroup[];
  candidateDateFormats: CandidateDateFormatStat[];
  changedCellKeys: string[];
  summary: string;
  error?: string;
}

export interface RemovedRowRecord {
  originalRowIndex: number;
  stepId: string;
  stepSummary: string;
  reason: 'blank-row' | 'duplicate';
  values: Record<ColumnId, Cell>;
  columnHeaders: Record<ColumnId, string>;
}

export interface DerivedDatasetResult {
  dataset: ColumnarDataset;
  /** Maps current row index -> original 0-based row index from imported dataset. */
  rowOriginIndices: number[];
  removedRows: RemovedRowRecord[];
  rowsRequiringReview: CleaningRowIssue[];
  /** Keys formatted as `${originalRowIndex}:${columnId}` for subtle grid tinting. */
  changedCellKeys: string[];
  /** Keys touched specifically by the most recent applied step (for cobalt flash). */
  lastAppliedCellKeys: string[];
  stepStatsByStepId: Record<string, CleaningStepStats>;
}

export interface SuggestedFix {
  id: string;
  title: string;
  detail: string;
  operationType: CleaningOperationType;
  targetColumnIds: ColumnId[];
  config: Record<string, unknown>;
}

export interface RecipeColumnRef {
  displayName: string;
  type: ColumnType;
}

export interface RecipeStep {
  operationType: CleaningOperationType;
  targetColumnNames: string[];
  targetColumnTypes: ColumnType[];
  config: Record<string, unknown>;
}

export interface CleaningRecipe {
  id: string;
  version: 1;
  name: string;
  createdAt: number;
  updatedAt: number;
  compatibilityNotes: string;
  sourceColumns: RecipeColumnRef[];
  steps: RecipeStep[];
}
