export type IssueSource = 'validation' | 'reconciliation' | 'cleaning';

export type IssueSeverity = 'error' | 'warning' | 'info';

export type IssueState = 'open' | 'reviewed' | 'flagged' | 'resolved' | 'ignored';

export const ISSUE_STATES: readonly IssueState[] = [
  'open',
  'reviewed',
  'flagged',
  'resolved',
  'ignored',
];

export interface IssueRecordRef {
  readonly datasetId?: string;
  readonly datasetVersionId?: string;
  readonly rowIndex: number;
  readonly sourceFilename: string;
  readonly sourceRowNumber: number;
  readonly secondaryFilename?: string;
  readonly secondaryRowNumber?: number;
  readonly columnId?: string;
  readonly columnName: string;
}

export interface IssueFixSpec {
  readonly operationId: string;
  readonly targetColumnIds: readonly string[];
  readonly config: Readonly<Record<string, unknown>>;
  readonly label: string;
}

export interface Issue {
  readonly id: string;
  readonly sourceRunId: string;
  readonly source: IssueSource;
  readonly recordRef: IssueRecordRef;
  readonly severity: IssueSeverity;
  readonly ruleId: string;
  readonly ruleLabel: string;
  readonly state: IssueState;
  readonly note: string;
  readonly updatedAt: number;
  readonly leftValue?: string;
  readonly rightValue?: string;
  readonly reason: string;
  readonly suggestedAction: string;
  readonly fixSpec?: IssueFixSpec;
}

export interface IssueFixRowDiff {
  readonly rowIndex: number;
  readonly sourceRowNumber: number;
  readonly columnName: string;
  readonly before: string;
  readonly after: string;
}

export interface IssueFixPreview {
  readonly issueId: string;
  readonly operationId: string;
  readonly operationLabel: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly targetColumnIds: readonly string[];
  readonly affectedRowCount: number;
  readonly affectedRowIndices: readonly number[];
  readonly sampleDiffs: readonly IssueFixRowDiff[];
  readonly removedRowCount: number;
  readonly summary: string;
}

export interface OpenIssuesSeverityCounts {
  readonly totalOpen: number;
  readonly error: number;
  readonly warning: number;
  readonly info: number;
}
