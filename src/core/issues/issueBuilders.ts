import type {
  ReconciliationRun,
  ReviewAnnotation,
} from '../../engine/reconciliation/types';
import type { DerivedDatasetResult } from '../../engine/cleaning/types';
import { createExecContext } from '../engine/Operation';
import type { OperationRegistry } from '../engine/OperationRegistry';
import type { DatasetVersion } from '../model/DatasetVersion';
import { defaultIdGenerator } from '../model/id';
import type { ValidationReport } from '../validation/types';
import type {
  Issue,
  IssueFixPreview,
  IssueFixRowDiff,
  IssueFixSpec,
  IssueSeverity,
  IssueSource,
  IssueState,
  OpenIssuesSeverityCounts,
} from './types';

function cellDisplay(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  return String(val);
}

export function transitionIssueState(
  issue: Issue,
  nextState: IssueState,
  note?: string,
  now = Date.now(),
): Issue {
  return {
    ...issue,
    state: nextState,
    note: note !== undefined ? note : issue.note,
    updatedAt: now,
  };
}

export function updateIssueNote(
  issue: Issue,
  note: string,
  now = Date.now(),
): Issue {
  return {
    ...issue,
    note,
    updatedAt: now,
  };
}

export function bulkTransitionIssues(
  issues: readonly Issue[],
  targetIds: ReadonlySet<string>,
  nextState: IssueState,
  now = Date.now(),
): Issue[] {
  return issues.map((iss) =>
    targetIds.has(iss.id) ? transitionIssueState(iss, nextState, undefined, now) : iss,
  );
}

export function countOpenIssuesBySeverity(issues: readonly Issue[]): OpenIssuesSeverityCounts {
  let error = 0;
  let warning = 0;
  let info = 0;
  for (const iss of issues) {
    if (iss.state !== 'open' && iss.state !== 'flagged') continue;
    if (iss.severity === 'error') error += 1;
    else if (iss.severity === 'warning') warning += 1;
    else info += 1;
  }
  return {
    totalOpen: error + warning + info,
    error,
    warning,
    info,
  };
}

export function mergeIssuesPreservingDecisions(
  existing: readonly Issue[],
  incoming: readonly Issue[],
  replaceSources?: ReadonlySet<IssueSource>,
): Issue[] {
  const existingById = new Map(existing.map((i) => [i.id, i]));
  const incomingIds = new Set(incoming.map((i) => i.id));
  const kept = existing.filter((i) => {
    if (incomingIds.has(i.id)) return false;
    if (replaceSources && replaceSources.has(i.source)) return false;
    return true;
  });
  const mergedIncoming = incoming.map((item) => {
    const prev = existingById.get(item.id);
    if (!prev) return item;
    return {
      ...item,
      state: prev.state,
      note: prev.note,
      updatedAt: prev.updatedAt,
    };
  });
  return [...mergedIncoming, ...kept];
}

export function buildIssuesFromValidationReport(params: {
  report: ValidationReport;
  datasetId: string;
  sourceFilename: string;
  now?: number;
}): Issue[] {
  const { report, datasetId, sourceFilename } = params;
  const now = params.now ?? report.executedAt;
  return report.issues.map((rec) => {
    let leftValue = rec.originalValue;
    let rightValue: string | undefined;
    if (rec.ruleType === 'cross-field' && rec.originalValue.includes(' | ')) {
      const idx = rec.originalValue.indexOf(' | ');
      leftValue = rec.originalValue.slice(0, idx);
      rightValue = rec.originalValue.slice(idx + 3);
    }

    const fixSpec: IssueFixSpec | undefined = rec.fixHint
      ? {
          operationId: rec.fixHint.operationId,
          targetColumnIds: [...rec.fixHint.targetColumnIds],
          config: { ...rec.fixHint.config },
          label: rec.fixHint.label,
        }
      : undefined;

    return {
      id: `iss_val_${report.datasetVersionId}_${rec.ruleId}_${rec.rowIndex}`,
      sourceRunId: report.runId,
      source: 'validation',
      recordRef: {
        datasetId,
        datasetVersionId: report.datasetVersionId,
        rowIndex: rec.rowIndex,
        sourceFilename,
        sourceRowNumber: rec.sourceRowNumber,
        columnId: rec.columnId,
        columnName: rec.columnName,
      },
      severity: rec.severity,
      ruleId: rec.ruleId,
      ruleLabel: rec.ruleName,
      state: 'open',
      note: '',
      updatedAt: now,
      leftValue,
      rightValue,
      reason: rec.reason,
      suggestedAction: rec.suggestedAction,
      fixSpec,
    };
  });
}

