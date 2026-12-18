import type { CoreExecutor } from '../engine/Executor';
import {
  createExecContext,
  type CoreAbortSignal,
  type OperationPlanWarning,
} from '../engine/Operation';
import type { DatasetVersion } from '../model/DatasetVersion';
import { defaultIdGenerator } from '../model/id';
import { PlatformError } from '../model/types';
import { remapWorkflowConfigColumns, validateWorkflowDag } from './dag';
import type {
  WorkflowDefinition,
  WorkflowDriftThresholds,
  WorkflowRunMetrics,
} from './types';

export interface WorkflowDryRunStepEstimate {
  readonly stepId: string;
  readonly operationId: string;
  readonly label: string;
  readonly explanation: string;
  readonly estimatedOutputRows: number;
  readonly estimatedMemoryBytes: number;
  readonly warnings: readonly OperationPlanWarning[];
}

export interface WorkflowDryRunReport {
  readonly workflowId: string;
  readonly steps: readonly WorkflowDryRunStepEstimate[];
  readonly totalEstimatedRows: number;
  readonly hasBlockingWarnings: boolean;
}

export interface WorkflowDriftAlert {
  readonly kind: 'row-count-delta' | 'added-columns' | 'removed-columns' | 'category-shift';
  readonly severity: 'info' | 'warning';
  readonly message: string;
}

export interface WorkflowDriftReport {
  readonly baselineRunId: string;
  readonly currentRunId: string;
  readonly baselineTimestamp: number;
  readonly currentTimestamp: number;
  readonly rowCountDelta: number;
  readonly rowCountDeltaPct: number;
  readonly addedColumns: readonly string[];
  readonly removedColumns: readonly string[];
  readonly categoryDeltas: Readonly<Record<string, { previous: number; current: number; deltaPct: number }>>;
  readonly alerts: readonly WorkflowDriftAlert[];
  readonly hasDrift: boolean;
}

export interface WorkflowExecutionResult {
  readonly stepVersionsByStepId: Readonly<Record<string, Readonly<Record<string, DatasetVersion>>>>;
  readonly finalVersion: DatasetVersion | null;
  readonly metrics: WorkflowRunMetrics;
  readonly driftReport: WorkflowDriftReport | null;
  readonly ledgerRunIds: readonly string[];
}

export function computeWorkflowDrift(
  previous: WorkflowRunMetrics,
  current: WorkflowRunMetrics,
  thresholds: WorkflowDriftThresholds,
): WorkflowDriftReport {
  const alerts: WorkflowDriftAlert[] = [];

  const rowCountDelta = current.outputRowCount - previous.outputRowCount;
  const rowCountDeltaPct =
    previous.outputRowCount === 0
      ? current.outputRowCount === 0
        ? 0
        : 100
      : Math.round((Math.abs(rowCountDelta) / previous.outputRowCount) * 1000) / 10;

  if (rowCountDeltaPct > thresholds.maxRowCountDeltaPct) {
    alerts.push({
      kind: 'row-count-delta',
      severity: 'warning',
      message: `Output row count changed by ${rowCountDelta >= 0 ? '+' : ''}${rowCountDelta.toLocaleString()} (${rowCountDeltaPct}% vs ${thresholds.maxRowCountDeltaPct}% threshold).`,
    });
  }

  const prevCols = new Set(previous.outputColumns);
  const curCols = new Set(current.outputColumns);
  const addedColumns = current.outputColumns.filter((c) => !prevCols.has(c));
  const removedColumns = previous.outputColumns.filter((c) => !curCols.has(c));

  if (thresholds.flagAddedColumns && addedColumns.length > 0) {
    alerts.push({
      kind: 'added-columns',
      severity: 'info',
      message: `Added ${addedColumns.length} column(s) since previous run: ${addedColumns.join(', ')}.`,
    });
  }
  if (thresholds.flagRemovedColumns && removedColumns.length > 0) {
    alerts.push({
      kind: 'removed-columns',
      severity: 'warning',
      message: `Missing ${removedColumns.length} column(s) from previous run: ${removedColumns.join(', ')}.`,
    });
  }

  const categoryDeltas: Record<
    string,
    { previous: number; current: number; deltaPct: number }
  > = {};

  const prevCats = previous.categoryCounts ?? {};
  const curCats = current.categoryCounts ?? {};
  const allCats = new Set([...Object.keys(prevCats), ...Object.keys(curCats)]);

  const prevTotalCat = Object.values(prevCats).reduce((a, b) => a + b, 0);
  const curTotalCat = Object.values(curCats).reduce((a, b) => a + b, 0);

  for (const cat of allCats) {
    const pCount = prevCats[cat] ?? 0;
    const cCount = curCats[cat] ?? 0;
    const pShare = prevTotalCat > 0 ? (pCount / prevTotalCat) * 100 : 0;
    const cShare = curTotalCat > 0 ? (cCount / curTotalCat) * 100 : 0;
    const deltaPct = Math.round(Math.abs(cShare - pShare) * 10) / 10;
    categoryDeltas[cat] = { previous: pCount, current: cCount, deltaPct };
    if (deltaPct > thresholds.maxCategoryShiftPct) {
      alerts.push({
        kind: 'category-shift',
        severity: 'warning',
        message: `"${cat}" share shifted by ${deltaPct}% (${pCount} → ${cCount} rows).`,
      });
    }
  }

  return {
    baselineRunId: previous.runId,
    currentRunId: current.runId,
    baselineTimestamp: previous.timestamp,
    currentTimestamp: current.timestamp,
    rowCountDelta,
    rowCountDeltaPct,
    addedColumns,
    removedColumns,
    categoryDeltas,
    alerts,
    hasDrift: alerts.length > 0,
  };
}

