import { z } from 'zod';
import type { CoreColumnType } from '../model/types';
import { PlatformError } from '../model/types';

export const WORKFLOW_SCHEMA_VERSION = 2 as const;

export const CoreColumnTypeSchema = z.enum([
  'string',
  'number',
  'integer',
  'currency',
  'date',
  'boolean',
  'email',
  'identifier',
  'unknown',
]);

export const WorkflowExpectedColumnSchema = z.object({
  name: z.string().min(1),
  inferredType: CoreColumnTypeSchema.optional(),
  required: z.boolean().default(true),
});

export type WorkflowExpectedColumn = z.infer<typeof WorkflowExpectedColumnSchema>;

export const WorkflowInputSlotSchema = z.object({
  slotId: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  expectedColumns: z.array(WorkflowExpectedColumnSchema).default([]),
});

export type WorkflowInputSlot = z.infer<typeof WorkflowInputSlotSchema>;

export const WorkflowStepInputRefSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('input-slot'),
    slotId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('step-output'),
    stepId: z.string().min(1),
    outputSlot: z.string().min(1).default('dataset'),
  }),
]);

export type WorkflowStepInputRef = z.infer<typeof WorkflowStepInputRefSchema>;

export const WorkflowStepSchema = z.object({
  id: z.string().min(1),
  operationId: z.string().min(1),
  label: z.string().optional(),
  inputs: z.record(z.string(), WorkflowStepInputRefSchema),
  config: z.record(z.string(), z.unknown()).default({}),
  outputs: z.record(z.string(), z.string()).default({ dataset: 'dataset' }),
});

export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowDriftThresholdsSchema = z.object({
  maxRowCountDeltaPct: z.number().min(0).max(1000).default(25),
  flagAddedColumns: z.boolean().default(true),
  flagRemovedColumns: z.boolean().default(true),
  maxCategoryShiftPct: z.number().min(0).max(100).default(15),
});

export type WorkflowDriftThresholds = z.infer<typeof WorkflowDriftThresholdsSchema>;

export const DEFAULT_DRIFT_THRESHOLDS: WorkflowDriftThresholds = {
  maxRowCountDeltaPct: 25,
  flagAddedColumns: true,
  flagRemovedColumns: true,
  maxCategoryShiftPct: 15,
};

export const WorkflowRunMetricsSchema = z.object({
  runId: z.string().min(1),
  timestamp: z.number(),
  inputRowCounts: z.record(z.string(), z.number().int().min(0)),
  outputRowCount: z.number().int().min(0),
  outputColumns: z.array(z.string()),
  outputContentHash: z.string().optional(),
  categoryCounts: z.record(z.string(), z.number()).optional(),
});

export type WorkflowRunMetrics = z.infer<typeof WorkflowRunMetricsSchema>;

export const WorkflowDefinitionSchema = z.object({
  schemaVersion: z.literal(WORKFLOW_SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string().trim().min(1),
  description: z.string().default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
  inputSlots: z.array(WorkflowInputSlotSchema).min(1),
  steps: z.array(WorkflowStepSchema).min(1),
  driftThresholds: WorkflowDriftThresholdsSchema.default(DEFAULT_DRIFT_THRESHOLDS),
  lastRun: WorkflowRunMetricsSchema.optional(),
  tags: z.array(z.string()).optional(),
  templateId: z.string().optional(),
});

export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

/**
 * Legacy v1 shape supported transparently by `migrateWorkflow()`.
 */
const LegacyWorkflowV1Schema = z.object({
  schemaVersion: z.literal(1).optional(),
  id: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  expectedColumns: z.array(z.string()).optional(),
  steps: z
    .array(
      z.object({
        id: z.string().optional(),
        operationId: z.string().min(1),
        label: z.string().optional(),
        config: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .min(1),
});

/**
 * Migrates exported workflow JSON from version 1 or 2 into the strict current v2 schema.
 */
export function migrateWorkflow(raw: unknown, fromVersion?: number): WorkflowDefinition {
  if (!raw || typeof raw !== 'object') {
    throw new PlatformError({
      code: 'INVALID_WORKFLOW_JSON',
      title: 'Invalid workflow file',
      whatHappened: 'Expected a JSON workflow object, but received a non-object value.',
      whatIsUntouched: 'Saved workflows were not changed.',
      nextStep: 'Select a valid .json workflow file exported from ALVEIL.',
    });
  }

  const obj = raw as Record<string, unknown>;
  const detectedVersion =
    fromVersion ??
    (typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1);

  if (detectedVersion === WORKFLOW_SCHEMA_VERSION) {
    const parsed = WorkflowDefinitionSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new PlatformError({
        code: 'INVALID_WORKFLOW_JSON',
        title: 'Workflow JSON validation failed',
        whatHappened: issue
          ? `${issue.path.join('.') || 'workflow'}: ${issue.message}`
          : 'Workflow schema validation failed.',
        whatIsUntouched: 'Existing saved workflows remain unchanged.',
        nextStep: 'Check that all required workflow steps and input slots are present.',
      });
    }
    return parsed.data;
  }

  if (detectedVersion === 1) {
    const v1 = LegacyWorkflowV1Schema.safeParse(raw);
    if (!v1.success) {
      throw new PlatformError({
        code: 'INVALID_WORKFLOW_JSON',
        title: 'Could not migrate v1 workflow',
        whatHappened: v1.error.issues[0]?.message ?? 'Malformed v1 workflow JSON.',
        whatIsUntouched: 'Existing saved workflows remain unchanged.',
        nextStep: 'Verify the workflow JSON format before importing.',
      });
    }
    const now = Date.now();
    const slotId = 'source_1';
    const expectedColumns: WorkflowExpectedColumn[] = (v1.data.expectedColumns ?? []).map(
      (col): { name: string; inferredType?: CoreColumnType; required: boolean } => ({
        name: col,
        required: true,
      }),
    );

    const steps: WorkflowStep[] = v1.data.steps.map((s, idx) => {
      const stepId = s.id || `step_${idx + 1}`;
      return {
        id: stepId,
        operationId: s.operationId,
        label: s.label,
        inputs:
          idx === 0
            ? { dataset: { kind: 'input-slot', slotId } }
            : {
                dataset: {
                  kind: 'step-output',
                  stepId: v1.data.steps[idx - 1]?.id || `step_${idx}`,
                  outputSlot: 'dataset',
                },
              },
        config: s.config,
        outputs: { dataset: 'dataset' },
      };
    });

    return {
      schemaVersion: WORKFLOW_SCHEMA_VERSION,
      id: v1.data.id || `wf_migrated_${now}`,
      name: v1.data.name,
      description: v1.data.description ?? '',
      createdAt: v1.data.createdAt ?? now,
      updatedAt: v1.data.updatedAt ?? now,
      inputSlots: [
        {
          slotId,
          label: 'Primary input table',
          expectedColumns,
        },
      ],
      steps,
      driftThresholds: DEFAULT_DRIFT_THRESHOLDS,
    };
  }

  throw new PlatformError({
    code: 'UNSUPPORTED_WORKFLOW_VERSION',
    title: 'Unsupported workflow version',
    whatHappened: `Workflow schemaVersion "${String(detectedVersion)}" is newer than this version of ALVEIL supports.`,
    whatIsUntouched: 'Saved workflows were not modified.',
    nextStep: 'Update ALVEIL or export the workflow in schema version 2.',
  });
}

export function serializeWorkflowJson(workflow: WorkflowDefinition): string {
  return JSON.stringify(workflow, null, 2);
}