function mapReviewStateToIssueState(state?: ReviewAnnotation['state']): IssueState {
  switch (state) {
    case 'reviewed':
      return 'reviewed';
    case 'flagged':
      return 'flagged';
    default:
      return 'open';
  }
}

export function buildIssuesFromReconciliationRun(params: {
  run: ReconciliationRun;
  annotations?: Readonly<Record<string, ReviewAnnotation>>;
  leftDatasetId?: string;
  rightDatasetId?: string;
  now?: number;
}): Issue[] {
  const { run, annotations } = params;
  const now = params.now ?? run.completedAt;
  const issues: Issue[] = [];

  const leftFile = run.config.leftDataset.filename;
  const rightFile = run.config.rightDataset.filename;

  // 1. Discrepancies, duplicates, ambiguous
  for (const res of run.results) {
    if (res.category === 'match') continue;

    const ann = annotations?.[res.id];
    const mappedState = mapReviewStateToIssueState(ann?.state);

    if (res.category === 'differs') {
      if (res.discrepancies.length > 0) {
        for (const d of res.discrepancies) {
          issues.push({
            id: `iss_rec_${run.id}_${res.id}_${d.comparisonId}`,
            sourceRunId: run.id,
            source: 'reconciliation',
            recordRef: {
              datasetId: params.leftDatasetId,
              rowIndex: Math.max(0, (res.leftRowNumbers[0] ?? 1) - 1),
              sourceFilename: leftFile,
              sourceRowNumber: res.leftRowNumbers[0] ?? 0,
              secondaryFilename: rightFile,
              secondaryRowNumber: res.rightRowNumbers[0],
              columnName: d.columnLabel,
            },
            severity: 'error',
            ruleId: 'reconcile.difference',
            ruleLabel: `Value difference (${d.columnLabel})`,
            state: mappedState,
            note: ann?.note ?? '',
            updatedAt: ann?.updatedAt ?? now,
            leftValue: d.leftRawDisplay,
            rightValue: d.rightRawDisplay,
            reason: d.reasonText,
            suggestedAction: `Verify whether "${leftFile}" or "${rightFile}" holds the authoritative value for key ${res.displayKey}.`,
          });
        }
      } else {
        issues.push({
          id: `iss_rec_${run.id}_${res.id}`,
          sourceRunId: run.id,
          source: 'reconciliation',
          recordRef: {
            datasetId: params.leftDatasetId,
            rowIndex: Math.max(0, (res.leftRowNumbers[0] ?? 1) - 1),
            sourceFilename: leftFile,
            sourceRowNumber: res.leftRowNumbers[0] ?? 0,
            secondaryFilename: rightFile,
            secondaryRowNumber: res.rightRowNumbers[0],
            columnName: run.config.keyParts.map((k) => k.leftColumnName).join(' + ') || 'Key',
          },
          severity: 'error',
          ruleId: 'reconcile.difference',
          ruleLabel: 'Value difference',
          state: mappedState,
          note: ann?.note ?? '',
          updatedAt: ann?.updatedAt ?? now,
          leftValue: res.leftValuePreview,
          rightValue: res.rightValuePreview,
          reason: res.reasonText,
          suggestedAction: 'Inspect differing cells side by side.',
        });
      }
      continue;
    }

    if (res.category === 'duplicate') {
      issues.push({
        id: `iss_rec_${run.id}_${res.id}`,
        sourceRunId: run.id,
        source: 'reconciliation',
        recordRef: {
          datasetId: params.leftDatasetId,
          rowIndex: Math.max(0, (res.leftRowNumbers[0] ?? res.rightRowNumbers[0] ?? 1) - 1),
          sourceFilename: res.leftRowNumbers.length > 0 ? leftFile : rightFile,
          sourceRowNumber: res.leftRowNumbers[0] ?? res.rightRowNumbers[0] ?? 0,
          secondaryFilename: res.rightRowNumbers.length > 0 && res.leftRowNumbers.length > 0 ? rightFile : undefined,
          secondaryRowNumber: res.leftRowNumbers.length > 0 ? res.rightRowNumbers[0] : undefined,
          columnName: run.config.keyParts.map((k) => k.leftColumnName).join(' + ') || 'Key',
        },
        severity: 'warning',
        ruleId: 'reconcile.duplicate',
        ruleLabel: 'Duplicate ID group',
        state: mappedState,
        note: ann?.note ?? '',
        updatedAt: ann?.updatedAt ?? now,
        leftValue: res.displayKey,
        rightValue: `${res.leftRowNumbers.length} in A / ${res.rightRowNumbers.length} in B`,
        reason: res.reasonText,
        suggestedAction: 'Deduplicate or split key rows before matching.',
      });
      continue;
    }

    if (res.category === 'ambiguous') {
      issues.push({
        id: `iss_rec_${run.id}_${res.id}`,
        sourceRunId: run.id,
        source: 'reconciliation',
        recordRef: {
          datasetId: params.leftDatasetId,
          rowIndex: Math.max(0, (res.leftRowNumbers[0] ?? 1) - 1),
          sourceFilename: leftFile,
          sourceRowNumber: res.leftRowNumbers[0] ?? 0,
          secondaryFilename: rightFile,
          secondaryRowNumber: res.rightRowNumbers[0],
          columnName: run.config.keyParts.map((k) => k.leftColumnName).join(' + ') || 'Key',
        },
        severity: 'warning',
        ruleId: 'reconcile.ambiguous',
        ruleLabel: 'Ambiguous multi-hit key',
        state: mappedState,
        note: ann?.note ?? '',
        updatedAt: ann?.updatedAt ?? now,
        leftValue: res.displayKey,
        rightValue: `${res.leftRowNumbers.length} in A · ${res.rightRowNumbers.length} in B`,
        reason: res.reasonText,
        suggestedAction: 'Add a secondary match key or combine lines prior to comparison.',
      });
    }
  }

  // 2. Missing & invalid keys from both sides
  for (const disp of [...run.dispositionsA, ...run.dispositionsB]) {
    if (disp.disposition !== 'MISSING_KEY' && disp.disposition !== 'INVALID_KEY') continue;
    const isLeft = disp.side === 'A';
    issues.push({
      id: `iss_rec_${run.id}_disp_${disp.side}_${disp.rowIndex}`,
      sourceRunId: run.id,
      source: 'reconciliation',
      recordRef: {
        datasetId: isLeft ? params.leftDatasetId : params.rightDatasetId,
        rowIndex: disp.rowIndex,
        sourceFilename: isLeft ? leftFile : rightFile,
        sourceRowNumber: disp.originalRowNumber,
        columnName: run.config.keyParts.map((k) => (isLeft ? k.leftColumnName : k.rightColumnName)).join(' + ') || 'Key',
      },
      severity: 'error',
      ruleId: disp.disposition === 'MISSING_KEY' ? 'reconcile.missing-key' : 'reconcile.invalid-key',
      ruleLabel: disp.disposition === 'MISSING_KEY' ? 'Missing reconciliation key' : 'Invalid reconciliation key',
      state: 'open',
      note: '',
      updatedAt: now,
      leftValue: '',
      reason: disp.reasonText,
      suggestedAction: 'Populate or fix the key column on the source row.',
    });
  }

  return issues;
}