function collectInputRenamesForStep(
  inputs: WorkflowDefinition['steps'][number]['inputs'],
  remappingsBySlot?: Readonly<Record<string, Readonly<Record<string, string>>>>,
): Record<string, string> {
  if (!remappingsBySlot) return {};
  const merged: Record<string, string> = {};
  for (const ref of Object.values(inputs)) {
    if (ref.kind === 'input-slot') {
      const slotMap = remappingsBySlot[ref.slotId];
      if (slotMap) {
        Object.assign(merged, slotMap);
      }
    } else {
      // Also propagate slot remaps downstream so references keep working across steps
      for (const slotMap of Object.values(remappingsBySlot)) {
        Object.assign(merged, slotMap);
      }
    }
  }
  return merged;
}

export async function dryRunWorkflow(params: {
  workflow: WorkflowDefinition;
  executor: CoreExecutor;
  boundInputs: Readonly<Record<string, DatasetVersion>>;
  remappingsBySlot?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  signal?: CoreAbortSignal;
}): Promise<WorkflowDryRunReport> {
  const { workflow, executor, boundInputs, remappingsBySlot, signal } = params;
  const check = validateWorkflowDag(workflow);
  if (!check.valid) {
    throw new PlatformError({
      code: 'WORKFLOW_DAG_INVALID',
      title: 'Invalid workflow graph',
      whatHappened: check.errors[0] ?? 'Workflow steps contain an invalid dependency.',
      whatIsUntouched: 'No operation ran.',
      nextStep: 'Fix the step ordering or dependencies in the Workflow Editor.',
    });
  }

  const stepEstOutputs: Record<string, Record<string, DatasetVersion>> = {};
  const steps: WorkflowDryRunStepEstimate[] = [];
  let lastEstimatedRows = 0;
  let hasBlockingWarnings = false;

  const ctx = createExecContext({
    runId: defaultIdGenerator.next('dry'),
    idGen: defaultIdGenerator,
    signal,
  });

  for (const step of workflow.steps) {
    ctx.assertNotAborted();
    const resolvedInputs: Record<string, DatasetVersion> = {};
    for (const [opSlot, ref] of Object.entries(step.inputs)) {
      if (ref.kind === 'input-slot') {
        const ver = boundInputs[ref.slotId];
        if (!ver) {
          throw new PlatformError({
            code: 'MISSING_INPUT_VERSION',
            title: 'Input slot not bound',
            whatHappened: `Workflow input slot "${ref.slotId}" has no file assigned.`,
            whatIsUntouched: 'Dry run stopped before estimating downstream steps.',
            nextStep: 'Bind a table to every input slot before running.',
          });
        }
        resolvedInputs[opSlot] = ver;
      } else {
        const upstream = stepEstOutputs[ref.stepId]?.[ref.outputSlot];
        if (upstream) {
          resolvedInputs[opSlot] = upstream;
        }
      }
    }

    const renames = collectInputRenamesForStep(step.inputs, remappingsBySlot);
    const effectiveConfig = remapWorkflowConfigColumns(
      step.operationId,
      step.config,
      renames,
    );

    const explanation = executor.registry.explain(
      step.operationId,
      effectiveConfig,
      step.label,
    );

    // If all required inputs are available directly (e.g. step 1 or linear fallback), plan directly;
    // otherwise for multi-step dry runs without executing upstream, carry upstream sample metadata cleanly
    let estRows = Object.values(resolvedInputs)[0]?.rowCount ?? lastEstimatedRows;
    let estMem = Object.values(resolvedInputs)[0]?.estimateMemoryBytes() ?? 0;
    let warnings: readonly OperationPlanWarning[] = [];

    if (Object.keys(resolvedInputs).length === Object.keys(step.inputs).length) {
      try {
        const plan = await executor.registry.plan(
          step.operationId,
          resolvedInputs,
          effectiveConfig,
          ctx,
        );
        estRows = plan.estimatedOutputRows;
        estMem = plan.estimatedMemoryBytes;
        warnings = plan.warnings;
      } catch (err) {
        warnings = [
          {
            code: 'DRY_RUN_PLAN_WARNING',
            severity: 'warning',
            message: err instanceof Error ? err.message : 'Check step column configuration.',
          },
        ];
      }
    } else {
      warnings = [
        {
          code: 'ESTIMATED_UPSTREAM',
          severity: 'info',
          message: 'Exact row count depends on upstream step output.',
        },
      ];
    }

    if (warnings.some((w) => w.severity === 'danger' || w.requiresConfirmation)) {
      hasBlockingWarnings = true;
    }

    lastEstimatedRows = estRows;
    steps.push({
      stepId: step.id,
      operationId: step.operationId,
      label: step.label || executor.registry.require(step.operationId).title,
      explanation,
      estimatedOutputRows: estRows,
      estimatedMemoryBytes: estMem,
      warnings,
    });

    // If only 1 input slot feeds straight into previewable single-step output, leave stepEstOutputs empty
    // so downstream steps clearly show ESTIMATED_UPSTREAM rather than executing full transforms during dry run.
  }

  return {
    workflowId: workflow.id,
    steps,
    totalEstimatedRows: lastEstimatedRows,
    hasBlockingWarnings,
  };
}

