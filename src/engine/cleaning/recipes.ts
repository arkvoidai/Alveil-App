import type { ColumnId, ColumnType } from '../types';
import type { ColumnarDataset } from '../import/types';
import type {
  CleaningOperationType,
  CleaningRecipe,
  CleaningTransformation,
  RecipeStep,
} from './types';

const RECIPES_STORAGE_KEY = 'alveil.cleaning-recipes.v1';

const VALID_OPERATIONS = new Set<CleaningOperationType>([
  'trim',
  'collapse-whitespace',
  'change-case',
  'unicode-normalize',
  'remove-characters',
  'find-replace',
  'normalize-placeholders',
  'remove-blank-rows',
  'remove-empty-columns',
  'deduplicate',
  'standardize-number',
  'standardize-date',
  'rename-column',
  'reorder-columns',
  'remove-column',
  'derived-column',
  'confirm-type',
]);

const FORBIDDEN_DATA_KEYS = new Set([
  'rows',
  'raw',
  'cellValues',
  'data',
  'columnsById',
]);

function containsForbiddenDataKey(obj: unknown, depth = 0): string | null {
  if (depth > 8 || obj === null || typeof obj !== 'object') {
    return null;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = containsForbiddenDataKey(item, depth + 1);
      if (hit) {
        return hit;
      }
    }
    return null;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_DATA_KEYS.has(k)) {
      return k;
    }
    const hit = containsForbiddenDataKey(v, depth + 1);
    if (hit) {
      return hit;
    }
  }
  return null;
}

export function buildRecipeFromPipeline(params: {
  name: string;
  compatibilityNotes: string;
  originalDataset: ColumnarDataset;
  appliedSteps: CleaningTransformation[];
}): CleaningRecipe {
  const { name, compatibilityNotes, originalDataset, appliedSteps } = params;
  const colLookup = new Map(originalDataset.meta.columns.map((c) => [c.id, c]));

  const steps: RecipeStep[] = appliedSteps
    .filter((s) => s.status === 'applied')
    .map((step) => {
      const targetNames: string[] = [];
      const targetTypes: ColumnType[] = [];

      for (const colId of step.targetColumnIds) {
        const col = colLookup.get(colId);
        if (col) {
          targetNames.push(col.displayName);
          targetTypes.push(col.confirmedType ?? col.inferredType);
        }
      }

      // Translate any column-ID references inside config to column displayNames cleanly
      const portableConfig: Record<string, unknown> = { ...step.config };
      if (step.operationType === 'derived-column' && step.config.rule && typeof step.config.rule === 'object') {
        const rule = { ...(step.config.rule as Record<string, unknown>) };
        if (typeof rule.sourceColumnId === 'string') {
          const srcCol = colLookup.get(rule.sourceColumnId as ColumnId);
          rule.sourceColumnName = srcCol?.displayName ?? rule.sourceColumnId;
          delete rule.sourceColumnId;
        }
        if (Array.isArray(rule.sourceColumnIds)) {
          rule.sourceColumnNames = (rule.sourceColumnIds as ColumnId[]).map(
            (id) => colLookup.get(id)?.displayName ?? String(id),
          );
          delete rule.sourceColumnIds;
        }
        portableConfig.rule = rule;
      }

      if (step.operationType === 'reorder-columns' && Array.isArray(step.config.orderedColumnIds)) {
        portableConfig.orderedColumnNames = (step.config.orderedColumnIds as ColumnId[]).map(
          (id) => colLookup.get(id)?.displayName ?? String(id),
        );
        delete portableConfig.orderedColumnIds;
      }

      return {
        operationType: step.operationType,
        targetColumnNames: targetNames,
        targetColumnTypes: targetTypes,
        config: portableConfig,
      };
    });

  const now = Date.now();
  return {
    id: `recipe-${now}-${Math.random().toString(36).slice(2, 7)}`,
    version: 1,
    name: name.trim() || 'Untitled Cleaning Recipe',
    createdAt: now,
    updatedAt: now,
    compatibilityNotes: compatibilityNotes.trim(),
    sourceColumns: originalDataset.meta.columns.map((c) => ({
      displayName: c.displayName,
      type: c.confirmedType ?? c.inferredType,
    })),
    steps,
  };
}

export function loadSavedRecipes(): CleaningRecipe[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECIPES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is CleaningRecipe => {
      const check = validateRecipeObject(item);
      return check.ok;
    });
  } catch {
    return [];
  }
}

export function persistRecipes(recipes: CleaningRecipe[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(recipes));
  } catch {
    // Ignore private-mode / quota errors safely
  }
}