export function buildIssuesFromCleaningDerived(params: {
  datasetId: string;
  datasetVersionId?: string;
  sourceFilename: string;
  derived: DerivedDatasetResult;
  runId: string;
  now?: number;
}): Issue[] {
  const { datasetId, datasetVersionId, sourceFilename, derived, runId } = params;
  const now = params.now ?? Date.now();
  return derived.rowsRequiringReview.map((rowIssue, idx) => {
    const severity: IssueSeverity =
      rowIssue.category === 'unparseable' ? 'warning' : 'info';
    return {
      id: `iss_clean_${datasetId}_${rowIssue.category}_${rowIssue.columnId}_${rowIssue.originalRowIndex}_${idx}`,
      sourceRunId: runId,
      source: 'cleaning',
      recordRef: {
        datasetId,
        datasetVersionId,
        rowIndex: rowIssue.originalRowIndex,
        sourceFilename,
        sourceRowNumber: rowIssue.originalRowIndex + 1,
        columnId: rowIssue.columnId,
        columnName: rowIssue.columnName,
      },
      severity,
      ruleId: `clean.${rowIssue.category}`,
      ruleLabel:
        rowIssue.category === 'unparseable'
          ? 'Unparseable value skipped in cleaning'
          : 'Ambiguous date skipped in cleaning',
      state: 'open',
      note: '',
      updatedAt: now,
      leftValue: rowIssue.rawValue,
      reason: rowIssue.detail,
      suggestedAction: 'Inspect the original cell formatting or pick an explicit source format.',
    };
  });
}

