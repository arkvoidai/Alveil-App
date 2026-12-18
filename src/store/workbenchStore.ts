import { create } from 'zustand';
import { CoreExecutor } from '../core/engine/Executor';
import { Ledger } from '../core/engine/Ledger';
import {
  createExecContext,
  type OperationPlan,
  type OperationPreview,
} from '../core/engine/Operation';
import type { LocalRunMetadataEntry } from '../core/engine/RunLogSummary';
import {
  columnarDatasetToDatasetVersion,
  datasetVersionToColumnarDataset,
} from '../core/engine/VersionBridge';
import { cleaningTypeToOperationId, type PrepareStepExecutionReport } from '../core/operations/prepareOps';
import { defaultRegistry } from '../core/operations/registry';
import { defaultIdGenerator } from '../core/model/id';
import type { DatasetVersion } from '../core/model/DatasetVersion';
import { createIdentityLineage } from '../core/model/Lineage';
import { buildWorkflowFromLedger } from '../core/workflows/ledgerExtractor';
import {
  dryRunWorkflow,
  runWorkflow,
  type WorkflowDriftReport,
  type WorkflowDryRunReport,
} from '../core/workflows/runner';
import { WORKFLOW_TEMPLATES } from '../core/workflows/templates';
import type { WorkflowDefinition } from '../core/workflows/types';
import {
  AUTOSAVE_ENABLED_BY_DEFAULT,
  defaultProjectRepository,
  exportAlveilArchiveBytes,
  importAlveilArchiveBytes,
  deleteSavedWorkflow,
  loadSavedWorkflows,
  recordWorkflowRunMetricsInStorage,
  serializeDatasetVersionRecord,
  deserializeDatasetVersionRecord,
  upsertSavedWorkflow,
  clearAllSavedValidationProfiles,
  deleteValidationProfileFromStorage,
  loadSavedValidationProfiles,
  upsertValidationProfileInStorage,
  type LocalStorageUsageSummary,
  type SavedProjectMeta,
  type SavedWorkspacePayload,
} from '../persistence';
import type { AuditPackInputFileSpec } from '../core/audit/auditPack';
import { encodeUtf8, sha256Bytes } from '../core/model/hash';
import {
  buildIssuesFromCleaningDerived,
  buildIssuesFromReconciliationRun,
  buildIssuesFromValidationReport,
  buildIssueFixPreview,
  bulkTransitionIssues,
  mergeIssuesPreservingDecisions,
  transitionIssueState,
  updateIssueNote,
} from '../core/issues/issueBuilders';
import type { Issue, IssueFixPreview, IssueState } from '../core/issues/types';
import {
  computeDatasetQualityScorecard,
  DEFAULT_QUALITY_WEIGHTS,
  type QualityWeights,
} from '../core/quality/scorecard';
import {
  buildQualityProfileSnapshot,
  type QualityProfileSnapshot,
} from '../core/quality/snapshot';
import {
  parseValidationProfileJson,
  type ValidationProfile,
  type ValidationReport,
  type ValidationRule,
} from '../core/validation/types';
import { buildCleanedCsvString } from '../engine/export/pureExporters';
import type {
  ColumnId,
  DatasetId,
  ReconciliationRun,
  Transformation,
} from '../engine/types';
import type {
  ColumnarDataset,
  ColumnProfile,
  ImportErrorPayload,
  ParsedFileInspection,
} from '../engine/import/types';
import { generateSampleDatasets } from '../engine/import/sampleData';
import type {
  CleaningOperationType,
  CleaningRecipe,
  CleaningStepStats,
  CleaningTransformation,
  DerivedDatasetResult,
  SuggestedFix,
} from '../engine/cleaning/types';
import type {
  ReconciliationConfig,
  ReconciliationRun as CompareRun,
  ReviewAnnotation,
} from '../engine/reconciliation/types';
import {
  deleteRecipeFromStorage,
  loadSavedRecipes,
  renameRecipeInStorage,
  saveRecipeToStorage,
} from '../engine/cleaning/recipes';
import { createPlatformExecutorBackend } from '../workers/coreExecutorBackend';
import { workerManager } from '../workers/workerManager';
import {
  appendLocalRunLog,
  clearLocalRunLog,
  loadLocalRunLog,
} from './runLog';

import {
  canBridgeFeature,
  getBridgeLimit,
  notifyBridgeLimitError,
  openBridgeUpgradePrompt,
  recordBridgeProcessedRows,
  trackBridgeTelemetry,
} from './entitlementBridge';

export type WorkbenchNavId =
  | 'home'
  | 'workspace'
  | 'import'
  | 'explorer'
  | 'clean'
  | 'combine'
  | 'transform'
  | 'reconcile'
  | 'merge'
  | 'validate'
  | 'issues'
  | 'reports'
  | 'workflows'
  | 'projects'
  | 'results'
  | 'export'
  | 'recipes'
  | 'team'
  | 'account'
  | 'billing'
  | 'settings'
  | 'help';

export type UiMode = 'guided' | 'advanced';

export interface ImportJobState {
  requestId: string;
  fileId: string;
  filename: string;
  byteSize: number;
  status: 'inspecting' | 'awaiting-wizard' | 'finalizing' | 'failed';
  stage: 'parsing' | 'inferring';
  percent: number;
  processedRows: number;
}

export interface PendingInspectionState {
  inspection: ParsedFileInspection;
  importedVia: 'file-picker' | 'dropzone';
}

const UI_PREFS_STORAGE_KEY = 'alveil.ui-preferences.v1';

interface PersistedUiPreferences {
  uiMode?: UiMode;
  railCollapsed?: boolean;
}

function readUiPreferences(): PersistedUiPreferences {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as PersistedUiPreferences;
    return {
      uiMode: parsed.uiMode === 'advanced' ? 'advanced' : 'guided',
      railCollapsed: Boolean(parsed.railCollapsed),
    };
  } catch {
    return {};
  }
}