export function saveRecipeToStorage(recipe: CleaningRecipe): CleaningRecipe[] {
  const existing = loadSavedRecipes();
  const idx = existing.findIndex((r) => r.id === recipe.id);
  const next =
    idx === -1
      ? [recipe, ...existing]
      : existing.map((r, i) => (i === idx ? recipe : r));
  persistRecipes(next);
  return next;
}

export function deleteRecipeFromStorage(recipeId: string): CleaningRecipe[] {
  const next = loadSavedRecipes().filter((r) => r.id !== recipeId);
  persistRecipes(next);
  return next;
}

export function renameRecipeInStorage(recipeId: string, newName: string): CleaningRecipe[] {
  const trimmed = newName.trim();
  if (!trimmed) {
    return loadSavedRecipes();
  }
  const next = loadSavedRecipes().map((r) =>
    r.id === recipeId ? { ...r, name: trimmed, updatedAt: Date.now() } : r,
  );
  persistRecipes(next);
  return next;
}

export function exportRecipeToJson(recipe: CleaningRecipe): string {
  return JSON.stringify(recipe, null, 2);
}

export function validateRecipeObject(
  input: unknown,
): { ok: true; recipe: CleaningRecipe } | { ok: false; error: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Recipe JSON must be a single object.' };
  }

  const forbidden = containsForbiddenDataKey(input);
  if (forbidden) {
    return {
      ok: false,
      error: `Rejected recipe JSON: contains forbidden spreadsheet data key "${forbidden}". Recipes store configuration only.`,
    };
  }

  const obj = input as Record<string, unknown>;
  if (obj.version !== 1) {
    return {
      ok: false,
      error: `Unsupported recipe version "${String(obj.version ?? 'missing')}". Expected version 1.`,
    };
  }

  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Recipe must include a non-empty string "name".' };
  }

  if (!Array.isArray(obj.steps)) {
    return { ok: false, error: 'Recipe must include a "steps" array.' };
  }

  for (let i = 0; i < obj.steps.length; i += 1) {
    const step = obj.steps[i] as Record<string, unknown> | null;
    if (!step || typeof step !== 'object') {
      return { ok: false, error: `Step #${i + 1} is not a valid object.` };
    }
    if (
      typeof step.operationType !== 'string' ||
      !VALID_OPERATIONS.has(step.operationType as CleaningOperationType)
    ) {
      return {
        ok: false,
        error: `Step #${i + 1} references unknown operation "${String(step.operationType)}".`,
      };
    }
    if (!Array.isArray(step.targetColumnNames)) {
      return {
        ok: false,
        error: `Step #${i + 1} is missing "targetColumnNames" array.`,
      };
    }
    if (!step.config || typeof step.config !== 'object' || Array.isArray(step.config)) {
      return {
        ok: false,
        error: `Step #${i + 1} must include a configuration object.`,
      };
    }
  }

  const sourceColumns = Array.isArray(obj.sourceColumns)
    ? (obj.sourceColumns as Array<{ displayName: string; type: ColumnType }>).filter(
        (c) => c && typeof c.displayName === 'string',
      )
    : [];

  const normalized: CleaningRecipe = {
    id:
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id
        : `recipe-imported-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    version: 1,
    name: obj.name.trim(),
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    compatibilityNotes:
      typeof obj.compatibilityNotes === 'string' ? obj.compatibilityNotes : '',
    sourceColumns,
    steps: obj.steps as RecipeStep[],
  };

  return { ok: true, recipe: normalized };
}

export function parseAndValidateRecipeJson(
  jsonString: string,
): { ok: true; recipe: CleaningRecipe } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'unable to parse file'}.`,
    };
  }
  return validateRecipeObject(parsed);
}

export interface RecipeRequiredColumn {
  recipeColumnName: string;
  expectedType: ColumnType;
  matchedColumnId: ColumnId | null;
  matchQuality: 'exact' | 'case-insensitive' | 'missing';
}

/**
 * Matches required recipe columns against a target dataset strictly by displayName + type,
 * never by positional column index.
 */
