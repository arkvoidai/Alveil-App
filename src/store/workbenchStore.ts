import { create } from 'zustand';
import { CoreExecutor } from '../core/engine/Executor';
import type { LocalRunMetadataEntry } from '../core/engine/RunLogSummary';
import { columnarDatasetToDatasetVersion } from '../core/engine/VersionBridge';
import { cleaningTypeToOperationId, type PrepareStepExecutionReport } from '../core/operations/prepareOps';
import { defaultRegistry } from '../core/operations/registry';
import { defaultIdGenerator } from '../core/model/id';
import type { DatasetVersion } from '../core/model/DatasetVersion';
import { createIdentityLineage } from '../core/model/Lineage';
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

export type WorkbenchNavId =
  | 'home'
  | 'workspace'
  | 'import'
  | 'explorer'
  | 'clean'
  | 'reconcile'
  | 'merge'
  | 'validate'
  | 'results'
  | 'export'
  | 'recipes'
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

export function getPlatformExecutor(): CoreExecutor {
  return activeExecutor;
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

      for (const ds of newDatasets) {
        const id = ds.meta.id;
        nextDatasets[id] = ds;
        if (!nextOrder.includes(id)) {
          nextOrder.push(id);
        }
        const { version } = registerRootDatasetInExecutor(ds);
        nextRootMap[id] = version.id;
        nextActiveMap[id] = version.id;
      }

      const firstNew = newDatasets[0]!;
      const leftId = state.leftDatasetId ?? nextOrder[0] ?? null;
      const rightId =
        state.rightDatasetId ?? (nextOrder.length > 1 ? nextOrder[1] ?? null : null);

      return {
        datasets: nextDatasets,
        datasetOrder: nextOrder,
        rootVersionIdByDatasetId: nextRootMap,
        activeVersionIdByDatasetId: nextActiveMap,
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
      appendLocalRunLog({
        runId: res.run.id,
        operationId: opId,
        title: defaultRegistry.require(opId).title,
        timestamp: res.run.timestamp,
        durationMs: res.run.durationMs,
        inputRows,
        outputRows: outVer?.rowCount ?? inputRows,
      });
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
    set((state) => ({
      ledgerTick: state.ledgerTick + 1,
      runLog: loadLocalRunLog(),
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
    set({
      ledgerTick: get().ledgerTick + 1,
      rootVersionIdByDatasetId: {} as Record<DatasetId, string>,
      activeVersionIdByDatasetId: {} as Record<DatasetId, string>,
      reconciliationOutputVersionsByRunId: {},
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

      appendLocalRunLog({
        runId: res.run.id,
        operationId: 'reconcile.match',
        title: 'Compare datasets',
        timestamp: res.run.timestamp,
        durationMs: res.run.durationMs,
        inputRows:
          completedRun.summary.left.totalInputRows +
          completedRun.summary.right.totalInputRows,
        outputRows: completedRun.results.length,
      });

      set((state) => ({
        ledgerTick: state.ledgerTick + 1,
        runLog: loadLocalRunLog(),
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
    set((state) => ({
      runLog: loadLocalRunLog(),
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
    set((state) => ({
      reviewAnnotationsByRunId: {
        ...state.reviewAnnotationsByRunId,
        [runId]: {
          ...(state.reviewAnnotationsByRunId[runId] ?? {}),
          [resultId]: annotation,
        },
      },
    })),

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
}));

export type { PrepareStepExecutionReport };
