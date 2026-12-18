import type { FilterNode } from '../ops/transformFilterOp';
import { PlatformError } from '../model/types';
import type { WorkflowDefinition, WorkflowStep } from './types';

export interface DagValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly sortedStepIds: readonly string[];
}

export function validateWorkflowDag(workflow: WorkflowDefinition): DagValidationResult {
  const errors: string[] = [];
  const slotIds = new Set(workflow.inputSlots.map((s) => s.slotId));
  const stepIndexById = new Map<string, number>();

  workflow.steps.forEach((step, idx) => {
    if (stepIndexById.has(step.id)) {
      errors.push(`Duplicate step ID "${step.id}".`);
    } else {
      stepIndexById.set(step.id, idx);
    }
  });

  // Validate references & causal ordering (every dependency must appear earlier in steps[])
  for (let i = 0; i < workflow.steps.length; i += 1) {
    const step = workflow.steps[i]!;
    for (const [opSlot, ref] of Object.entries(step.inputs)) {
      if (ref.kind === 'input-slot') {
        if (!slotIds.has(ref.slotId)) {
          errors.push(
            `Step "${step.label || step.id}" (${opSlot}) references missing input slot "${ref.slotId}".`,
          );
        }
      } else {
        if (ref.stepId === step.id) {
          errors.push(`Step "${step.label || step.id}" cannot depend on itself.`);
          continue;
        }
        const depIdx = stepIndexById.get(ref.stepId);
        if (depIdx === undefined) {
          errors.push(
            `Step "${step.label || step.id}" (${opSlot}) references unknown upstream step "${ref.stepId}".`,
          );
        } else if (depIdx > i) {
          errors.push(
            `Step "${step.label || step.id}" runs before its upstream dependency "${ref.stepId}".`,
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    sortedStepIds: workflow.steps.map((s) => s.id),
  };
}

export function getStepDependents(
  workflow: WorkflowDefinition,
  stepId: string,
): WorkflowStep[] {
  return workflow.steps.filter((s) =>
    Object.values(s.inputs).some(
      (ref) => ref.kind === 'step-output' && ref.stepId === stepId,
    ),
  );
}

export function canDeleteWorkflowStep(
  workflow: WorkflowDefinition,
  stepId: string,
): { allowed: boolean; dependents: readonly WorkflowStep[]; reason?: string } {
  if (workflow.steps.length <= 1) {
    return {
      allowed: false,
      dependents: [],
      reason: 'A workflow must contain at least one step.',
    };
  }
  const dependents = getStepDependents(workflow, stepId);
  if (dependents.length > 0) {
    const names = dependents.map((d) => d.label || d.operationId).join(', ');
    return {
      allowed: false,
      dependents,
      reason: `Cannot delete while downstream step(s) depend on its output: ${names}.`,
    };
  }
  return { allowed: true, dependents: [] };
}

export function deleteWorkflowStepSafely(
  workflow: WorkflowDefinition,
  stepId: string,
): WorkflowDefinition {
  const check = canDeleteWorkflowStep(workflow, stepId);
  if (!check.allowed) {
    throw new PlatformError({
      code: 'WORKFLOW_DEPENDENCY_BLOCK',
      title: 'Step is required by downstream steps',
      whatHappened: check.reason ?? 'Downstream steps depend on this step.',
      whatIsUntouched: 'The workflow step list was not changed.',
      nextStep: 'Remove or rewire dependent steps before deleting this step.',
    });
  }
  return {
    ...workflow,
    updatedAt: Date.now(),
    steps: workflow.steps.filter((s) => s.id !== stepId),
  };
}

export function reorderWorkflowStep(
  workflow: WorkflowDefinition,
  stepId: string,
  targetIndex: number,
): { ok: true; workflow: WorkflowDefinition } | { ok: false; reason: string } {
  const curIdx = workflow.steps.findIndex((s) => s.id === stepId);
  if (curIdx === -1) {
    return { ok: false, reason: 'Step not found in workflow.' };
  }
  const clamped = Math.max(0, Math.min(workflow.steps.length - 1, targetIndex));
  if (clamped === curIdx) {
    return { ok: true, workflow };
  }

  const nextSteps = [...workflow.steps];
  const [moved] = nextSteps.splice(curIdx, 1);
  nextSteps.splice(clamped, 0, moved!);

  const candidate: WorkflowDefinition = {
    ...workflow,
    updatedAt: Date.now(),
    steps: nextSteps,
  };
  const validation = validateWorkflowDag(candidate);
  if (!validation.valid) {
    return {
      ok: false,
      reason:
        validation.errors[0] ??
        'Reordering would break input/output dependencies between steps.',
    };
  }
  return { ok: true, workflow: candidate };
}

function mapCol(name: string, renames: Readonly<Record<string, string>>): string {
  if (renames[name]) return renames[name]!;
  const lower = name.trim().toLowerCase();
  for (const [k, v] of Object.entries(renames)) {
    if (k.trim().toLowerCase() === lower) return v;
  }
  return name;
}

function remapFilterTree(
  node: FilterNode,
  renames: Readonly<Record<string, string>>,
): FilterNode {
  if (node.kind === 'condition') {
    return { ...node, columnId: mapCol(node.columnId, renames) };
  }
  return {
    ...node,
    children: node.children.map((ch) => remapFilterTree(ch, renames)),
  };
}

/**
 * Applies column remappings resolved during the Workflow Run Wizard onto step configs cleanly.
 */
export function remapWorkflowConfigColumns(
  operationId: string,
  rawConfig: Record<string, unknown>,
  renames: Readonly<Record<string, string>>,
): Record<string, unknown> {
  if (Object.keys(renames).length === 0) {
    return rawConfig;
  }

  const cfg: Record<string, unknown> = structuredClone(rawConfig);

  if (Array.isArray(cfg.targetColumnIds)) {
    cfg.targetColumnIds = cfg.targetColumnIds.map((id) =>
      typeof id === 'string' ? mapCol(id, renames) : id,
    );
  }
  if (Array.isArray(cfg.orderedColumnIds)) {
    cfg.orderedColumnIds = cfg.orderedColumnIds.map((id) =>
      typeof id === 'string' ? mapCol(id, renames) : id,
    );
  }
  if (Array.isArray(cfg.groupByColumnIds)) {
    cfg.groupByColumnIds = cfg.groupByColumnIds.map((id) =>
      typeof id === 'string' ? mapCol(id, renames) : id,
    );
  }
  if (Array.isArray(cfg.aggregations)) {
    cfg.aggregations = cfg.aggregations.map((agg: any) =>
      agg && typeof agg.columnId === 'string'
        ? { ...agg, columnId: mapCol(agg.columnId, renames) }
        : agg,
    );
  }
  if (Array.isArray(cfg.keys)) {
    cfg.keys = cfg.keys.map((k: any) =>
      k && typeof k.columnId === 'string'
        ? { ...k, columnId: mapCol(k.columnId, renames) }
        : k,
    );
  }
  if (operationId === 'transform.filter' && cfg.root) {
    cfg.root = remapFilterTree(cfg.root as FilterNode, renames);
  }
  if (operationId === 'transform.compute' && typeof cfg.expression === 'string') {
    cfg.expression = cfg.expression.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
      return `[${mapCol(inner.trim(), renames)}]`;
    });
  }
  if (Array.isArray(cfg.keyPairs)) {
    cfg.keyPairs = cfg.keyPairs.map((kp: any) => ({
      ...kp,
      ...(typeof kp.leftColumnId === 'string'
        ? { leftColumnId: mapCol(kp.leftColumnId, renames) }
        : {}),
      ...(typeof kp.rightColumnId === 'string'
        ? { rightColumnId: mapCol(kp.rightColumnId, renames) }
        : {}),
      ...(typeof kp.primaryColumnId === 'string'
        ? { primaryColumnId: mapCol(kp.primaryColumnId, renames) }
        : {}),
      ...(typeof kp.lookupColumnId === 'string'
        ? { lookupColumnId: mapCol(kp.lookupColumnId, renames) }
        : {}),
    }));
  }
  if (Array.isArray(cfg.returnColumnIds)) {
    cfg.returnColumnIds = cfg.returnColumnIds.map((id) =>
      typeof id === 'string' ? mapCol(id, renames) : id,
    );
  }
  if (operationId === 'reconcile.match' && cfg.config && typeof cfg.config === 'object') {
    const rc = cfg.config as Record<string, unknown>;
    if (Array.isArray(rc.keyParts)) {
      rc.keyParts = rc.keyParts.map((kp: any) => ({
        ...kp,
        leftColumnId: mapCol(kp.leftColumnId, renames),
        leftColumnName: mapCol(kp.leftColumnName, renames),
        rightColumnId: mapCol(kp.rightColumnId, renames),
        rightColumnName: mapCol(kp.rightColumnName, renames),
      }));
    }
    if (Array.isArray(rc.comparisons)) {
      rc.comparisons = rc.comparisons.map((cp: any) => ({
        ...cp,
        leftColumnId: mapCol(cp.leftColumnId, renames),
        leftColumnName: mapCol(cp.leftColumnName, renames),
        rightColumnId: mapCol(cp.rightColumnId, renames),
        rightColumnName: mapCol(cp.rightColumnName, renames),
      }));
    }
  }
  if (operationId === 'validate.rules' && Array.isArray(cfg.rules)) {
    cfg.rules = cfg.rules.map((r: any) => {
      if (!r || typeof r !== 'object') return r;
      const next: Record<string, unknown> = { ...r };
      if (typeof next.columnId === 'string') {
        next.columnId = mapCol(next.columnId, renames);
      }
      if (Array.isArray(next.columnIds)) {
        next.columnIds = next.columnIds.map((id) =>
          typeof id === 'string' ? mapCol(id, renames) : id,
        );
      }
      if (typeof next.leftColumnId === 'string') {
        next.leftColumnId = mapCol(next.leftColumnId, renames);
      }
      if (typeof next.rightColumnId === 'string') {
        next.rightColumnId = mapCol(next.rightColumnId, renames);
      }
      if (typeof next.expression === 'string') {
        next.expression = next.expression.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
          return `[${mapCol(inner.trim(), renames)}]`;
        });
      }
      return next;
    });
  }

  return cfg;
}