/**
 * Generates an exact preview of what applying `issue.fixSpec` via `CoreExecutor` / `OperationRegistry`
 * will change on `datasetVersion`. Does not mutate the workspace or append ledger entries.
 */
export async function buildIssueFixPreview(params: {
  registry: OperationRegistry;
  datasetVersion: DatasetVersion;
  issue: Issue;
}): Promise<IssueFixPreview> {
  const { registry, datasetVersion, issue } = params;
  const fix = issue.fixSpec;
  if (!fix) {
    throw new Error('This issue does not have an automated fix operation.');
  }

  const ctx = createExecContext({
    runId: defaultIdGenerator.next('fixprev'),
    idGen: defaultIdGenerator,
    memoryCeilingBytes: 256 * 1024 * 1024,
  });

  const opConfig = {
    targetColumnIds: [...fix.targetColumnIds],
    ...fix.config,
  };

  const outputs = await registry.execute(
    fix.operationId,
    { dataset: datasetVersion },
    opConfig,
    ctx,
  );
  const nextVersion = outputs.versions?.['dataset'];
  if (!nextVersion) {
    throw new Error(`Fix operation "${fix.operationId}" produced no output table.`);
  }

  const headerOffset =
    datasetVersion.origin.headerRowIndex >= 0
      ? datasetVersion.origin.headerRowIndex + 1
      : 0;

  const sampleDiffs: IssueFixRowDiff[] = [];
  const affectedRowIndices: number[] = [];

  if (fix.operationId === 'prepare.deduplicate') {
    const removedCount = Math.max(0, datasetVersion.rowCount - nextVersion.rowCount);
    return {
      issueId: issue.id,
      operationId: fix.operationId,
      operationLabel: fix.label,
      config: opConfig,
      targetColumnIds: fix.targetColumnIds,
      affectedRowCount: removedCount,
      affectedRowIndices: [],
      sampleDiffs: [],
      removedRowCount: removedCount,
      summary: `Remove ${removedCount} duplicate row(s) in ${issue.recordRef.columnName}`,
    };
  }

  const compareRows = Math.min(datasetVersion.rowCount, nextVersion.rowCount);
  const colNamesById = new Map(datasetVersion.schema.map((c) => [c.id, c.displayName]));

  for (let r = 0; r < compareRows; r += 1) {
    let rowChanged = false;
    for (const colId of fix.targetColumnIds) {
      const before = cellDisplay(datasetVersion.getCell(colId, r));
      const after = cellDisplay(nextVersion.getCell(colId, r));
      if (before !== after) {
        rowChanged = true;
        if (sampleDiffs.length < 40) {
          sampleDiffs.push({
            rowIndex: r,
            sourceRowNumber: headerOffset + r + 1,
            columnName: colNamesById.get(colId) ?? colId,
            before,
            after,
          });
        }
      }
    }
    if (rowChanged) {
      affectedRowIndices.push(r);
    }
  }

  const verb =
    fix.operationId === 'prepare.trim'
      ? 'Trim spaces in'
      : fix.operationId === 'prepare.collapse-whitespace'
        ? 'Collapse spaces in'
        : fix.operationId === 'prepare.standardize-number'
          ? 'Standardize numbers in'
          : fix.operationId === 'prepare.standardize-date'
            ? 'Standardize dates in'
            : `${fix.label} across`;

  return {
    issueId: issue.id,
    operationId: fix.operationId,
    operationLabel: fix.label,
    config: opConfig,
    targetColumnIds: fix.targetColumnIds,
    affectedRowCount: affectedRowIndices.length,
    affectedRowIndices,
    sampleDiffs,
    removedRowCount: Math.max(0, datasetVersion.rowCount - nextVersion.rowCount),
    summary: `${verb} ${affectedRowIndices.length} value${affectedRowIndices.length === 1 ? '' : 's'}`,
  };
}