export async function runWorkflow(params: {
  workflow: WorkflowDefinition;
  executor: CoreExecutor;
  boundInputs: Readonly<Record<string, DatasetVersion>>;
  remappingsBySlot?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  signal?: CoreAbortSignal;
  onProgress?: (ev: {
    stepIndex: number;
    totalSteps: number;
    stepId: string;
    operationId: string;
    percent: number;
    detail?: string;
  }) => void;
}): Promise<WorkflowExecutionResult> {
  const { workflow, executor, boundInputs, remappingsBySlot, signal, onProgress } = params;
  const check = validateWorkflowDag(workflow);
  if (!check.valid) {
    throw new PlatformError({
      code: 'WORKFLOW_DAG_INVALID',
      title: 'Invalid workflow graph',
      whatHappened: check.errors[0] ?? 'Workflow steps cannot run due to invalid dependencies.',
      whatIsUntouched: 'No steps ran and workspace versions were untouched.',
      nextStep: 'Repair the workflow steps in the Workflow Editor.',
    });
  }

  // Register bound inputs in executor.versions if not already present
  const inputRowCounts: Record<string, number> = {};
  for (const slot of workflow.inputSlots) {
    const ver = boundInputs[slot.slotId];
    if (!ver) {
      throw new PlatformError({
        code: 'MISSING_INPUT_VERSION',
        title: 'Workflow input slot empty',
        whatHappened: `Input slot "${slot.label}" (${slot.slotId}) has no bound dataset.`,
        whatIsUntouched: 'No workflow steps ran.',
        nextStep: 'Assign a loaded spreadsheet to each input slot.',
      });
    }
    if (!executor.versions.has(ver.id)) {
      executor.versions.put(ver);
    }
    inputRowCounts[slot.slotId] = ver.rowCount;
  }

  const stepVersionsByStepId: Record<string, Record<string, DatasetVersion>> = {};
  const ledgerRunIds: string[] = [];
  let finalVersion: DatasetVersion | null = null;
  let finalCategoryCounts: Record<string, number> | undefined;

  for (let i = 0; i < workflow.steps.length; i += 1) {
    if (signal?.aborted) {
      throw new PlatformError({
        code: 'CANCELLED',
        title: 'Workflow cancelled',
        whatHappened: `Workflow "${workflow.name}" was cancelled at step ${i + 1} of ${workflow.steps.length}.`,
        whatIsUntouched: 'Completed upstream steps remain cleanly in the Ledger.',
        nextStep: 'Restart the workflow whenever you are ready.',
      });
    }

    const step = workflow.steps[i]!;
    const inputVersionIds: Record<string, string> = {};

    for (const [opSlot, ref] of Object.entries(step.inputs)) {
      if (ref.kind === 'input-slot') {
        const boundVer = boundInputs[ref.slotId];
        if (!boundVer) {
          throw new PlatformError({
            code: 'MISSING_INPUT_VERSION',
            title: 'Missing workflow input',
            whatHappened: `Step "${step.operationId}" references unbound slot "${ref.slotId}".`,
            whatIsUntouched: 'Execution halted cleanly.',
            nextStep: 'Bind all required workflow input slots.',
          });
        }
        inputVersionIds[opSlot] = boundVer.id;
      } else {
        const outMap = stepVersionsByStepId[ref.stepId];
        const targetVer = outMap?.[ref.outputSlot] ?? (outMap ? Object.values(outMap)[0] : undefined);
        if (!targetVer) {
          throw new PlatformError({
            code: 'MISSING_INPUT_VERSION',
            title: 'Upstream step produced no table',
            whatHappened: `Step "${step.operationId}" expected output "${ref.outputSlot}" from "${ref.stepId}".`,
            whatIsUntouched: 'Execution stopped cleanly.',
            nextStep: 'Verify upstream step configuration produces a dataset version.',
          });
        }
        inputVersionIds[opSlot] = targetVer.id;
      }
    }

    const renames = collectInputRenamesForStep(step.inputs, remappingsBySlot);
    const effectiveConfig = remapWorkflowConfigColumns(
      step.operationId,
      step.config,
      renames,
    );

    const res = await executor.run(
      {
        operationId: step.operationId,
        inputs: inputVersionIds,
        config: effectiveConfig,
        configSummary: {
          workflowId: workflow.id,
          workflowStepId: step.id,
        },
      },
      {
        signal,
        onProgress: (ev) => {
          const overall = Math.round(
            ((i + ev.percent / 100) / workflow.steps.length) * 100,
          );
          onProgress?.({
            stepIndex: i,
            totalSteps: workflow.steps.length,
            stepId: step.id,
            operationId: step.operationId,
            percent: overall,
            detail: ev.detail ?? step.label,
          });
        },
      },
    );

    ledgerRunIds.push(res.run.id);
    const outMap: Record<string, DatasetVersion> = {};
    if (res.outputs.versions) {
      for (const [slot, ver] of Object.entries(res.outputs.versions)) {
        outMap[slot] = ver;
      }
    }
    stepVersionsByStepId[step.id] = outMap;

    const primaryOut =
      outMap['dataset'] ?? outMap['matched'] ?? Object.values(outMap)[0] ?? null;
    if (primaryOut) {
      finalVersion = primaryOut;
    }

    if (step.operationId === 'reconcile.match' && res.outputs.versions) {
      finalCategoryCounts = {
        matched: res.outputs.versions['matched']?.rowCount ?? 0,
        differs: res.outputs.versions['differs']?.rowCount ?? 0,
        onlyA: res.outputs.versions['onlyA']?.rowCount ?? 0,
        onlyB: res.outputs.versions['onlyB']?.rowCount ?? 0,
        duplicates: res.outputs.versions['duplicates']?.rowCount ?? 0,
        ambiguous: res.outputs.versions['ambiguous']?.rowCount ?? 0,
        missingKey: res.outputs.versions['missingKey']?.rowCount ?? 0,
      };
    }

    onProgress?.({
      stepIndex: i,
      totalSteps: workflow.steps.length,
      stepId: step.id,
      operationId: step.operationId,
      percent: Math.round(((i + 1) / workflow.steps.length) * 100),
      detail: res.run.summary,
    });
  }

  const metrics: WorkflowRunMetrics = {
    runId: ledgerRunIds[ledgerRunIds.length - 1] ?? `wrun_${Date.now()}`,
    timestamp: Date.now(),
    inputRowCounts,
    outputRowCount: finalVersion?.rowCount ?? 0,
    outputColumns: finalVersion ? finalVersion.schema.map((c) => c.displayName) : [],
    outputContentHash: finalVersion?.getContentHash(),
    categoryCounts: finalCategoryCounts,
  };

  const driftReport = workflow.lastRun
    ? computeWorkflowDrift(workflow.lastRun, metrics, workflow.driftThresholds)
    : null;

  return {
    stepVersionsByStepId,
    finalVersion,
    metrics,
    driftReport,
    ledgerRunIds,
  };
}
