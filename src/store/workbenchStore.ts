import { create } from 'zustand';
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
import {
  deleteRecipeFromStorage,
  loadSavedRecipes,
  renameRecipeInStorage,
  saveRecipeToStorage,
} from '../engine/cleaning/recipes';
import { workerManager } from '../workers/workerManager';

export type WorkbenchNavId =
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
  };
}

export interface WorkbenchState {
  // UI shell & harmless preferences
  workspaceName: string;
  activeNav: WorkbenchNavId;
  uiMode: UiMode;
  railCollapsed: boolean;
  commandPaletteOpen: boolean;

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

  // Reserved slots for upcoming prompts (Prompt 4 & 5)
  transformationHistory: Transformation[];
  reconciliationResults: ReconciliationRun[];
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

  // Cleaning pipeline actions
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

  // Backward-compatible setters from foundation shell
  setLeftDataset: (id: DatasetId | null) => void;
  setRightDataset: (id: DatasetId | null) => void;
  resetSession: () => void;
}

const initialPrefs = readUiPreferences();

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  workspaceName: 'Untitled Workspace',
  activeNav: 'import',
  uiMode: initialPrefs.uiMode ?? 'guided',
  railCollapsed: initialPrefs.railCollapsed ?? false,
  commandPaletteOpen: false,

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

      for (const ds of newDatasets) {
        const id = ds.meta.id;
        nextDatasets[id] = ds;
        if (!nextOrder.includes(id)) {
          nextOrder.push(id);
        }
      }

      const firstNew = newDatasets[0]!;
      const leftId = state.leftDatasetId ?? nextOrder[0] ?? null;
      const rightId =
        state.rightDatasetId ?? (nextOrder.length > 1 ? nextOrder[1] ?? null : null);

      return {
        datasets: nextDatasets,
        datasetOrder: nextOrder,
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

    const result = await workerManager.runCleaningPipeline({
      originalDataset: original,
      steps: nextSteps,
      pointer: nextPointer,
    });

    const latest = get().cleaningByDatasetId[datasetId];
    if (!latest || latest.pointer !== nextPointer) {
      return;
    }

    const suggestions = await workerManager.suggestCleaningFixes(result.dataset);
    set((state) => ({
      cleaningByDatasetId: {
        ...state.cleaningByDatasetId,
        [datasetId]: {
          ...latest,
          derived: result,
          suggestions,
          computing: false,
          flashTrigger: Date.now(),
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

    const result = await workerManager.runCleaningPipeline({
      originalDataset: original,
      steps: nextSteps,
      pointer: nextPointer,
    });

    const nextStepsUpdated = nextSteps.map((s) => ({
      ...s,
      stats: result.stepStatsByStepId[s.id] ?? s.stats,
    }));

    const suggestions = await workerManager.suggestCleaningFixes(result.dataset);
    set((state) => ({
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
    set((state) => ({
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

    const result = await workerManager.runCleaningPipeline({
      originalDataset: original,
      steps: cur.steps,
      pointer: clamped,
    });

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
    const suggestions = await workerManager.suggestCleaningFixes(original);
    set((state) => ({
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

  clearWorkspace: () =>
    set({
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
      leftDatasetId: null,
      rightDatasetId: null,
      activeRun: null,
      activeNav: 'import',
    }),

  setLeftDataset: (id) => set({ leftDatasetId: id }),
  setRightDataset: (id) => set({ rightDatasetId: id }),
  resetSession: () => get().clearWorkspace(),
}));
