import {
  migrateWorkflow,
  type WorkflowDefinition,
  type WorkflowRunMetrics,
} from '../core/workflows/types';

export const WORKFLOWS_STORAGE_KEY = 'alveil.workflows.v1';

export function loadSavedWorkflows(): WorkflowDefinition[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(WORKFLOWS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    const valid: WorkflowDefinition[] = [];
    for (const item of parsed) {
      try {
        valid.push(migrateWorkflow(item));
      } catch {
        // Ignore malformed legacy item cleanly
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function persistWorkflowList(workflows: readonly WorkflowDefinition[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify(workflows));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function upsertSavedWorkflow(
  workflow: WorkflowDefinition,
): WorkflowDefinition[] {
  const existing = loadSavedWorkflows();
  const idx = existing.findIndex((w) => w.id === workflow.id);
  const next =
    idx >= 0
      ? existing.map((w, i) => (i === idx ? workflow : w))
      : [workflow, ...existing];
  persistWorkflowList(next);
  return next;
}

export function deleteSavedWorkflow(workflowId: string): WorkflowDefinition[] {
  const next = loadSavedWorkflows().filter((w) => w.id !== workflowId);
  persistWorkflowList(next);
  return next;
}

export function recordWorkflowRunMetricsInStorage(
  workflowId: string,
  metrics: WorkflowRunMetrics,
): WorkflowDefinition[] {
  const next = loadSavedWorkflows().map((w) =>
    w.id === workflowId
      ? { ...w, updatedAt: metrics.timestamp, lastRun: metrics }
      : w,
  );
  persistWorkflowList(next);
  return next;
}

export function clearAllSavedWorkflows(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(WORKFLOWS_STORAGE_KEY);
  } catch {
    // ignore
  }
}
