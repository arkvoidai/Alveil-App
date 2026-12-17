import type { ColumnId, ColumnType, DatasetId, ReconciliationCategory } from '../types';
import type { DateFormatPattern } from '../cleaning/types';

export const ALVEIL_SOFTWARE_VERSION = 'ALVEIL 0.5.0';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

export interface ColumnMappingSuggestion {
  id: string;
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  confidence: ConfidenceLevel;
  score: number;
  reason: string;
}

export interface MappedColumnPair {
  id: string;
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  leftColumnName: string;
  rightColumnName: string;
  confidence?: ConfidenceLevel;
  accepted: boolean;
}

export interface KeyPartNormalisation {
  trimSpaces: boolean;
  collapseSpaces: boolean;
  ignoreCapitals: boolean;
  removeLeadingZeros: boolean;
  standardizeNumbers: {
    enabled: boolean;
    thousandsSeparator: ',' | '.' | ' ' | 'none';
    decimalSeparator: '.' | ',';
  };
  standardizeDates: {
    enabled: boolean;
    sourceFormat: DateFormatPattern;
  };
}

export function createDefaultKeyNormalisation(): KeyPartNormalisation {
  return {
    trimSpaces: false,
    collapseSpaces: false,
    ignoreCapitals: false,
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
}

export interface KeyPartConfig {
  id: string;
  mappingId: string;
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  leftColumnName: string;
  rightColumnName: string;
  normalisation: KeyPartNormalisation;
}

export type ComparisonRuleMode =
  | 'exact'
  | 'ignore-capitals'
  | 'ignore-spaces'
  | 'number-tolerance'
  | 'date-format';

export interface ComparisonColumnRule {
  id: string;
  mappingId: string;
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  leftColumnName: string;
  rightColumnName: string;
  leftType: ColumnType;
  rightType: ColumnType;
  looksLikeMoney: boolean;
  rule: ComparisonRuleMode;
  toleranceKind: 'absolute' | 'relative';
  toleranceValue: number;
  thousandsSeparator: ',' | '.' | ' ' | 'none';
  decimalSeparator: '.' | ',';
  stripCurrency: boolean;
  dateSourceFormat: DateFormatPattern;
}

export interface DatasetReferenceSnapshot {
  datasetId: DatasetId;
  filename: string;
  sheetName: string | null;
  rowCount: number;
  usedCleanedDataset: boolean;
  cleaningStepSummaries: string[];
}

export interface ReconciliationConfig {
  leftDataset: DatasetReferenceSnapshot;
  rightDataset: DatasetReferenceSnapshot;
  mappings: MappedColumnPair[];
  keyParts: KeyPartConfig[];
  comparisons: ComparisonColumnRule[];
}

export type DispositionCode =
  | 'EXACT_MATCH'
  | 'MATCHED_WITH_DIFFERENCES'
  | 'ONLY_IN_A'
  | 'ONLY_IN_B'
  | 'DUPLICATE'
  | 'AMBIGUOUS'
  | 'MISSING_KEY'
  | 'INVALID_KEY';

export interface RecordDisposition {
  side: 'A' | 'B';
  rowIndex: number; // 0-based index in evaluated (cleaned or original) dataset
  originalRowNumber: number; // 1-based original row number from source file
  disposition: DispositionCode;
  displayCategory: ReconciliationCategory;
  serializedKey: string | null;
  displayKey: string | null;
  reasonCode: string;
  reasonText: string;
}

export interface FieldDiscrepancy {
  comparisonId: string;
  leftColumnId: ColumnId;
  rightColumnId: ColumnId;
  columnLabel: string;
  leftColumnName: string;
  rightColumnName: string;
  leftRawDisplay: string;
  rightRawDisplay: string;
  leftNormalizedDisplay: string;
  rightNormalizedDisplay: string;
  ruleApplied: ComparisonRuleMode;
  numericDelta?: number;
  relativeDelta?: number;
  toleranceUsed?: string;
  reasonText: string;
}

export interface SideRowDetail {
  side: 'A' | 'B';
  rowIndex: number;
  originalRowNumber: number;
  keyDisplay: string;
  previewValues: Record<string, string>;
}

export interface DuplicateGroupRecord {
  id: string;
  side: 'A' | 'B';
  serializedKey: string;
  displayKey: string;
  groupSize: number;
  originalRowNumbers: number[];
  rows: SideRowDetail[];
}

export interface AmbiguousGroupRecord {
  id: string;
  serializedKey: string;
  displayKey: string;
  leftCount: number;
  rightCount: number;
  leftRows: SideRowDetail[];
  rightRows: SideRowDetail[];
  reasonText: string;
}

export interface ReconciliationResultRow {
  id: string;
  category: ReconciliationCategory;
  dispositionCode: DispositionCode;
  serializedKey: string | null;
  displayKey: string;
  primaryColumnLabel: string;
  leftValuePreview: string;
  rightValuePreview: string;
  leftRowNumbers: number[];
  rightRowNumbers: number[];
  discrepancies: FieldDiscrepancy[];
  duplicateGroup?: DuplicateGroupRecord;
  ambiguousGroup?: AmbiguousGroupRecord;
  reasonText: string;
  allMatchedValues: Array<{
    label: string;
    leftValue: string;
    rightValue: string;
  }>;
}

export interface SideAccountingSummary {
  totalInputRows: number;
  matches: number;
  different: number;
  onlyInSide: number;
  duplicates: number;
  ambiguous: number;
  missingKey: number;
  invalidKey: number;
}

export interface ReconciliationSummary {
  left: SideAccountingSummary;
  right: SideAccountingSummary;
  matchedPairCount: number;
  exactMatchCount: number;
  differencePairCount: number;
  differenceFieldCount: number;
  onlyInACount: number;
  onlyInBCount: number;
  duplicateGroupCount: number;
  duplicateRowCount: number;
  ambiguousGroupCount: number;
  ambiguousRowCount: number;
  missingOrInvalidCount: number;
  /** Denominator-explicit match statement; never conceals excluded records. */
  explicitRateStatement: string;
}

export interface ReconciliationRun {
  id: string;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  softwareVersion: string;
  config: ReconciliationConfig;
  summary: ReconciliationSummary;
  dispositionsA: RecordDisposition[];
  dispositionsB: RecordDisposition[];
  results: ReconciliationResultRow[];
  duplicateGroups: DuplicateGroupRecord[];
  ambiguousGroups: AmbiguousGroupRecord[];
  warnings: string[];
}

export interface ReviewAnnotation {
  state: 'unreviewed' | 'reviewed' | 'flagged';
  note: string;
  updatedAt: number;
}

export interface ReconciliationReportOptions {
  filename: string;
  includeSourceDetails: boolean;
  sheets: {
    summary: boolean;
    matches: boolean;
    differences: boolean;
    onlyInA: boolean;
    onlyInB: boolean;
    duplicates: boolean;
    ambiguous: boolean;
    missingAndInvalid: boolean;
    reviewNotes: boolean;
    howThisWasMade: boolean;
  };
  includedComparisonIds: string[];
}
