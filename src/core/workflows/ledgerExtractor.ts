import type { Ledger, OperationRun } from '../engine/Ledger';
import type { InMemoryVersionStore } from '../model/DatasetVersion';
import { PlatformError } from '../model/types';
import { validateWorkflowDag } from './dag';
import {
  DEFAULT_DRIFT_THRESHOLDS,
  WORKFLOW_SCHEMA_VERSION,
  type WorkflowDefinition,
  type WorkflowInputSlot,
  type WorkflowStep,
  type WorkflowStepInputRef,
} from './types';

function shouldIncludeRunInWorkflow(run: OperationRun): boolean {
  if (run.operationId === 'ingest.file') return false;
  if (run.operationId === 'profile.dataset') return false;
  if (run.operationId.startsWith('export.')) return false;
  return true;
}

/**
 * Walks backward from the active Ledger head (or specified runId) across all contributing
 * upstream versions and extracts a replayable WorkflowDefinition DAG.
 */
export function buildWorkflowFromLedger(params: {
  ledger: Ledger;
  versions: InMemoryVersionStore;
  name: string;
  description?: string;
  targetRunId?: string;
  nowMs?: number;
}): { workflow: WorkflowDefinition; includedRunIds: readonly string[] } {
  const { ledger, versions, name, description = '', targetRunId } = params;
  const now = params.nowMs ?? Date.now();
  const branchRuns = targetRunId
    ? (() => {
        const all: OperationRun[] = [];
        let cur = ledger.getRun(targetRunId);
        const seen = new Set<string>();
        while (cur && !seen.has(cur.id)) {
          seen.add(cur.id);
          all.push(cur);
          cur = cur.parentRunId ? ledger.getRun(cur.parentRunId) : undefined;
        }
        return all.reverse();
      })()
    : ledger.getActiveBranchRuns();

  const timeline = branchRuns.filter(shouldIncludeRunInWorkflow);
  if (timeline.length === 0) {
    throw new PlatformError({
      code: 'NO_WORKFLOW_STEPS_IN_LEDGER',
      title: 'No replayable operations in ledger yet',
      whatHappened:
        'Only file imports, inspections, or exports exist in the current ledger timeline.',
      whatIsUntouched: 'No workflow was created.',
      nextStep: 'Run at least one Clean, Combine, Transform, or Compare step first.',
    });
  }

  // Map outputVersionId -> { stepId, outputSlot } for runs inside the timeline
  const producerByVersionId = new Map<string, { stepId: string; outputSlot: string }>();
  const runIdToStepId = new Map<string, string>();

  timeline.forEach((run, idx) => {
    const stepId = `step_${idx + 1}`;
    runIdToStepId.set(run.id, stepId);
    for (const [outSlot, outVerId] of Object.entries(run.outputVersionIds)) {
      producerByVersionId.set(outVerId, { stepId, outputSlot: outSlot });
    }
  });

  // Any inputVersionId NOT produced by an earlier workflow step becomes a named WorkflowInputSlot
  const slotByRootVersionId = new Map<string, WorkflowInputSlot>();
  const inputSlots: WorkflowInputSlot[] = [];

  const ensureSlotForVersion = (versionId: string): string => {
    const existing = slotByRootVersionId.get(versionId);
    if (existing) {
      return existing.slotId;
    }
    const ver = versions.get(versionId);
    const slotId = `input_${inputSlots.length + 1}`;
    const slot: WorkflowInputSlot = {
      slotId,
      label: ver?.origin.filename || ver?.label || `Input table ${inputSlots.length + 1}`,
      description: ver?.origin.sheetName ? `Sheet: ${ver.origin.sheetName}` : undefined,
      expectedColumns: ver
        ? ver.schema.map((c) => ({
            name: c.displayName,
            inferredType: c.confirmedType ?? c.inferredType,
            required: true,
          }))
        : [],
    };
    slotByRootVersionId.set(versionId, slot);
    inputSlots.push(slot);
    return slotId;
  };

  // Remap column IDs in saved workflow configs to stable display names when possible?
  // Note: keeping original config plus VersionBridge/schema displayNames ensures exact deterministic replay on original schemas AND portable lookup on new files via column displayName matching!
  const steps: WorkflowStep[] = timeline.map((run) => {
    const stepId = runIdToStepId.get(run.id)!;
    const stepInputs: Record<string, WorkflowStepInputRef> = {};

    for (const [opSlot, versionId] of Object.entries(run.inputVersionIds)) {
      const producer = producerByVersionId.get(versionId);
      if (producer) {
        stepInputs[opSlot] = {
          kind: 'step-output',
          stepId: producer.stepId,
          outputSlot: producer.outputSlot,
        };
      } else {
        stepInputs[opSlot] = {
          kind: 'input-slot',
          slotId: ensureSlotForVersion(versionId),
        };
      }
    }

    const storedConfig = ledger.getRunConfig(run.id);
    const rawCfg =
      storedConfig && typeof storedConfig === 'object'
        ? (storedConfig as Record<string, unknown>)
        : { ...run.configSummary };

    const outputs: Record<string, string> = {};
    for (const outSlot of Object.keys(run.outputVersionIds)) {
      outputs[outSlot] = outSlot;
    }
    if (Object.keys(outputs).length === 0) {
      outputs.dataset = 'dataset';
    }

    return {
      id: stepId,
      operationId: run.operationId,
      label: run.summary,
      inputs: stepInputs,
      config: structuredClone(rawCfg),
      outputs,
    };
  });

  const workflow: WorkflowDefinition = {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    id: `wf_${now.toString(36)}_${timeline.length}`,
    name: name.trim() || 'Saved workflow',
    description: description.trim(),
    createdAt: now,
    updatedAt: now,
    inputSlots,
    steps,
    driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
  };

  const check = validateWorkflowDag(workflow);
  if (!check.valid) {
    throw new PlatformError({
      code: 'WORKFLOW_EXTRACTION_INVALID',
      title: 'Could not extract valid workflow graph',
      whatHappened: check.errors[0] ?? 'Extracted steps formed an invalid dependency order.',
      whatIsUntouched: 'No workflow was saved.',
      nextStep: 'Review recent operations in the Ledger before saving.',
    });
  }

  return {
    workflow,
    includedRunIds: timeline.map((r) => r.id),
  };
}