export function analyzeRecipeCompatibility(
  recipe: CleaningRecipe,
  targetDataset: ColumnarDataset,
): RecipeRequiredColumn[] {
  const requiredMap = new Map<string, ColumnType>();

  for (const colRef of recipe.sourceColumns) {
    requiredMap.set(colRef.displayName, colRef.type);
  }
  for (const step of recipe.steps) {
    step.targetColumnNames.forEach((name, idx) => {
      if (!requiredMap.has(name)) {
        requiredMap.set(name, step.targetColumnTypes[idx] ?? 'string');
      }
    });
    if (step.operationType === 'derived-column' && step.config.rule && typeof step.config.rule === 'object') {
      const rule = step.config.rule as Record<string, unknown>;
      if (typeof rule.sourceColumnName === 'string' && !requiredMap.has(rule.sourceColumnName)) {
        requiredMap.set(rule.sourceColumnName, 'string');
      }
      if (Array.isArray(rule.sourceColumnNames)) {
        for (const n of rule.sourceColumnNames) {
          if (typeof n === 'string' && !requiredMap.has(n)) {
            requiredMap.set(n, 'string');
          }
        }
      }
    }
  }

  const results: RecipeRequiredColumn[] = [];
  for (const [name, expectedType] of requiredMap.entries()) {
    // Only include columns referenced by actual recipe steps
    const referencedInSteps = recipe.steps.some((s) => {
      if (s.targetColumnNames.includes(name)) {
        return true;
      }
      if (s.operationType === 'derived-column' && s.config.rule && typeof s.config.rule === 'object') {
        const rule = s.config.rule as Record<string, unknown>;
        return (
          rule.sourceColumnName === name ||
          (Array.isArray(rule.sourceColumnNames) && rule.sourceColumnNames.includes(name))
        );
      }
      return false;
    });

    if (!referencedInSteps) {
      continue;
    }

    const exact = targetDataset.meta.columns.find((c) => c.displayName === name);
    if (exact) {
      results.push({
        recipeColumnName: name,
        expectedType,
        matchedColumnId: exact.id,
        matchQuality: 'exact',
      });
      continue;
    }

    const ci = targetDataset.meta.columns.find(
      (c) => c.displayName.toLowerCase() === name.toLowerCase(),
    );
    if (ci) {
      results.push({
        recipeColumnName: name,
        expectedType,
        matchedColumnId: ci.id,
        matchQuality: 'case-insensitive',
      });
      continue;
    }

    results.push({
      recipeColumnName: name,
      expectedType,
      matchedColumnId: null,
      matchQuality: 'missing',
    });
  }

  return results;
}

export function materializeRecipeSteps(
  recipe: CleaningRecipe,
  columnMapByRecipeName: Record<string, ColumnId | ''> ,
): CleaningTransformation[] {
  const steps: CleaningTransformation[] = [];
  const baseTs = Date.now();

  recipe.steps.forEach((rStep, idx) => {
    const resolvedTargets = rStep.targetColumnNames
      .map((name) => columnMapByRecipeName[name])
      .filter((id): id is ColumnId => Boolean(id));

    const resolvedConfig: Record<string, unknown> = { ...rStep.config };
    if (rStep.operationType === 'derived-column' && rStep.config.rule && typeof rStep.config.rule === 'object') {
      const rule = { ...(rStep.config.rule as Record<string, unknown>) };
      if (typeof rule.sourceColumnName === 'string') {
        const mapped = columnMapByRecipeName[rule.sourceColumnName];
        if (mapped) {
          rule.sourceColumnId = mapped;
        }
        delete rule.sourceColumnName;
      }
      if (Array.isArray(rule.sourceColumnNames)) {
        rule.sourceColumnIds = (rule.sourceColumnNames as string[])
          .map((n) => columnMapByRecipeName[n])
          .filter((id): id is ColumnId => Boolean(id));
        delete rule.sourceColumnNames;
      }
      resolvedConfig.rule = rule;
    }

    if (rStep.operationType === 'reorder-columns' && Array.isArray(rStep.config.orderedColumnNames)) {
      resolvedConfig.orderedColumnIds = (rStep.config.orderedColumnNames as string[])
        .map((n) => columnMapByRecipeName[n])
        .filter((id): id is ColumnId => Boolean(id));
      delete resolvedConfig.orderedColumnNames;
    }

    const skipMissing = rStep.targetColumnNames.length > 0 && resolvedTargets.length === 0;

    steps.push({
      id: `step-recipe-${baseTs}-${idx}`,
      operationType: rStep.operationType,
      targetColumnIds: resolvedTargets,
      config: resolvedConfig,
      createdAt: baseTs + idx,
      status: skipMissing ? 'skipped' : 'applied',
      stats: {
        affectedCount: 0,
        unchangedCount: 0,
        unparseableCount: 0,
        ambiguousCount: 0,
        removedRowCount: 0,
        removedColumnCount: 0,
      },
      summary: `${rStep.operationType} (from recipe "${recipe.name}")`,
    });
  });

  return steps;
}