function saveUiPreferences(prefs: PersistedUiPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export interface QueuedImportFile {
  file: File;
  via: 'file-picker' | 'dropzone';
}

export interface DatasetCleaningState {
  steps: CleaningTransformation[];
  pointer: number; // -1 = original unmodified dataset
  derived: DerivedDatasetResult | null;
  suggestions: SuggestedFix[];
  computing: boolean;
  showOriginal: boolean;
  flashTrigger: number;
  /** Immutable DatasetVersion ID produced at each cleaning step index (aligned 1:1 with steps). */
  versionIdsByStepIndex?: string[];
  /** Ledger run ID committed for each cleaning step index. */
  runIdsByStepIndex?: string[];
}

export function createEmptyCleaningState(): DatasetCleaningState {
  return {
    steps: [],
    pointer: -1,
    derived: null,
    suggestions: [],
    computing: false,
    showOriginal: false,
    flashTrigger: 0,
    versionIdsByStepIndex: [],
    runIdsByStepIndex: [],
  };
}

function createPlatformExecutor(): CoreExecutor {
  return new CoreExecutor({
    registry: defaultRegistry,
    idGen: defaultIdGenerator,
    backend: createPlatformExecutorBackend(defaultRegistry),
  });
}

let activeExecutor = createPlatformExecutor();
let compareAbortController: AbortController | null = null;
let workflowAbortController: AbortController | null = null;
let validationAbortController: AbortController | null = null;

// In-memory raw file bytes for Audit Pack SHA-256 verification (never persisted to browser storage without consent; cleared on workspace clear)
const pendingRawBytesByFileId = new Map<string, Uint8Array>();
const rawInputBytesByDatasetId = new Map<string, Uint8Array>();

export function getPlatformExecutor(): CoreExecutor {
  return activeExecutor;
}

export function registerPendingRawFileBytes(fileId: string, bytes: Uint8Array): void {
  pendingRawBytesByFileId.set(fileId, bytes);
}

export function releasePendingRawFileBytes(fileId: string): void {
  pendingRawBytesByFileId.delete(fileId);
}

export function getRawInputBytesForDataset(datasetId: string): Uint8Array | undefined {
  return rawInputBytesByDatasetId.get(datasetId);
}

export interface WorkbenchState {
  // UI shell & harmless preferences
  workspaceName: string;
  activeNav: WorkbenchNavId;
  uiMode: UiMode;
  railCollapsed: boolean;
  commandPaletteOpen: boolean;

  // Platform core references (backed by CoreExecutor + Ledger + VersionStore)
  ledgerTick: number;
  rootVersionIdByDatasetId: Record<DatasetId, string>;
  activeVersionIdByDatasetId: Record<DatasetId, string>;
  reconciliationOutputVersionsByRunId: Record<string, Readonly<Record<string, string>>>;
  runLog: LocalRunMetadataEntry[];

  // In-memory data (cleared on tab close)
  datasets: Record<DatasetId, ColumnarDataset>;
  datasetOrder: DatasetId[];
  activeDatasetId: DatasetId | null;
  selectedColumnId: ColumnId | null;
  profilesByKey: Record<string, ColumnProfile>;

  // Import pipeline state
  importJobs: ImportJobState[];
  queuedImportFiles: QueuedImportFile[];
  pendingInspection: PendingInspectionState | null;
  importError: ImportErrorPayload | null;

  // Non-destructive cleaning pipeline state (per dataset)
  cleaningByDatasetId: Record<DatasetId, DatasetCleaningState>;
  savedRecipes: CleaningRecipe[];

  // Reserved & Compare pipeline state
  transformationHistory: Transformation[];
  reconciliationResults: ReconciliationRun[];
  compareRuns: CompareRun[];
  activeCompareRunId: string | null;
  reviewAnnotationsByRunId: Record<string, Record<string, ReviewAnnotation>>;
  leftDatasetId: DatasetId | null;
  rightDatasetId: DatasetId | null;
  activeRun: ReconciliationRun | null;

  // Combine, Transform, Workflow & Local Persistence State (Batch 2)
  versionHistoryByDatasetId: Record<DatasetId, string[]>;
  savedWorkflows: WorkflowDefinition[];
  selectedWorkflowId: string | null;
  pendingTemplateId: string | null;
  lastDriftReport: WorkflowDriftReport | null;
  lastWorkflowRunInfo: {
    workflowId: string;
    workflowName: string;
    timestamp: number;
    outputDatasetId: string | null;
    driftReport: WorkflowDriftReport | null;
    ledgerRunIds: readonly string[];
  } | null;
  autosaveEnabled: boolean;
  savedProjects: SavedProjectMeta[];
  activeProjectId: string | null;
  storageUsage: LocalStorageUsageSummary | null;

  // Batch 3: Validation, Data Quality Scorecard, Unified Issues Inbox, and Audit Pack provenance
  validationProfiles: ValidationProfile[];
  validationRulesByDatasetId: Record<DatasetId, ValidationRule[]>;
  validationReportsByDatasetId: Record<DatasetId, ValidationReport>;
  validationSplitVersionsByDatasetId: Record<
    DatasetId,
    { passedVersionId: string; failedVersionId: string; reportVersionId: string }
  >;
  lastValidationConfigByDatasetId: Record<DatasetId, Record<string, unknown>>;
  qualityWeights: QualityWeights;
  qualitySnapshotsByDatasetKey: Record<string, QualityProfileSnapshot[]>;
  issues: Issue[];
  rawInputFilesByDatasetId: Record<DatasetId, AuditPackInputFileSpec>;

  // Actions
  setWorkspaceName: (name: string) => void;
  setActiveNav: (nav: WorkbenchNavId) => void;
  setUiMode: (mode: UiMode) => void;
  toggleRailCollapsed: () => void;
  setCommandPaletteOpen: (open: boolean) => void;

  setActiveDatasetId: (id: DatasetId | null) => void;
  setSelectedColumnId: (id: ColumnId | null) => void;
  upsertImportJob: (job: ImportJobState) => void;
  removeImportJob: (requestId: string) => void;
  enqueueImportFiles: (files: QueuedImportFile[]) => void;
  shiftQueuedImportFile: () => QueuedImportFile | undefined;
  clearQueuedImportFiles: () => void;
  setPendingInspection: (pending: PendingInspectionState | null) => void;
  setImportError: (error: ImportErrorPayload | null) => void;

  addDatasets: (datasets: ColumnarDataset[]) => void;
  removeDataset: (id: DatasetId) => void;
  setColumnProfile: (profile: ColumnProfile) => void;

  // Cleaning pipeline actions (committed through CoreExecutor + Ledger)
  applyCleaningStep: (
    datasetId: DatasetId,
    input: {
      operationType: CleaningOperationType;
      targetColumnIds: ColumnId[];
      config: Record<string, unknown>;
      summary: string;
      stats: CleaningStepStats;
    },
  ) => Promise<void>;
  applyRecipeToDataset: (
    datasetId: DatasetId,
    steps: CleaningTransformation[],
  ) => Promise<void>;
  undoCleaning: (datasetId: DatasetId) => Promise<void>;
  redoCleaning: (datasetId: DatasetId) => Promise<void>;
  jumpToCleaningStep: (datasetId: DatasetId, pointer: number) => Promise<void>;
  resetCleaningToOriginal: (datasetId: DatasetId) => Promise<void>;
  setShowOriginal: (datasetId: DatasetId, show: boolean) => void;
  refreshCleaningSuggestions: (datasetId: DatasetId) => Promise<void>;

  // Config-only recipes actions
  saveRecipe: (recipe: CleaningRecipe) => void;
  deleteRecipe: (recipeId: string) => void;
  renameRecipe: (recipeId: string, newName: string) => void;

  // Combine & Transform operations via CoreExecutor + Ledger
  resolveDatasetVersionForDataset: (datasetId: DatasetId) => DatasetVersion | null;
  planCoreOperation: (params: {
    operationId: string;
    inputsBySlot: Record<string, DatasetId>;
    config: unknown;
  }) => Promise<OperationPlan>;
  previewCoreOperation: (params: {
    operationId: string;
    inputsBySlot: Record<string, DatasetId>;
    config: unknown;
    maxRows?: number;
  }) => Promise<OperationPreview>;
  executeCoreOperation: (params: {
    operationId: string;
    inputsBySlot: Record<string, DatasetId>;
    config: unknown;
    outputFilename?: string;
    replaceTargetDatasetId?: DatasetId;
  }) => Promise<{
    dataset: ColumnarDataset;
    version: DatasetVersion;
    runId: string;
    report?: unknown;
  }>;
  undoDatasetOperation: (datasetId: DatasetId) => boolean;

  // Repeatable Workflows (Batch 2 Stage 3)
  setSelectedWorkflowId: (id: string | null) => void;
  setPendingTemplateId: (id: string | null) => void;
  saveWorkflowDefinition: (workflow: WorkflowDefinition) => void;
  deleteWorkflowDefinition: (workflowId: string) => void;
  saveWorkspaceAsWorkflow: (params: {
    name: string;
    description?: string;
  }) => WorkflowDefinition;
  openWorkflowTemplate: (templateId: string, opts?: { loadSample?: boolean }) => void;
  dryRunWorkflowAction: (params: {
    workflow: WorkflowDefinition;
    boundDatasetIdsBySlot: Record<string, DatasetId>;
    remappingsBySlot?: Record<string, Record<string, string>>;
  }) => Promise<WorkflowDryRunReport>;
  executeWorkflowAction: (params: {
    workflow: WorkflowDefinition;
    boundDatasetIdsBySlot: Record<string, DatasetId>;
    remappingsBySlot?: Record<string, Record<string, string>>;
    onProgress?: (ev: {
      stepIndex: number;
      totalSteps: number;
      stepId: string;
      operationId: string;
      percent: number;
      detail?: string;
    }) => void;
  }) => Promise<{
    outputDataset: ColumnarDataset | null;
    driftReport: WorkflowDriftReport | null;
    ledgerRunIds: readonly string[];
  }>;
  cancelWorkflowExecution: () => void;

  // Local Encrypted Projects & .alveil Archives (Batch 2 Stage 4 — Autosave OFF)
  refreshSavedProjects: () => Promise<void>;
  saveWorkspaceAsProject: (params: {
    id?: string;
    name: string;
    passphrase?: string;
  }) => Promise<SavedProjectMeta>;
  openSavedProject: (projectId: string, passphrase?: string) => Promise<SavedProjectMeta>;
  renameSavedProject: (projectId: string, newName: string) => Promise<void>;
  duplicateSavedProject: (projectId: string) => Promise<void>;
  deleteSavedProject: (projectId: string) => Promise<void>;
  exportCurrentWorkspaceArchive: (params: {
    projectName: string;
    passphrase?: string;
  }) => Promise<{ filename: string; bytes: Uint8Array }>;
  exportSavedProjectArchive: (params: {
    projectId: string;
    passphrase?: string;
  }) => Promise<{ filename: string; bytes: Uint8Array }>;
  importProjectArchiveFile: (
    bytes: Uint8Array,
    passphrase?: string,
  ) => Promise<{ projectName: string; datasetCount: number }>;
  deleteAllLocalData: () => Promise<void>;

  loadSampleData: () => { invoices: ColumnarDataset; bankExport: ColumnarDataset };
  clearWorkspace: () => void;
  clearLocalActivityLog: () => void;

  // Compare operations executed cleanly via CoreExecutor -> Ledger
  runCompareOperation: (
    params: {
      leftDatasetId: DatasetId;
      rightDatasetId: DatasetId;
      leftDataset: ColumnarDataset;
      rightDataset: ColumnarDataset;
      leftRowOriginIndices?: number[];
      rightRowOriginIndices?: number[];
      config: ReconciliationConfig;
    },
    onProgress?: (progress: { stage: string; percent: number; detail: string }) => void,
  ) => Promise<CompareRun>;
  cancelCompareOperation: () => void;
  recordCompareRun: (run: CompareRun) => void;
  setActiveCompareRunId: (id: string | null) => void;
  setReviewAnnotation: (
    runId: string,
    resultId: string,
    annotation: ReviewAnnotation,
  ) => void;

  /** Traces any row index inside a DatasetVersion back to source file(s) & line number(s). */
  traceDatasetRow: (datasetId: DatasetId, rowIndex: number) => ReturnType<CoreExecutor['versions']['traceRow']> | null;
  /** Exports an XLSX/CSV Artifact via registered CoreExecutor operation. */
  exportArtifactViaPlatform: (params: {
    operationId: 'export.xlsx' | 'export.csv';
    datasetId?: DatasetId;
    config: Record<string, unknown>;
  }) => Promise<{ filename: string; bytes: Uint8Array; mimeType: string; sha256: string }>;

  // Backward-compatible setters from foundation shell
  setLeftDataset: (id: DatasetId | null) => void;
  setRightDataset: (id: DatasetId | null) => void;
  resetSession: () => void;

  // Batch 3 Actions: Validation, Quality Scorecard, Issues Inbox, Audit Pack provenance
  attachImportedInputFileSpecs: (params: {
    fileId: string;
    importedDatasets: ColumnarDataset[];
    headerRowsBySheet: Record<string, number>;
    columnNamesBySheet: Record<string, string[]>;
  }) => void;
  setDatasetValidationRules: (datasetId: DatasetId, rules: ValidationRule[]) => void;
  saveValidationProfile: (profile: ValidationProfile) => void;
  deleteValidationProfile: (profileId: string) => void;
  importValidationProfileJson: (raw: unknown) => ValidationProfile;
  runValidationCheck: (params: {
    datasetId: DatasetId;
    rules: ValidationRule[];
    referenceDatasetId?: DatasetId;
    passMode?: 'no-errors' | 'no-issues';
    profileId?: string;
    profileName?: string;
    onProgress?: (ev: { percent: number; detail?: string }) => void;
  }) => Promise<ValidationReport>;
  cancelValidationCheck: () => void;
  openValidationSplitDataset: (
    sourceDatasetId: DatasetId,
    split: 'passed' | 'failed' | 'report',
  ) => DatasetId | null;
  setQualityWeights: (weights: QualityWeights) => void;
  captureQualitySnapshot: (datasetId: DatasetId) => QualityProfileSnapshot | null;
  setIssueState: (issueId: string, state: IssueState, note?: string) => void;
  bulkSetIssueState: (issueIds: readonly string[], state: IssueState) => void;
  setIssueNote: (issueId: string, note: string) => void;
  previewIssueFix: (issue: Issue) => Promise<IssueFixPreview>;
  applyIssueFix: (issue: Issue) => Promise<{
    affectedRowCount: number;
    runId: string;
    summary: string;
  }>;
}

const initialPrefs = readUiPreferences();

function syncCleaningPipelineWorkerPayload(
  original: ColumnarDataset,
  steps: CleaningTransformation[],
  pointer: number,
): Promise<DerivedDatasetResult> {
  return workerManager.runCleaningPipeline({
    originalDataset: original,
    steps,
    pointer,
  });
}

function registerRootDatasetInExecutor(ds: ColumnarDataset): {
  version: DatasetVersion;
  runId: string;
} {
  const versionId = defaultIdGenerator.next('ver');
  const rootVer = columnarDatasetToDatasetVersion({
    dataset: ds,
    versionId,
    label: ds.meta.sheetName
      ? `${ds.meta.sourceFilename} (${ds.meta.sheetName})`
      : ds.meta.sourceFilename,
    parentIds: [],
    rootVersionId: versionId,
    operationRunId: null,
    lineage: {
      kind: 'root',
      origin: {
        filename: ds.meta.sourceFilename,
        format: ds.meta.format,
        sheetName: ds.meta.sheetName,
        headerRowIndex: 0,
        byteSize: ds.meta.provenance.byteSize,
        lastModifiedAt: ds.meta.provenance.lastModifiedAt,
        delimiter: ds.meta.provenance.delimiter,
        encoding: ds.meta.provenance.encoding,
        importedVia: ds.meta.provenance.importedVia,
      },
    },
    createdAt: ds.meta.createdAt,
  });
  activeExecutor.versions.put(rootVer);
  const runId = defaultIdGenerator.next('run');
  const committed = activeExecutor.ledger.append({
    id: runId,
    operationId: 'ingest.file',
    operationVersion: '1.0.0',
    timestamp: ds.meta.createdAt,
    durationMs: 1,
    inputVersionIds: {},
    outputVersionIds: { dataset: rootVer.id },
    config: { importedVia: ds.meta.provenance.importedVia, format: ds.meta.format },
    configSummary: { format: ds.meta.format },
    summary: `Loaded ${rootVer.label} (${ds.rowCount.toLocaleString()} rows)`,
    stats: { rows: ds.rowCount, columns: ds.meta.columns.length },
  });
  appendLocalRunLog({
    runId: committed.id,
    operationId: committed.operationId,
    title: 'Import spreadsheet',
    timestamp: committed.timestamp,
    durationMs: committed.durationMs,
    inputRows: ds.rowCount,
    outputRows: ds.rowCount,
  });
  return { version: rootVer, runId: committed.id };
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  workspaceName: 'Untitled Workspace',
  activeNav: 'home',
  uiMode: initialPrefs.uiMode ?? 'guided',
  railCollapsed: initialPrefs.railCollapsed ?? false,
  commandPaletteOpen: false,

  ledgerTick: 0,
  rootVersionIdByDatasetId: {} as Record<DatasetId, string>,
  activeVersionIdByDatasetId: {} as Record<DatasetId, string>,
  reconciliationOutputVersionsByRunId: {},
  runLog: loadLocalRunLog(),

  datasets: {} as Record<DatasetId, ColumnarDataset>,
  datasetOrder: [],
  activeDatasetId: null,
  selectedColumnId: null,
  profilesByKey: {},

  importJobs: [],
  queuedImportFiles: [],
  pendingInspection: null,
  importError: null,

  cleaningByDatasetId: {} as Record<DatasetId, DatasetCleaningState>,
  savedRecipes: loadSavedRecipes(),

  transformationHistory: [],
  reconciliationResults: [],
  compareRuns: [],
  activeCompareRunId: null,
  reviewAnnotationsByRunId: {},
  leftDatasetId: null,
  rightDatasetId: null,
  activeRun: null,

  versionHistoryByDatasetId: {} as Record<DatasetId, string[]>,
  savedWorkflows: loadSavedWorkflows(),
  selectedWorkflowId: null,
  pendingTemplateId: null,
  lastDriftReport: null,
  lastWorkflowRunInfo: null,
  autosaveEnabled: AUTOSAVE_ENABLED_BY_DEFAULT,
  savedProjects: [],
  activeProjectId: null,
  storageUsage: null,

  validationProfiles: loadSavedValidationProfiles(),
  validationRulesByDatasetId: {} as Record<DatasetId, ValidationRule[]>,
  validationReportsByDatasetId: {} as Record<DatasetId, ValidationReport>,
  validationSplitVersionsByDatasetId: {} as Record<
    DatasetId,
    { passedVersionId: string; failedVersionId: string; reportVersionId: string }
  >,
  lastValidationConfigByDatasetId: {} as Record<DatasetId, Record<string, unknown>>,
  qualityWeights: DEFAULT_QUALITY_WEIGHTS,
  qualitySnapshotsByDatasetKey: {},
  issues: [],
  rawInputFilesByDatasetId: {} as Record<DatasetId, AuditPackInputFileSpec>,

  setWorkspaceName: (name) =>
    set({
      workspaceName: name.trim().length > 0 ? name : 'Untitled Workspace',
    }),

  setActiveNav: (nav) => set({ activeNav: nav }),

  setUiMode: (mode) => {
    saveUiPreferences({ uiMode: mode, railCollapsed: get().railCollapsed });
    set({ uiMode: mode });
  },

  toggleRailCollapsed: () => {
    const next = !get().railCollapsed;
    saveUiPreferences({ uiMode: get().uiMode, railCollapsed: next });
    set({ railCollapsed: next });
  },

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  setActiveDatasetId: (id) =>
    set((state) => {
      const ds = id ? state.datasets[id] : undefined;
      return {
        activeDatasetId: id,
        selectedColumnId: ds?.columnOrder[0] ?? null,
      };
    }),

  setSelectedColumnId: (id) => set({ selectedColumnId: id }),

  upsertImportJob: (job) =>
    set((state) => {
      const idx = state.importJobs.findIndex((j) => j.requestId === job.requestId);
      if (idx === -1) {
        return { importJobs: [...state.importJobs, job] };
      }
      const next = [...state.importJobs];
      next[idx] = job;
      return { importJobs: next };
    }),

  removeImportJob: (requestId) =>
    set((state) => ({
      importJobs: state.importJobs.filter((j) => j.requestId !== requestId),
    })),

  enqueueImportFiles: (files) =>
    set((state) => ({
      queuedImportFiles: [...state.queuedImportFiles, ...files],
    })),

  shiftQueuedImportFile: () => {
    const queue = get().queuedImportFiles;
    if (queue.length === 0) {
      return undefined;
    }
    const [next, ...rest] = queue;
    set({ queuedImportFiles: rest });
    return next;
  },

  clearQueuedImportFiles: () => set({ queuedImportFiles: [] }),

  setPendingInspection: (pending) => set({ pendingInspection: pending }),

  setImportError: (error) => set({ importError: error }),

  addDatasets: (newDatasets) =>
    set((state) => {
      if (newDatasets.length === 0) {
        return state;
      }
      const nextDatasets = { ...state.datasets };
      const nextOrder = [...state.datasetOrder];
      const nextRootMap = { ...state.rootVersionIdByDatasetId };
      const nextActiveMap = { ...state.activeVersionIdByDatasetId };
      const nextSnapshots = { ...state.qualitySnapshotsByDatasetKey };
      const nextRawSpecs = { ...state.rawInputFilesByDatasetId };

      for (const ds of newDatasets) {
        const id = ds.meta.id;
        nextDatasets[id] = ds;
        if (!nextOrder.includes(id)) {
          nextOrder.push(id);
        }
        const { version } = registerRootDatasetInExecutor(ds);
        nextRootMap[id] = version.id;
        nextActiveMap[id] = version.id;

        // Capture initial profile snapshot automatically on load so subsequent uploads can show schema & distribution drift
        const scorecard = computeDatasetQualityScorecard({
          dataset: version,
          weights: state.qualityWeights,
        });
        const snap = buildQualityProfileSnapshot({
          id: `snap_${version.id}`,
          datasetKey: ds.meta.sourceFilename.toLowerCase(),
          dataset: version,
          scorecard,
        });
        const key = ds.meta.sourceFilename.toLowerCase();
        nextSnapshots[key] = [...(nextSnapshots[key] ?? []), snap];

        // Provide fallback raw CSV spec when bytes weren't uploaded via file input (e.g. sample data)
        if (!nextRawSpecs[id] && !rawInputBytesByDatasetId.has(id)) {
          const csvBytes = encodeUtf8(buildCleanedCsvString(ds, ','));
          rawInputBytesByDatasetId.set(id, csvBytes);
          nextRawSpecs[id] = {
            slotId: id,
            datasetId: id,
            filename: ds.meta.sourceFilename.endsWith('.xlsx')
              ? `${ds.meta.sourceFilename.replace(/\.xlsx$/i, '')}.csv`
              : ds.meta.sourceFilename,
            format: 'csv',
            byteSize: csvBytes.byteLength,
            sha256: sha256Bytes(csvBytes),
            parseConfig: {
              headerRowIndex: 0,
              sheetName: null,
              delimiter: ',',
              encoding: 'UTF-8',
              columnNames: ds.meta.columns.map((c) => c.displayName),
            },
          };
        }
      }

      const firstNew = newDatasets[0]!;
      const leftId = state.leftDatasetId ?? nextOrder[0] ?? null;
      const rightId =
        state.rightDatasetId ?? (nextOrder.length > 1 ? nextOrder[1] ?? null : null);

      trackBridgeTelemetry('file_added', { format: firstNew.meta.format });

      return {
        datasets: nextDatasets,
        datasetOrder: nextOrder,
        rootVersionIdByDatasetId: nextRootMap,
        activeVersionIdByDatasetId: nextActiveMap,
        qualitySnapshotsByDatasetKey: nextSnapshots,
        rawInputFilesByDatasetId: nextRawSpecs,
        runLog: loadLocalRunLog(),
        ledgerTick: state.ledgerTick + newDatasets.length,
        activeDatasetId: firstNew.meta.id,
        selectedColumnId: firstNew.columnOrder[0] ?? null,
        leftDatasetId: leftId,
        rightDatasetId: rightId,
        importError: null,
      };
    }),

  removeDataset: (id) =>
    set((state) => {
      const nextDatasets = { ...state.datasets };
      delete nextDatasets[id];
      const nextCleaning = { ...state.cleaningByDatasetId };
      delete nextCleaning[id];
      const nextRootMap = { ...state.rootVersionIdByDatasetId };
      delete nextRootMap[id];
      const nextActiveMap = { ...state.activeVersionIdByDatasetId };
      delete nextActiveMap[id];
      const nextOrder = state.datasetOrder.filter((dId) => dId !== id);
      const nextProfiles: Record<string, ColumnProfile> = {};
      for (const [k, v] of Object.entries(state.profilesByKey)) {
        if (!k.startsWith(`${id}:`)) {
          nextProfiles[k] = v;
        }
      }

      const nextActive =
        state.activeDatasetId === id ? (nextOrder[0] ?? null) : state.activeDatasetId;
      const nextSelected =
        nextActive && nextDatasets[nextActive]
          ? nextDatasets[nextActive].columnOrder[0] ?? null
          : null;

      return {
        datasets: nextDatasets,
        cleaningByDatasetId: nextCleaning,
        rootVersionIdByDatasetId: nextRootMap,
        activeVersionIdByDatasetId: nextActiveMap,
        datasetOrder: nextOrder,
        activeDatasetId: nextActive,
        selectedColumnId: nextSelected,
        profilesByKey: nextProfiles,
        leftDatasetId: state.leftDatasetId === id ? nextOrder[0] ?? null : state.leftDatasetId,
        rightDatasetId:
          state.rightDatasetId === id ? nextOrder[1] ?? null : state.rightDatasetId,
      };
    }),

  setColumnProfile: (profile) =>
    set((state) => ({
      profilesByKey: {
        ...state.profilesByKey,
        [`${profile.datasetId}:${profile.columnId}`]: profile,
      },
    })),

  applyCleaningStep: async (datasetId, input) => {
    const original = get().datasets[datasetId];
    if (!original) {
      return;
    }
    const existing = get().cleaningByDatasetId[datasetId] ?? createEmptyCleaningState();
    const truncatedSteps = existing.steps.slice(0, existing.pointer + 1);
    const truncatedVerIds = (existing.versionIdsByStepIndex ?? []).slice(0, existing.pointer + 1);
    const truncatedRunIds = (existing.runIdsByStepIndex ?? []).slice(0, existing.pointer + 1);

    const parentVersionId =
      existing.pointer >= 0
        ? truncatedVerIds[existing.pointer] ?? get().rootVersionIdByDatasetId[datasetId]
        : get().rootVersionIdByDatasetId[datasetId];
    const parentRunId =
      existing.pointer >= 0 ? truncatedRunIds[existing.pointer] ?? undefined : undefined;

    const newStep: CleaningTransformation = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      operationType: input.operationType,
      targetColumnIds: input.targetColumnIds,
      config: input.config,
      createdAt: Date.now(),
      status: 'applied',
      stats: input.stats,
      summary: input.summary,
    };

    const nextSteps = [...truncatedSteps, newStep];
    const nextPointer = nextSteps.length - 1;

    set((state) => ({
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...existing,
          steps: nextSteps,
          pointer: nextPointer,
          computing: true,
          showOriginal: false,
        },
      },
    }));

    // Commit through CoreExecutor -> OperationRegistry -> Ledger when version is registered
    let committedVersionId: string | undefined;
    let committedRunId: string | undefined;
    if (parentVersionId && activeExecutor.versions.has(parentVersionId)) {
      const opId = cleaningTypeToOperationId(input.operationType);
      try {
        const res = await activeExecutor.run({
          operationId: opId,
          inputs: { dataset: parentVersionId },
          config: {
            targetColumnIds: input.targetColumnIds,
            ...input.config,
          },
          parentRunId,
        });
        const outVer = res.outputs.versions?.['dataset'];
        committedVersionId = outVer?.id;
        committedRunId = res.run.id;

        const inputRows = activeExecutor.versions.get(parentVersionId)?.rowCount ?? original.rowCount;
        recordBridgeProcessedRows(inputRows);
        trackBridgeTelemetry('operation_run', { operationId: opId });
        appendLocalRunLog({
          runId: res.run.id,
          operationId: opId,
          title: defaultRegistry.require(opId).title,
          timestamp: res.run.timestamp,
          durationMs: res.run.durationMs,
          inputRows,
          outputRows: outVer?.rowCount ?? inputRows,
        });
      } catch (err) {
        notifyBridgeLimitError(err);
        set((state) => ({
          cleaningByDatasetId: {
            ...state.cleaningByDatasetId,
            [datasetId]: existing,
          },
        }));
        throw err;
      }
    }

    const result = await syncCleaningPipelineWorkerPayload(
      original,
      nextSteps,
      nextPointer,
    );

    const latest = get().cleaningByDatasetId[datasetId];
    if (!latest || latest.pointer !== nextPointer) {
      return;
    }

    const suggestions = await workerManager.suggestCleaningFixes(result.dataset);
    const cleaningIssues = buildIssuesFromCleaningDerived({
      datasetId,
      datasetVersionId: committedVersionId ?? parentVersionId,
      sourceFilename: original.meta.sourceFilename,
      derived: result,
      runId: committedRunId ?? `clean_${Date.now()}`,
    });

    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      runLog: loadLocalRunLog(),
      issues:
        cleaningIssues.length > 0
          ? mergeIssuesPreservingDecisions(state.issues, cleaningIssues)
          : state.issues,
      activeVersionIdByDatasetId: committedVersionId
        ? { ...state.activeVersionIdByDatasetId, [datasetId]: committedVersionId }
        : state.activeVersionIdByDatasetId,
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...latest,
          derived: result,
          suggestions,
          computing: false,
          flashTrigger: Date.now(),
          versionIdsByStepIndex: committedVersionId
            ? [...truncatedVerIds, committedVersionId]
            : truncatedVerIds,
          runIdsByStepIndex: committedRunId
            ? [...truncatedRunIds, committedRunId]
            : truncatedRunIds,
        },
      },
      transformationHistory: nextSteps.slice(0, nextPointer + 1).map((s) => ({
        id: s.id as Transformation['id'],
        datasetId,
        kind: 'trim-whitespace',
        targetColumnIds: s.targetColumnIds,
        params: {},
        createdAt: s.createdAt,
        affectedRowCount: s.stats.affectedCount,
        reversible: true,
        summary: s.summary,
      })),
    }));
  },

  applyRecipeToDataset: async (datasetId, stepsToAdd) => {
    const original = get().datasets[datasetId];
    if (!original || stepsToAdd.length === 0) {
      return;
    }
    const existing = get().cleaningByDatasetId[datasetId] ?? createEmptyCleaningState();
    const baseSteps = existing.steps.slice(0, existing.pointer + 1);
    const nextSteps = [...baseSteps, ...stepsToAdd];
    const nextPointer = nextSteps.length - 1;

    set((state) => ({
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...existing,
          steps: nextSteps,
          pointer: nextPointer,
          computing: true,
          showOriginal: false,
        },
      },
    }));

    // Commit each step through CoreExecutor cleanly so Ledger has full lineage
    const verIds = [...(existing.versionIdsByStepIndex ?? []).slice(0, existing.pointer + 1)];
    const runIds = [...(existing.runIdsByStepIndex ?? []).slice(0, existing.pointer + 1)];
    let curVerId =
      existing.pointer >= 0
        ? verIds[existing.pointer] ?? get().rootVersionIdByDatasetId[datasetId]
        : get().rootVersionIdByDatasetId[datasetId];
    let curRunId = existing.pointer >= 0 ? runIds[existing.pointer] : undefined;

    for (const s of stepsToAdd) {
      if (curVerId && activeExecutor.versions.has(curVerId)) {
        const opId = cleaningTypeToOperationId(s.operationType);
        const res = await activeExecutor.run({
          operationId: opId,
          inputs: { dataset: curVerId },
          config: { targetColumnIds: s.targetColumnIds, ...s.config },
          parentRunId: curRunId,
        });
        const outVer = res.outputs.versions?.['dataset'];
        if (outVer) {
          verIds.push(outVer.id);
          runIds.push(res.run.id);
          appendLocalRunLog({
            runId: res.run.id,
            operationId: opId,
            title: defaultRegistry.require(opId).title,
            timestamp: res.run.timestamp,
            durationMs: res.run.durationMs,
            inputRows: activeExecutor.versions.get(curVerId)?.rowCount ?? original.rowCount,
            outputRows: outVer.rowCount,
          });
          curVerId = outVer.id;
          curRunId = res.run.id;
        }
      }
    }

    const result = await syncCleaningPipelineWorkerPayload(
      original,
      nextSteps,
      nextPointer,
    );

    const nextStepsUpdated = nextSteps.map((s) => ({
      ...s,
      stats: result.stepStatsByStepId[s.id] ?? s.stats,
    }));

    const suggestions = await workerManager.suggestCleaningFixes(result.dataset);
    set((state) => ({
      ledgerTick: state.ledgerTick + stepsToAdd.length,
      runLog: loadLocalRunLog(),
      activeVersionIdByDatasetId: curVerId
        ? { ...state.activeVersionIdByDatasetId, [datasetId]: curVerId }
        : state.activeVersionIdByDatasetId,
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...(state.cleaningByDatasetId[datasetId] ?? existing),
          steps: nextStepsUpdated,
          pointer: nextPointer,
          derived: result,
          suggestions,
          computing: false,
          flashTrigger: Date.now(),
          versionIdsByStepIndex: verIds,
          runIdsByStepIndex: runIds,
        },
      },
    }));
  },

  undoCleaning: async (datasetId) => {
    const cur = get().cleaningByDatasetId[datasetId];
    if (!cur || cur.pointer < 0) {
      return;
    }
    await get().jumpToCleaningStep(datasetId, cur.pointer - 1);
  },

  redoCleaning: async (datasetId) => {
    const cur = get().cleaningByDatasetId[datasetId];
    if (!cur || cur.pointer >= cur.steps.length - 1) {
      return;
    }
    await get().jumpToCleaningStep(datasetId, cur.pointer + 1);
  },

  jumpToCleaningStep: async (datasetId, pointer) => {
    const original = get().datasets[datasetId];
    const cur = get().cleaningByDatasetId[datasetId];
    if (!original || !cur) {
      return;
    }
    const clamped = Math.max(-1, Math.min(cur.steps.length - 1, pointer));
    const targetVerId =
      clamped >= 0
        ? cur.versionIdsByStepIndex?.[clamped] ?? get().rootVersionIdByDatasetId[datasetId]
        : get().rootVersionIdByDatasetId[datasetId];
    const targetRunId = clamped >= 0 ? cur.runIdsByStepIndex?.[clamped] ?? null : null;

    if (targetRunId && activeExecutor.ledger.getRun(targetRunId)) {
      activeExecutor.ledger.checkout(targetRunId);
    }

    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      activeVersionIdByDatasetId: targetVerId
        ? { ...state.activeVersionIdByDatasetId, [datasetId]: targetVerId }
        : state.activeVersionIdByDatasetId,
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...cur,
          pointer: clamped,
          computing: true,
          showOriginal: false,
        },
      },
    }));

    const result = await syncCleaningPipelineWorkerPayload(
      original,
      cur.steps,
      clamped,
    );

    const suggestions = await workerManager.suggestCleaningFixes(result.dataset);
    set((state) => ({
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...(state.cleaningByDatasetId[datasetId] ?? cur),
          pointer: clamped,
          derived: result,
          suggestions,
          computing: false,
        },
      },
    }));
  },

  resetCleaningToOriginal: async (datasetId) => {
    const original = get().datasets[datasetId];
    if (!original) {
      return;
    }
    const rootVerId = get().rootVersionIdByDatasetId[datasetId];
    const suggestions = await workerManager.suggestCleaningFixes(original);
    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      activeVersionIdByDatasetId: rootVerId
        ? { ...state.activeVersionIdByDatasetId, [datasetId]: rootVerId }
        : state.activeVersionIdByDatasetId,
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          steps: [],
          pointer: -1,
          derived: null,
          suggestions,
          computing: false,
          showOriginal: false,
          flashTrigger: 0,
          versionIdsByStepIndex: [],
          runIdsByStepIndex: [],
        },
      },
      transformationHistory: [],
    }));
  },

  setShowOriginal: (datasetId, show) =>
    set((state) => {
      const cur = state.cleaningByDatasetId[datasetId] ?? createEmptyCleaningState();
      return {
        cleaningByDatasetId: {
          ...state.cleaningByDatasetId,
          [datasetId]: {
            ...cur,
            showOriginal: show,
          },
        },
      };
    }),

  refreshCleaningSuggestions: async (datasetId) => {
    const original = get().datasets[datasetId];
    if (!original) {
      return;
    }
    const cur = get().cleaningByDatasetId[datasetId] ?? createEmptyCleaningState();
    const targetDataset = cur.derived?.dataset ?? original;
    const suggestions = await workerManager.suggestCleaningFixes(targetDataset);
    set((state) => ({
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...(state.cleaningByDatasetId[datasetId] ?? cur),
          suggestions,
        },
      },
    }));
  },

  saveRecipe: (recipe) => {
    const updated = saveRecipeToStorage(recipe);
    set({ savedRecipes: updated });
  },

  deleteRecipe: (recipeId) => {
    const updated = deleteRecipeFromStorage(recipeId);
    set({ savedRecipes: updated });
  },

  renameRecipe: (recipeId, newName) => {
    const updated = renameRecipeInStorage(recipeId, newName);
    set({ savedRecipes: updated });
  },

  resolveDatasetVersionForDataset: (datasetId) => {
    const state = get();
    const activeVerId = state.activeVersionIdByDatasetId[datasetId];
    if (activeVerId && activeExecutor.versions.has(activeVerId)) {
      return activeExecutor.versions.get(activeVerId) ?? null;
    }
    const ds = state.datasets[datasetId];
    if (!ds) {
      return null;
    }
    const { version } = registerRootDatasetInExecutor(ds);
    set((s) => ({
      rootVersionIdByDatasetId: { ...s.rootVersionIdByDatasetId, [datasetId]: version.id },
      activeVersionIdByDatasetId: { ...s.activeVersionIdByDatasetId, [datasetId]: version.id },
      ledgerTick: s.ledgerTick + 1,
    }));
    return version;
  },

  planCoreOperation: async ({ operationId, inputsBySlot, config }) => {
    const resolved: Record<string, DatasetVersion> = {};
    for (const [slot, dsId] of Object.entries(inputsBySlot)) {
      const ver = get().resolveDatasetVersionForDataset(dsId);
      if (!ver) {
        throw new Error(`Input dataset for "${slot}" is missing.`);
      }
      resolved[slot] = ver;
    }
    const ctx = createExecContext({
      runId: defaultIdGenerator.next('plan'),
      idGen: defaultIdGenerator,
      memoryCeilingBytes: 256 * 1024 * 1024,
    });
    return activeExecutor.registry.plan(operationId, resolved, config, ctx);
  },

  previewCoreOperation: async ({ operationId, inputsBySlot, config }) => {
    const resolved: Record<string, DatasetVersion> = {};
    for (const [slot, dsId] of Object.entries(inputsBySlot)) {
      const ver = get().resolveDatasetVersionForDataset(dsId);
      if (!ver) {
        throw new Error(`Input dataset for "${slot}" is missing.`);
      }
      resolved[slot] = ver;
    }
    const ctx = createExecContext({
      runId: defaultIdGenerator.next('prev'),
      idGen: defaultIdGenerator,
      memoryCeilingBytes: 256 * 1024 * 1024,
    });
    return activeExecutor.registry.preview(operationId, resolved, config, ctx);
  },

  executeCoreOperation: async ({
    operationId,
    inputsBySlot,
    config,
    outputFilename,
    replaceTargetDatasetId,
  }) => {
    const inputVerIds: Record<string, string> = {};
    let totalInputRows = 0;
    for (const [slot, dsId] of Object.entries(inputsBySlot)) {
      const ver = get().resolveDatasetVersionForDataset(dsId);
      if (!ver) {
        throw new Error(`Selected table for "${slot}" is no longer loaded.`);
      }
      inputVerIds[slot] = ver.id;
      totalInputRows += ver.rowCount;
    }

    let res;
    try {
      res = await activeExecutor.run({
        operationId,
        inputs: inputVerIds,
        config,
      });
    } catch (err) {
      notifyBridgeLimitError(err);
      throw err;
    }

    const outVer =
      res.outputs.versions?.['dataset'] ??
      (res.outputs.versions ? Object.values(res.outputs.versions)[0] : undefined);
    if (!outVer) {
      throw new Error(`Operation "${operationId}" did not output a dataset version.`);
    }

    recordBridgeProcessedRows(totalInputRows);
    trackBridgeTelemetry('operation_run', { operationId });

    appendLocalRunLog({
      runId: res.run.id,
      operationId,
      title: defaultRegistry.require(operationId).title,
      timestamp: res.run.timestamp,
      durationMs: res.run.durationMs,
      inputRows: totalInputRows,
      outputRows: outVer.rowCount,
    });

    if (replaceTargetDatasetId && get().datasets[replaceTargetDatasetId]) {
      const prevVerId = get().activeVersionIdByDatasetId[replaceTargetDatasetId];
      const updatedColumnar = datasetVersionToColumnarDataset(
        outVer,
        replaceTargetDatasetId,
      );
      set((state) => ({
        ledgerTick: state.ledgerTick + 1,
        runLog: loadLocalRunLog(),
        datasets: {
          ...state.datasets,
          [replaceTargetDatasetId]: updatedColumnar,
        },
        activeVersionIdByDatasetId: {
          ...state.activeVersionIdByDatasetId,
          [replaceTargetDatasetId]: outVer.id,
        },
        versionHistoryByDatasetId: prevVerId
          ? {
              ...state.versionHistoryByDatasetId,
              [replaceTargetDatasetId]: [
                ...(state.versionHistoryByDatasetId[replaceTargetDatasetId] ?? []),
                prevVerId,
              ],
            }
          : state.versionHistoryByDatasetId,
        selectedColumnId:
          updatedColumnar.columnOrder.includes(state.selectedColumnId as ColumnId)
            ? state.selectedColumnId
            : updatedColumnar.columnOrder[0] ?? null,
      }));
      return {
        dataset: updatedColumnar,
        version: outVer,
        runId: res.run.id,
        report: res.outputs.report,
      };
    }

    const newDatasetId = `ds_${outVer.id}` as DatasetId;
    const baseColumnar = datasetVersionToColumnarDataset(outVer, newDatasetId);
    const derivedColumnar: ColumnarDataset = outputFilename?.trim()
      ? {
          ...baseColumnar,
          meta: {
            ...baseColumnar.meta,
            sourceFilename: outputFilename.trim(),
          },
        }
      : baseColumnar;

    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      runLog: loadLocalRunLog(),
      datasets: {
        ...state.datasets,
        [newDatasetId]: derivedColumnar,
      },
      datasetOrder: [...state.datasetOrder, newDatasetId],
      rootVersionIdByDatasetId: {
        ...state.rootVersionIdByDatasetId,
        [newDatasetId]: outVer.id,
      },
      activeVersionIdByDatasetId: {
        ...state.activeVersionIdByDatasetId,
        [newDatasetId]: outVer.id,
      },
      activeDatasetId: newDatasetId,
      selectedColumnId: derivedColumnar.columnOrder[0] ?? null,
    }));

    return {
      dataset: derivedColumnar,
      version: outVer,
      runId: res.run.id,
      report: res.outputs.report,
    };
  },

  undoDatasetOperation: (datasetId) => {
    const history = get().versionHistoryByDatasetId[datasetId];
    if (!history || history.length === 0) {
      return false;
    }
    const prevVerId = history[history.length - 1]!;
    const prevVer = activeExecutor.versions.get(prevVerId);
    if (!prevVer) {
      return false;
    }
    const restoredColumnar = datasetVersionToColumnarDataset(prevVer, datasetId);
    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      datasets: {
        ...state.datasets,
        [datasetId]: restoredColumnar,
      },
      activeVersionIdByDatasetId: {
        ...state.activeVersionIdByDatasetId,
        [datasetId]: prevVer.id,
      },
      versionHistoryByDatasetId: {
        ...state.versionHistoryByDatasetId,
        [datasetId]: history.slice(0, -1),
      },
      selectedColumnId: restoredColumnar.columnOrder[0] ?? null,
    }));
    return true;
  },

  setSelectedWorkflowId: (id) => set({ selectedWorkflowId: id }),
  setPendingTemplateId: (id) => set({ pendingTemplateId: id }),

  saveWorkflowDefinition: (workflow) => {
    const existing = get().savedWorkflows.some((w) => w.id === workflow.id);
    const maxWf = getBridgeLimit('savedWorkflows');
    if (!existing && maxWf !== null && get().savedWorkflows.length >= maxWf) {
      openBridgeUpgradePrompt({
        blockedAction: `Save more than ${maxWf} workflows`,
        reason: `Free plan supports up to ${maxWf} local saved workflows. Upgrade to Pro or start a 14-day Pro trial for unlimited workflows.`,
        requiredPlan: 'pro',
        limitKey: 'savedWorkflows',
      });
      throw new Error(`Free plan limit reached (${maxWf} saved workflows). Upgrade to Pro for unlimited workflows.`);
    }
    const updated = upsertSavedWorkflow(workflow);
    trackBridgeTelemetry('workflow_saved', { operationId: 'workflow.save' });
    set({
      savedWorkflows: updated,
      selectedWorkflowId: workflow.id,
    });
  },

  deleteWorkflowDefinition: (workflowId) => {
    const updated = deleteSavedWorkflow(workflowId);
    set((state) => ({
      savedWorkflows: updated,
      selectedWorkflowId:
        state.selectedWorkflowId === workflowId
          ? updated[0]?.id ?? null
          : state.selectedWorkflowId,
    }));
  },

  saveWorkspaceAsWorkflow: ({ name, description }) => {
    const maxWf = getBridgeLimit('savedWorkflows');
    if (maxWf !== null && get().savedWorkflows.length >= maxWf) {
      openBridgeUpgradePrompt({
        blockedAction: `Save more than ${maxWf} workflows`,
        reason: `Free plan supports up to ${maxWf} local saved workflows. Upgrade to Pro or start a 14-day Pro trial for unlimited workflows.`,
        requiredPlan: 'pro',
        limitKey: 'savedWorkflows',
      });
      throw new Error(`Free plan limit reached (${maxWf} saved workflows). Upgrade to Pro for unlimited workflows.`);
    }
    const { workflow: wf } = buildWorkflowFromLedger({
      ledger: activeExecutor.ledger,
      versions: activeExecutor.versions,
      name,
      description,
    });
    const updated = upsertSavedWorkflow(wf);
    trackBridgeTelemetry('workflow_saved', { operationId: 'workflow.extract' });
    set({
      savedWorkflows: updated,
      selectedWorkflowId: wf.id,
    });
    return wf;
  },

  openWorkflowTemplate: (templateId, opts) => {
    if (!canBridgeFeature('workflowTemplates')) {
      openBridgeUpgradePrompt({
        blockedAction: 'Run built-in workflow template',
        reason: 'Domain workflow templates (Month-End Invoice vs Bank, Vendor Payout, GST/Tax Invoice Clean, Ledger Consolidator) unlock on Pro.',
        requiredPlan: 'pro',
        featureKey: 'workflowTemplates',
      });
      return;
    }
    const entry = WORKFLOW_TEMPLATES.find(
      (t) => t.workflow.id === templateId || t.workflow.templateId === templateId,
    );
    const tpl = entry?.workflow;
    if (!tpl) {
      return;
    }
    if (opts?.loadSample && get().datasetOrder.length === 0) {
      get().loadSampleData();
    }
    const tplKey = tpl.templateId ?? tpl.id;
    const existing = get().savedWorkflows.find((w) => w.templateId === tplKey);
    const saved =
      existing ??
      ({
        ...tpl,
        id: `wf_tpl_${tplKey}_${Date.now()}`,
        templateId: tplKey,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } satisfies WorkflowDefinition);
    const updatedList = upsertSavedWorkflow(saved);
    set({
      savedWorkflows: updatedList,
      selectedWorkflowId: saved.id,
      pendingTemplateId: saved.id,
      activeNav: 'workflows',
    });
  },

  dryRunWorkflowAction: async ({ workflow, boundDatasetIdsBySlot, remappingsBySlot }) => {
    const boundInputs: Record<string, DatasetVersion> = {};
    for (const [slotId, dsId] of Object.entries(boundDatasetIdsBySlot)) {
      const ver = get().resolveDatasetVersionForDataset(dsId);
      if (!ver) {
        throw new Error(`No dataset loaded for slot "${slotId}".`);
      }
      boundInputs[slotId] = ver;
    }
    return dryRunWorkflow({
      workflow,
      executor: activeExecutor,
      boundInputs,
      remappingsBySlot,
    });
  },

  executeWorkflowAction: async ({
    workflow,
    boundDatasetIdsBySlot,
    remappingsBySlot,
    onProgress,
  }) => {
    workflowAbortController?.abort();
    const ctrl = new AbortController();
    workflowAbortController = ctrl;

    const boundInputs: Record<string, DatasetVersion> = {};
    for (const [slotId, dsId] of Object.entries(boundDatasetIdsBySlot)) {
      const ver = get().resolveDatasetVersionForDataset(dsId);
      if (!ver) {
        throw new Error(`No dataset loaded for slot "${slotId}".`);
      }
      boundInputs[slotId] = ver;
    }

    try {
      const result = await runWorkflow({
        workflow,
        executor: activeExecutor,
        boundInputs,
        remappingsBySlot,
        signal: ctrl.signal,
        onProgress,
      });

      let outputDataset: ColumnarDataset | null = null;
      if (result.finalVersion) {
        const outDsId = `ds_wf_${result.finalVersion.id}` as DatasetId;
        const rawOut = datasetVersionToColumnarDataset(
          result.finalVersion,
          outDsId,
        );
        outputDataset = {
          ...rawOut,
          meta: {
            ...rawOut.meta,
            sourceFilename: `${workflow.name} · Output`,
          },
        };
        set((state) => ({
          datasets: { ...state.datasets, [outDsId]: outputDataset! },
          datasetOrder: [...state.datasetOrder, outDsId],
          rootVersionIdByDatasetId: {
            ...state.rootVersionIdByDatasetId,
            [outDsId]: result.finalVersion!.id,
          },
          activeVersionIdByDatasetId: {
            ...state.activeVersionIdByDatasetId,
            [outDsId]: result.finalVersion!.id,
          },
          activeDatasetId: outDsId,
        }));
      }

      const updatedWorkflows = recordWorkflowRunMetricsInStorage(
        workflow.id,
        result.metrics,
      );

      const inputTotal = Object.values(result.metrics.inputRowCounts).reduce((a, b) => a + b, 0);
      recordBridgeProcessedRows(inputTotal);
      trackBridgeTelemetry('operation_run', { operationId: 'workflow.run' });

      appendLocalRunLog({
        runId: result.metrics.runId,
        operationId: 'workflow.run',
        title: `Workflow: ${workflow.name}`,
        timestamp: result.metrics.timestamp,
        durationMs: 1,
        inputRows: inputTotal,
        outputRows: result.metrics.outputRowCount,
      });

      set((state) => ({
        ledgerTick: state.ledgerTick + 1,
        runLog: loadLocalRunLog(),
        savedWorkflows: updatedWorkflows,
        lastDriftReport: result.driftReport,
        lastWorkflowRunInfo: {
          workflowId: workflow.id,
          workflowName: workflow.name,
          timestamp: result.metrics.timestamp,
          outputDatasetId: outputDataset?.meta.id ?? null,
          driftReport: result.driftReport,
          ledgerRunIds: result.ledgerRunIds,
        },
      }));

      return {
        outputDataset,
        driftReport: result.driftReport,
        ledgerRunIds: result.ledgerRunIds,
      };
    } catch (err) {
      notifyBridgeLimitError(err);
      throw err;
    } finally {
      if (workflowAbortController === ctrl) {
        workflowAbortController = null;
      }
    }
  },

  cancelWorkflowExecution: () => {
    workflowAbortController?.abort();
    workflowAbortController = null;
  },

  refreshSavedProjects: async () => {
    const [projects, usage] = await Promise.all([
      defaultProjectRepository.listProjects(),
      defaultProjectRepository.getStorageUsageSummary(),
    ]);
    set({
      savedProjects: projects,
      storageUsage: usage,
    });
  },

  saveWorkspaceAsProject: async ({ id, name, passphrase }) => {
    const state = get();
    const targetProjectId = id ?? state.activeProjectId;
    const isExisting = targetProjectId
      ? state.savedProjects.some((p) => p.id === targetProjectId)
      : false;
    const maxProjects = getBridgeLimit('projects');
    if (!isExisting && maxProjects !== null && state.savedProjects.length >= maxProjects) {
      openBridgeUpgradePrompt({
        blockedAction: `Save more than ${maxProjects} local projects`,
        reason: `Free plan supports up to ${maxProjects} encrypted local projects in IndexedDB. Upgrade to Pro or start a 14-day Pro trial for unlimited projects.`,
        requiredPlan: 'pro',
        limitKey: 'projects',
      });
      throw new Error(`Free plan limit reached (${maxProjects} local projects). Upgrade to Pro for unlimited projects.`);
    }
    // Ensure every loaded dataset has its current DatasetVersion committed
    for (const dsId of state.datasetOrder) {
      state.resolveDatasetVersionForDataset(dsId);
    }
    const postState = get();
    const versionRecords = activeExecutor.versions
      .list()
      .map((v) => serializeDatasetVersionRecord(v));

    const payload: SavedWorkspacePayload = {
      schemaVersion: 2,
      workspaceName: name.trim() || postState.workspaceName,
      savedAt: Date.now(),
      datasetOrder: [...postState.datasetOrder],
      activeDatasetId: postState.activeDatasetId,
      leftDatasetId: postState.leftDatasetId,
      rightDatasetId: postState.rightDatasetId,
      rootVersionIdByDatasetId: { ...postState.rootVersionIdByDatasetId },
      activeVersionIdByDatasetId: { ...postState.activeVersionIdByDatasetId },
      versions: versionRecords,
      ledger: activeExecutor.ledger.exportJson(),
      workflows: [...postState.savedWorkflows],
      issues: [...postState.issues],
      qualitySnapshots: { ...postState.qualitySnapshotsByDatasetKey },
      qualityWeights: { ...postState.qualityWeights },
      validationProfiles: [...postState.validationProfiles],
      settings: {
        uiMode: postState.uiMode,
        autosaveEnabled: false,
      },
    };

    const meta = await defaultProjectRepository.saveProject({
      id: id ?? postState.activeProjectId ?? undefined,
      name: payload.workspaceName,
      payload,
      passphrase,
    });

    await get().refreshSavedProjects();
    set({ activeProjectId: meta.id, workspaceName: meta.name });
    return meta;
  },

  openSavedProject: async (projectId, passphrase) => {
    const { meta, payload } = await defaultProjectRepository.loadProject(
      projectId,
      passphrase,
    );

    const restoredExecutor = new CoreExecutor({
      registry: defaultRegistry,
      ledger: Ledger.fromJson(payload.ledger),
      idGen: defaultIdGenerator,
      backend: createPlatformExecutorBackend(defaultRegistry),
    });

    for (const rec of payload.versions) {
      restoredExecutor.versions.put(deserializeDatasetVersionRecord(rec));
    }

    const restoredDatasets: Record<DatasetId, ColumnarDataset> = {} as Record<
      DatasetId,
      ColumnarDataset
    >;
    const validOrder: DatasetId[] = [];
    for (const dsId of payload.datasetOrder) {
      const verId =
        payload.activeVersionIdByDatasetId[dsId] ??
        payload.rootVersionIdByDatasetId[dsId];
      const ver = verId ? restoredExecutor.versions.get(verId) : undefined;
      if (ver) {
        const typedId = dsId as DatasetId;
        restoredDatasets[typedId] = datasetVersionToColumnarDataset(ver, typedId);
        validOrder.push(typedId);
      }
    }

    for (const wf of payload.workflows) {
      upsertSavedWorkflow(wf);
    }

    activeExecutor = restoredExecutor;

    const loadedProfiles = Array.isArray(payload.validationProfiles)
      ? payload.validationProfiles
          .map((p) => {
            try {
              const parsed = parseValidationProfileJson(p);
              upsertValidationProfileInStorage(parsed);
              return parsed;
            } catch {
              return null;
            }
          })
          .filter((p): p is ValidationProfile => Boolean(p))
      : [];

    set((state) => ({
      workspaceName: payload.workspaceName,
      activeProjectId: meta.id,
      uiMode: payload.settings.uiMode,
      datasets: restoredDatasets,
      datasetOrder: validOrder,
      activeDatasetId: (payload.activeDatasetId as DatasetId | null) ?? validOrder[0] ?? null,
      leftDatasetId: (payload.leftDatasetId as DatasetId | null) ?? validOrder[0] ?? null,
      rightDatasetId: (payload.rightDatasetId as DatasetId | null) ?? validOrder[1] ?? null,
      rootVersionIdByDatasetId: { ...payload.rootVersionIdByDatasetId } as Record<
        DatasetId,
        string
      >,
      activeVersionIdByDatasetId: { ...payload.activeVersionIdByDatasetId } as Record<
        DatasetId,
        string
      >,
      cleaningByDatasetId: {} as Record<DatasetId, DatasetCleaningState>,
      versionHistoryByDatasetId: {} as Record<DatasetId, string[]>,
      profilesByKey: {},
      compareRuns: [],
      activeCompareRunId: null,
      issues: Array.isArray(payload.issues) ? (payload.issues as Issue[]) : [],
      qualitySnapshotsByDatasetKey:
        (payload.qualitySnapshots as Record<string, QualityProfileSnapshot[]>) ?? {},
      qualityWeights: payload.qualityWeights
        ? {
            completeness:
              payload.qualityWeights.completeness ?? DEFAULT_QUALITY_WEIGHTS.completeness,
            uniqueness:
              payload.qualityWeights.uniqueness ?? DEFAULT_QUALITY_WEIGHTS.uniqueness,
            validity:
              payload.qualityWeights.validity ?? DEFAULT_QUALITY_WEIGHTS.validity,
            consistency:
              payload.qualityWeights.consistency ?? DEFAULT_QUALITY_WEIGHTS.consistency,
          }
        : state.qualityWeights,
      validationProfiles:
        loadedProfiles.length > 0 ? loadSavedValidationProfiles() : state.validationProfiles,
      savedWorkflows: loadSavedWorkflows(),
      ledgerTick: state.ledgerTick + 1,
      activeNav: validOrder.length > 0 ? 'explorer' : 'home',
    }));

    return meta;
  },

  renameSavedProject: async (projectId, newName) => {
    await defaultProjectRepository.renameProject(projectId, newName);
    await get().refreshSavedProjects();
  },

  duplicateSavedProject: async (projectId) => {
    await defaultProjectRepository.duplicateProject(projectId);
    await get().refreshSavedProjects();
  },

  deleteSavedProject: async (projectId) => {
    await defaultProjectRepository.deleteProject(projectId);
    await get().refreshSavedProjects();
    if (get().activeProjectId === projectId) {
      set({ activeProjectId: null });
    }
  },

  exportCurrentWorkspaceArchive: async ({ projectName, passphrase }) => {
    const state = get();
    for (const dsId of state.datasetOrder) {
      state.resolveDatasetVersionForDataset(dsId);
    }
    const postState = get();
    const payload: SavedWorkspacePayload = {
      schemaVersion: 2,
      workspaceName: projectName.trim() || postState.workspaceName,
      savedAt: Date.now(),
      datasetOrder: [...postState.datasetOrder],
      activeDatasetId: postState.activeDatasetId,
      leftDatasetId: postState.leftDatasetId,
      rightDatasetId: postState.rightDatasetId,
      rootVersionIdByDatasetId: { ...postState.rootVersionIdByDatasetId },
      activeVersionIdByDatasetId: { ...postState.activeVersionIdByDatasetId },
      versions: activeExecutor.versions.list().map((v) => serializeDatasetVersionRecord(v)),
      ledger: activeExecutor.ledger.exportJson(),
      workflows: [...postState.savedWorkflows],
      issues: [...postState.issues],
      qualitySnapshots: { ...postState.qualitySnapshotsByDatasetKey },
      qualityWeights: { ...postState.qualityWeights },
      validationProfiles: [...postState.validationProfiles],
      settings: {
        uiMode: postState.uiMode,
        autosaveEnabled: false,
      },
    };
    const bytes = await exportAlveilArchiveBytes({
      projectName: payload.workspaceName,
      payload,
      passphrase,
    });
    const safeSlug =
      payload.workspaceName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'workspace';
    return {
      filename: `${safeSlug}.alveil`,
      bytes,
    };
  },

  exportSavedProjectArchive: async ({ projectId, passphrase }) => {
    const loaded = await defaultProjectRepository.loadProject(projectId, passphrase);
    const bytes = await exportAlveilArchiveBytes({
      projectName: loaded.meta.name,
      payload: loaded.payload,
      passphrase,
    });
    const safeSlug =
      loaded.meta.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'project';
    return {
      filename: `${safeSlug}.alveil`,
      bytes,
    };
  },

  importProjectArchiveFile: async (bytes, passphrase) => {
    const { manifest, payload } = await importAlveilArchiveBytes(bytes, passphrase);
    const meta = await defaultProjectRepository.saveProject({
      name: manifest.projectName || payload.workspaceName,
      payload,
      passphrase,
    });
    await get().openSavedProject(meta.id, passphrase);
    await get().refreshSavedProjects();
    return {
      projectName: meta.name,
      datasetCount: payload.datasetOrder.length,
    };
  },

  deleteAllLocalData: async () => {
    await defaultProjectRepository.deleteAllLocalData();
    clearAllSavedValidationProfiles();
    get().clearWorkspace();
    set({
      savedWorkflows: [],
      savedProjects: [],
      savedRecipes: [],
      validationProfiles: [],
      runLog: [],
      activeProjectId: null,
      storageUsage: {
        usedBytes: 0,
        quotaBytes: null,
        projectCount: 0,
        workflowCount: 0,
        uncompressedBytes: 0,
        compressedBytesSaved: 0,
      },
    });
  },

  loadSampleData: () => {
    const { invoices, bankExport } = generateSampleDatasets();
    get().addDatasets([invoices, bankExport]);
    set({
      leftDatasetId: invoices.meta.id,
      rightDatasetId: bankExport.meta.id,
      activeDatasetId: invoices.meta.id,
      selectedColumnId: invoices.columnOrder[0] ?? null,
    });
    return { invoices, bankExport };
  },

  clearWorkspace: () => {
    activeExecutor = createPlatformExecutor();
    pendingRawBytesByFileId.clear();
    rawInputBytesByDatasetId.clear();
    set({
      ledgerTick: get().ledgerTick + 1,
      rootVersionIdByDatasetId: {} as Record<DatasetId, string>,
      activeVersionIdByDatasetId: {} as Record<DatasetId, string>,
      reconciliationOutputVersionsByRunId: {},
      versionHistoryByDatasetId: {} as Record<DatasetId, string[]>,
      datasets: {} as Record<DatasetId, ColumnarDataset>,
      cleaningByDatasetId: {} as Record<DatasetId, DatasetCleaningState>,
      datasetOrder: [],
      activeDatasetId: null,
      selectedColumnId: null,
      profilesByKey: {},
      importJobs: [],
      queuedImportFiles: [],
      pendingInspection: null,
      importError: null,
      transformationHistory: [],
      reconciliationResults: [],
      compareRuns: [],
      activeCompareRunId: null,
      reviewAnnotationsByRunId: {},
      leftDatasetId: null,
      rightDatasetId: null,
      activeRun: null,
      activeProjectId: null,
      lastDriftReport: null,
      lastWorkflowRunInfo: null,
      validationRulesByDatasetId: {} as Record<DatasetId, ValidationRule[]>,
      validationReportsByDatasetId: {} as Record<DatasetId, ValidationReport>,
      validationSplitVersionsByDatasetId: {} as Record<
        DatasetId,
        { passedVersionId: string; failedVersionId: string; reportVersionId: string }
      >,
      lastValidationConfigByDatasetId: {} as Record<DatasetId, Record<string, unknown>>,
      qualitySnapshotsByDatasetKey: {},
      issues: [],
      rawInputFilesByDatasetId: {} as Record<DatasetId, AuditPackInputFileSpec>,
      activeNav: 'home',
    });
  },

  clearLocalActivityLog: () => {
    clearLocalRunLog();
    set({ runLog: [] });
  },

  runCompareOperation: async (params, onProgress) => {
    compareAbortController?.abort();
    const ctrl = new AbortController();
    compareAbortController = ctrl;

    let leftVerId = get().activeVersionIdByDatasetId[params.leftDatasetId];
    let rightVerId = get().activeVersionIdByDatasetId[params.rightDatasetId];

    // Guarantee both sides are registered in activeExecutor.versions (e.g. if synthetic cleaning dataset created)
    if (!leftVerId || !activeExecutor.versions.has(leftVerId)) {
      const parentId = get().rootVersionIdByDatasetId[params.leftDatasetId];
      const ver = columnarDatasetToDatasetVersion({
        dataset: params.leftDataset,
        versionId: defaultIdGenerator.next('ver'),
        label: params.leftDataset.meta.sourceFilename,
        parentIds: parentId ? [parentId] : [],
        rootVersionId: parentId,
        lineage: parentId
          ? createIdentityLineage(parentId)
          : {
              kind: 'root',
              origin: {
                filename: params.leftDataset.meta.sourceFilename,
                format: params.leftDataset.meta.format,
                sheetName: params.leftDataset.meta.sheetName,
                headerRowIndex: 0,
                byteSize: params.leftDataset.meta.provenance.byteSize,
                importedVia: params.leftDataset.meta.provenance.importedVia,
              },
            },
      });
      activeExecutor.versions.put(ver);
      leftVerId = ver.id;
    }

    if (!rightVerId || !activeExecutor.versions.has(rightVerId)) {
      const parentId = get().rootVersionIdByDatasetId[params.rightDatasetId];
      const ver = columnarDatasetToDatasetVersion({
        dataset: params.rightDataset,
        versionId: defaultIdGenerator.next('ver'),
        label: params.rightDataset.meta.sourceFilename,
        parentIds: parentId ? [parentId] : [],
        rootVersionId: parentId,
        lineage: parentId
          ? createIdentityLineage(parentId)
          : {
              kind: 'root',
              origin: {
                filename: params.rightDataset.meta.sourceFilename,
                format: params.rightDataset.meta.format,
                sheetName: params.rightDataset.meta.sheetName,
                headerRowIndex: 0,
                byteSize: params.rightDataset.meta.provenance.byteSize,
                importedVia: params.rightDataset.meta.provenance.importedVia,
              },
            },
      });
      activeExecutor.versions.put(ver);
      rightVerId = ver.id;
    }

    try {
      const res = await activeExecutor.run(
        {
          operationId: 'reconcile.match',
          inputs: { left: leftVerId, right: rightVerId },
          config: {
            config: params.config,
            leftRowOriginIndices: params.leftRowOriginIndices,
            rightRowOriginIndices: params.rightRowOriginIndices,
          },
        },
        {
          signal: ctrl.signal,
          onProgress: (ev) => {
            onProgress?.({
              stage: ev.stage,
              percent: ev.percent,
              detail: ev.detail ?? `${ev.processed.toLocaleString()} records processed`,
            });
          },
        },
      );

      const completedRun = res.outputs.report as CompareRun;
      const verIds: Record<string, string> = {};
      if (res.outputs.versions) {
        for (const [k, v] of Object.entries(res.outputs.versions)) {
          verIds[k] = v.id;
        }
      }

      const inputRowsCount =
        completedRun.summary.left.totalInputRows +
        completedRun.summary.right.totalInputRows;
      recordBridgeProcessedRows(inputRowsCount);
      trackBridgeTelemetry('operation_run', { operationId: 'reconcile.match' });

      appendLocalRunLog({
        runId: res.run.id,
        operationId: 'reconcile.match',
        title: 'Compare datasets',
        timestamp: res.run.timestamp,
        durationMs: res.run.durationMs,
        inputRows: inputRowsCount,
        outputRows: completedRun.results.length,
      });

      const recIssues = buildIssuesFromReconciliationRun({
        run: completedRun,
        annotations: get().reviewAnnotationsByRunId[completedRun.id] ?? {},
        leftDatasetId: params.leftDatasetId,
        rightDatasetId: params.rightDatasetId,
      });

      set((state) => ({
        ledgerTick: state.ledgerTick + 1,
        runLog: loadLocalRunLog(),
        issues: mergeIssuesPreservingDecisions(
          state.issues,
          recIssues,
          new Set(['reconciliation']),
        ),
        reconciliationOutputVersionsByRunId: {
          ...state.reconciliationOutputVersionsByRunId,
          [completedRun.id]: verIds,
        },
        compareRuns: [completedRun, ...state.compareRuns],
        activeCompareRunId: completedRun.id,
        reviewAnnotationsByRunId: {
          ...state.reviewAnnotationsByRunId,
          [completedRun.id]: state.reviewAnnotationsByRunId[completedRun.id] ?? {},
        },
      }));

      return completedRun;
    } catch (err) {
      notifyBridgeLimitError(err);
      throw err;
    } finally {
      if (compareAbortController === ctrl) {
        compareAbortController = null;
      }
    }
  },

  cancelCompareOperation: () => {
    compareAbortController?.abort();
    compareAbortController = null;
  },

  recordCompareRun: (run) => {
    appendLocalRunLog({
      runId: run.id,
      operationId: 'reconcile.match',
      title: 'Compare datasets',
      timestamp: run.completedAt,
      durationMs: run.durationMs,
      inputRows: run.summary.left.totalInputRows + run.summary.right.totalInputRows,
      outputRows: run.results.length,
    });
    const recIssues = buildIssuesFromReconciliationRun({
      run,
      annotations: get().reviewAnnotationsByRunId[run.id] ?? {},
      leftDatasetId: get().leftDatasetId ?? undefined,
      rightDatasetId: get().rightDatasetId ?? undefined,
    });
    set((state) => ({
      runLog: loadLocalRunLog(),
      issues: mergeIssuesPreservingDecisions(
        state.issues,
        recIssues,
        new Set(['reconciliation']),
      ),
      compareRuns: [run, ...state.compareRuns],
      activeCompareRunId: run.id,
      reviewAnnotationsByRunId: {
        ...state.reviewAnnotationsByRunId,
        [run.id]: state.reviewAnnotationsByRunId[run.id] ?? {},
      },
    }));
  },

  setActiveCompareRunId: (id) => set({ activeCompareRunId: id }),

  setReviewAnnotation: (runId, resultId, annotation) =>
    set((state) => {
      const mappedState: IssueState =
        annotation.state === 'reviewed'
          ? 'reviewed'
          : annotation.state === 'flagged'
            ? 'flagged'
            : 'open';
      const prefix = `iss_rec_${runId}_${resultId}`;
      const nextIssues = state.issues.map((iss) =>
        iss.id === prefix || iss.id.startsWith(`${prefix}_`)
          ? {
              ...iss,
              state: mappedState,
              note: annotation.note,
              updatedAt: annotation.updatedAt,
            }
          : iss,
      );
      return {
        issues: nextIssues,
        reviewAnnotationsByRunId: {
          ...state.reviewAnnotationsByRunId,
          [runId]: {
            ...(state.reviewAnnotationsByRunId[runId] ?? {}),
            [resultId]: annotation,
          },
        },
      };
    }),

  traceDatasetRow: (datasetId, rowIndex) => {
    const versionId = get().activeVersionIdByDatasetId[datasetId];
    if (!versionId || !activeExecutor.versions.has(versionId)) {
      return null;
    }
    return activeExecutor.versions.traceRow(versionId, rowIndex);
  },

  exportArtifactViaPlatform: async ({ operationId, datasetId, config }) => {
    const versionId = datasetId ? get().activeVersionIdByDatasetId[datasetId] : undefined;
    const res = await activeExecutor.run({
      operationId,
      inputs: versionId ? { dataset: versionId } : {},
      config,
    });
    const art = res.outputs.artifacts?.[0];
    if (!art) {
      throw new Error('Export operation did not produce an artifact.');
    }
    appendLocalRunLog({
      runId: res.run.id,
      operationId,
      title: defaultRegistry.require(operationId).title,
      timestamp: res.run.timestamp,
      durationMs: res.run.durationMs,
      inputRows: versionId ? activeExecutor.versions.get(versionId)?.rowCount ?? 0 : 0,
      outputRows: 0,
    });
    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      runLog: loadLocalRunLog(),
    }));
    return {
      filename: art.name,
      bytes: art.bytes,
      mimeType: art.mimeType,
      sha256: art.sha256,
    };
  },

  setLeftDataset: (id) => set({ leftDatasetId: id }),
  setRightDataset: (id) => set({ rightDatasetId: id }),
  resetSession: () => get().clearWorkspace(),

  attachImportedInputFileSpecs: ({
    fileId,
    importedDatasets,
    headerRowsBySheet,
    columnNamesBySheet,
  }) => {
    const rawBytes = pendingRawBytesByFileId.get(fileId);
    if (!rawBytes) return;
    pendingRawBytesByFileId.delete(fileId);
    const fileSha = sha256Bytes(rawBytes);

    set((state) => {
      const nextRawSpecs = { ...state.rawInputFilesByDatasetId };
      for (const ds of importedDatasets) {
        rawInputBytesByDatasetId.set(ds.meta.id, rawBytes);
        const sheetKey = ds.meta.sheetName ?? 'CSV Data';
        nextRawSpecs[ds.meta.id] = {
          slotId: ds.meta.id,
          datasetId: ds.meta.id,
          filename: ds.meta.sourceFilename,
          format:
            ds.meta.format === 'xlsx' || ds.meta.format === 'tsv'
              ? ds.meta.format
              : 'csv',
          byteSize: rawBytes.byteLength,
          sha256: fileSha,
          parseConfig: {
            headerRowIndex: headerRowsBySheet[sheetKey] ?? 0,
            sheetName: ds.meta.sheetName,
            delimiter: ds.meta.provenance.delimiter,
            encoding: ds.meta.provenance.encoding,
            columnNames:
              columnNamesBySheet[sheetKey] ??
              ds.meta.columns.map((c) => c.displayName),
          },
        };
      }
      return { rawInputFilesByDatasetId: nextRawSpecs };
    });
  },

  setDatasetValidationRules: (datasetId, rules) =>
    set((state) => ({
      validationRulesByDatasetId: {
        ...state.validationRulesByDatasetId,
        [datasetId]: rules,
      },
    })),

  saveValidationProfile: (profile) => {
    const updated = upsertValidationProfileInStorage(profile);
    set({ validationProfiles: updated });
  },

  deleteValidationProfile: (profileId) => {
    const updated = deleteValidationProfileFromStorage(profileId);
    set({ validationProfiles: updated });
  },

  importValidationProfileJson: (raw) => {
    const parsed = parseValidationProfileJson(raw);
    const updated = upsertValidationProfileInStorage(parsed);
    set({ validationProfiles: updated });
    return parsed;
  },

  runValidationCheck: async ({
    datasetId,
    rules,
    referenceDatasetId,
    passMode = 'no-issues',
    profileId,
    profileName,
    onProgress,
  }) => {
    validationAbortController?.abort();
    const ctrl = new AbortController();
    validationAbortController = ctrl;

    const dsVer = get().resolveDatasetVersionForDataset(datasetId);
    const ds = get().datasets[datasetId];
    if (!dsVer || !ds) {
      throw new Error('Select a dataset before running Check.');
    }

    const inputIds: Record<string, string> = { dataset: dsVer.id };
    if (referenceDatasetId) {
      const refVer = get().resolveDatasetVersionForDataset(referenceDatasetId);
      if (refVer) {
        inputIds['reference'] = refVer.id;
      }
    }

    const configObj = {
      profileId,
      profileName,
      passMode,
      rules,
      maxRecordedIssues: 50_000,
    };

    try {
      const res = await activeExecutor.run(
        {
          operationId: 'validate.rules',
          inputs: inputIds,
          config: configObj,
          configSummary: {
            ruleCount: rules.filter((r) => r.enabled).length,
            passMode,
          },
        },
        {
          signal: ctrl.signal,
          onProgress: (ev) => {
            onProgress?.({ percent: ev.percent, detail: ev.detail });
          },
        },
      );

      const report = res.outputs.report as ValidationReport;
      const passedVer = res.outputs.versions?.['passed'];
      const failedVer = res.outputs.versions?.['failed'];
      const reportVer = res.outputs.versions?.['report'];

      recordBridgeProcessedRows(dsVer.rowCount);
      trackBridgeTelemetry('operation_run', { operationId: 'validate.rules' });

      appendLocalRunLog({
        runId: res.run.id,
        operationId: 'validate.rules',
        title: `Check rules (${report.totalIssueCount} issues)`,
        timestamp: res.run.timestamp,
        durationMs: res.run.durationMs,
        inputRows: dsVer.rowCount,
        outputRows: report.passedRowCount,
      });

      const incomingIssues = buildIssuesFromValidationReport({
        report,
        datasetId,
        sourceFilename: ds.meta.sourceFilename,
      });

      const scorecard = computeDatasetQualityScorecard({
        dataset: dsVer,
        weights: get().qualityWeights,
        validationReport: report,
      });
      const dsKey = ds.meta.sourceFilename.toLowerCase();
      const snap = buildQualityProfileSnapshot({
        id: `snap_${report.runId}`,
        datasetKey: dsKey,
        dataset: dsVer,
        scorecard,
      });

      set((state) => ({
        ledgerTick: state.ledgerTick + 1,
        runLog: loadLocalRunLog(),
        validationRulesByDatasetId: {
          ...state.validationRulesByDatasetId,
          [datasetId]: rules,
        },
        validationReportsByDatasetId: {
          ...state.validationReportsByDatasetId,
          [datasetId]: report,
        },
        validationSplitVersionsByDatasetId: {
          ...state.validationSplitVersionsByDatasetId,
          [datasetId]: {
            passedVersionId: passedVer?.id ?? '',
            failedVersionId: failedVer?.id ?? '',
            reportVersionId: reportVer?.id ?? '',
          },
        },
        lastValidationConfigByDatasetId: {
          ...state.lastValidationConfigByDatasetId,
          [datasetId]: configObj,
        },
        qualitySnapshotsByDatasetKey: {
          ...state.qualitySnapshotsByDatasetKey,
          [dsKey]: [...(state.qualitySnapshotsByDatasetKey[dsKey] ?? []), snap],
        },
        issues: mergeIssuesPreservingDecisions(
          state.issues.filter(
            (i) => !(i.source === 'validation' && i.recordRef.datasetId === datasetId),
          ),
          incomingIssues,
        ),
      }));

      return report;
    } catch (err) {
      notifyBridgeLimitError(err);
      throw err;
    } finally {
      if (validationAbortController === ctrl) {
        validationAbortController = null;
      }
    }
  },

  cancelValidationCheck: () => {
    validationAbortController?.abort();
    validationAbortController = null;
  },

  openValidationSplitDataset: (sourceDatasetId, split) => {
    const ids = get().validationSplitVersionsByDatasetId[sourceDatasetId];
    if (!ids) return null;
    const verId =
      split === 'passed'
        ? ids.passedVersionId
        : split === 'failed'
          ? ids.failedVersionId
          : ids.reportVersionId;
    const ver = verId ? activeExecutor.versions.get(verId) : undefined;
    if (!ver) return null;

    const existingId = `ds_split_${ver.id}` as DatasetId;
    if (get().datasets[existingId]) {
      set({ activeDatasetId: existingId, activeNav: 'explorer' });
      return existingId;
    }
    const colDs = datasetVersionToColumnarDataset(ver, existingId);
    set((state) => ({
      datasets: { ...state.datasets, [existingId]: colDs },
      datasetOrder: [...state.datasetOrder, existingId],
      rootVersionIdByDatasetId: { ...state.rootVersionIdByDatasetId, [existingId]: ver.id },
      activeVersionIdByDatasetId: { ...state.activeVersionIdByDatasetId, [existingId]: ver.id },
      activeDatasetId: existingId,
      selectedColumnId: colDs.columnOrder[0] ?? null,
      activeNav: 'explorer',
    }));
    return existingId;
  },

  setQualityWeights: (weights) => set({ qualityWeights: weights }),

  captureQualitySnapshot: (datasetId) => {
    const ver = get().resolveDatasetVersionForDataset(datasetId);
    const ds = get().datasets[datasetId];
    if (!ver || !ds) return null;
    const scorecard = computeDatasetQualityScorecard({
      dataset: ver,
      weights: get().qualityWeights,
      validationReport: get().validationReportsByDatasetId[datasetId],
    });
    const dsKey = ds.meta.sourceFilename.toLowerCase();
    const snap = buildQualityProfileSnapshot({
      id: `snap_${ver.id}_${Date.now()}`,
      datasetKey: dsKey,
      dataset: ver,
      scorecard,
    });
    set((state) => ({
      qualitySnapshotsByDatasetKey: {
        ...state.qualitySnapshotsByDatasetKey,
        [dsKey]: [...(state.qualitySnapshotsByDatasetKey[dsKey] ?? []), snap],
      },
    }));
    return snap;
  },

  setIssueState: (issueId, nextState, note) =>
    set((state) => ({
      issues: state.issues.map((i) =>
        i.id === issueId ? transitionIssueState(i, nextState, note) : i,
      ),
    })),

  bulkSetIssueState: (issueIds, nextState) => {
    const targetSet = new Set(issueIds);
    set((state) => ({
      issues: bulkTransitionIssues(state.issues, targetSet, nextState),
    }));
  },

  setIssueNote: (issueId, note) =>
    set((state) => ({
      issues: state.issues.map((i) => (i.id === issueId ? updateIssueNote(i, note) : i)),
    })),

  previewIssueFix: async (issue) => {
    const dsId = issue.recordRef.datasetId as DatasetId | undefined;
    const ver =
      (dsId ? get().resolveDatasetVersionForDataset(dsId) : null) ??
      (issue.recordRef.datasetVersionId
        ? activeExecutor.versions.get(issue.recordRef.datasetVersionId) ?? null
        : null);
    if (!ver) {
      throw new Error('Source dataset for this issue is no longer loaded in memory.');
    }
    return buildIssueFixPreview({
      registry: defaultRegistry,
      datasetVersion: ver,
      issue,
    });
  },

  applyIssueFix: async (issue) => {
    const fix = issue.fixSpec;
    const dsId = issue.recordRef.datasetId as DatasetId | undefined;
    if (!fix || !dsId) {
      throw new Error('Cannot apply automated fix because dataset reference or fix spec is missing.');
    }
    const preview = await get().previewIssueFix(issue);
    const res = await get().executeCoreOperation({
      operationId: fix.operationId,
      inputsBySlot: { dataset: dsId },
      config: preview.config,
      replaceTargetDatasetId: dsId,
    });

    const affectedSet = new Set(preview.affectedRowIndices);
    const now = Date.now();
    set((state) => ({
      issues: state.issues.map((iss) => {
        if (iss.id === issue.id) {
          return {
            ...iss,
            state: 'resolved',
            note: iss.note || `Applied ${preview.operationLabel} (${res.runId})`,
            updatedAt: now,
          };
        }
        if (
          iss.recordRef.datasetId === dsId &&
          iss.fixSpec?.operationId === fix.operationId &&
          affectedSet.has(iss.recordRef.rowIndex)
        ) {
          return {
            ...iss,
            state: 'resolved',
            note: iss.note || `Fixed by ${preview.operationLabel} (${res.runId})`,
            updatedAt: now,
          };
        }
        return iss;
      }),
    }));

    return {
      affectedRowCount: preview.affectedRowCount,
      runId: res.runId,
      summary: preview.summary,
    };
  },
}));

export type { PrepareStepExecutionReport };
