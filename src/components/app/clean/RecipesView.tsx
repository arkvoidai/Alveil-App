import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Pencil,
  Play,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ColumnId, DatasetId } from '../../../engine/types';
import type { CleaningRecipe } from '../../../engine/cleaning/types';
import {
  analyzeRecipeCompatibility,
  exportRecipeToJson,
  materializeRecipeSteps,
  parseAndValidateRecipeJson,
  type RecipeRequiredColumn,
} from '../../../engine/cleaning/recipes';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  toast,
} from '../../ui';

function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RecipesView() {
  const savedRecipes = useWorkbenchStore((s) => s.savedRecipes);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const uiMode = useWorkbenchStore((s) => s.uiMode);

  const saveRecipe = useWorkbenchStore((s) => s.saveRecipe);
  const deleteRecipe = useWorkbenchStore((s) => s.deleteRecipe);
  const renameRecipe = useWorkbenchStore((s) => s.renameRecipe);
  const applyRecipeToDataset = useWorkbenchStore((s) => s.applyRecipeToDataset);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<CleaningRecipe | null>(null);

  const [runRecipe, setRunRecipe] = useState<CleaningRecipe | null>(null);
  const [targetDatasetId, setTargetDatasetId] = useState<DatasetId | ''>('');
  const [columnMap, setColumnMap] = useState<Record<string, ColumnId | ''>>({});
  const [running, setRunning] = useState(false);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const selectedDataset = useMemo(() => {
    if (targetDatasetId && datasets[targetDatasetId]) {
      return datasets[targetDatasetId];
    }
    if (activeDatasetId && datasets[activeDatasetId]) {
      return datasets[activeDatasetId];
    }
    return loadedDatasets[0] ?? null;
  }, [activeDatasetId, datasets, loadedDatasets, targetDatasetId]);

  const compatibilityRows: RecipeRequiredColumn[] = useMemo(() => {
    if (!runRecipe || !selectedDataset) {
      return [];
    }
    return analyzeRecipeCompatibility(runRecipe, selectedDataset);
  }, [runRecipe, selectedDataset]);

  const openRunModal = (recipe: CleaningRecipe) => {
    const fallbackDs =
      (activeDatasetId && datasets[activeDatasetId]) || loadedDatasets[0] || null;
    if (!fallbackDs) {
      toast('Add or load a file first', {
        description: 'Saved steps run over a file loaded into browser memory.',
        tone: 'error',
      });
      return;
    }
    setTargetDatasetId(fallbackDs.meta.id);
    const analysis = analyzeRecipeCompatibility(recipe, fallbackDs);
    const initialMap: Record<string, ColumnId | ''> = {};
    for (const row of analysis) {
      initialMap[row.recipeColumnName] = row.matchedColumnId ?? '';
    }
    setColumnMap(initialMap);
    setRunRecipe(recipe);
  };

  const handleDatasetSwitchInModal = (nextDsId: DatasetId) => {
    setTargetDatasetId(nextDsId);
    const ds = datasets[nextDsId];
    if (!runRecipe || !ds) {
      return;
    }
    const analysis = analyzeRecipeCompatibility(runRecipe, ds);
    const nextMap: Record<string, ColumnId | ''> = {};
    for (const row of analysis) {
      nextMap[row.recipeColumnName] = row.matchedColumnId ?? '';
    }
    setColumnMap(nextMap);
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const validation = parseAndValidateRecipeJson(text);
      if (!validation.ok) {
        setImportError(validation.error);
        return;
      }
      saveRecipe(validation.recipe);
      toast('Saved steps imported', {
        description: `"${validation.recipe.name}" validated and added to Saved steps.`,
        tone: 'success',
      });
    } catch {
      setImportError('Unable to read saved steps file from disk.');
    }
  };

  const handleConfirmRun = async () => {
    if (!runRecipe || !selectedDataset) {
      return;
    }
    setRunning(true);
    try {
      const materialized = materializeRecipeSteps(runRecipe, columnMap);
      setActiveDatasetId(selectedDataset.meta.id);
      await applyRecipeToDataset(selectedDataset.meta.id, materialized);
      const skipped = materialized.filter((s) => s.status === 'skipped').length;
      setRunRecipe(null);
      setActiveNav('clean');
      toast(`Applied "${runRecipe.name}"`, {
        description:
          skipped > 0
            ? `${materialized.length - skipped} step(s) applied, ${skipped} skipped due to unmapped columns.`
            : `${materialized.length} cleaning step(s) applied non-destructively.`,
        tone: 'success',
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      {uiMode === 'guided' && (
        <Card padding="sm" surface="subtle">
          <div className="text-[13px] font-medium text-[var(--ink)]">
            Config-only repeatable workflows
          </div>
          <p className="mt-0.5 text-[14px] text-[var(--text-2)]">
            Saved steps store transformation rules and expected column names/types in browser preferences—never row values. Running saved steps matches columns by name and prompts you to map any missing headers first.
          </p>
        </Card>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-label-subtle">Saved steps</p>
          <h1 className="mt-1 font-display text-[22px] font-semibold tracking-tight text-[var(--ink)]">
            Reusable Cleaning Steps
          </h1>
          <p className="text-[14px] text-[var(--text-2)]">
            Repeatable step sequences stored locally as schema-safe configuration JSON.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleImportJson(e)}
          />
          <Button
            variant="secondary"
            size="md"
            leadingIcon={<Upload className="h-4 w-4" />}
            onClick={() => fileInputRef.current?.click()}
          >
            Import JSON
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => setActiveNav('clean')}
          >
            Open Clean
          </Button>
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/25 bg-[var(--cat-only-a-bg)] p-3.5 text-[14px] text-[var(--cat-only-a-ink)] flex items-start gap-2"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <p className="font-medium">Could not import saved steps JSON</p>
            <p className="mt-0.5 wrap-anywhere">{importError}</p>
          </div>
        </div>
      )}

      {savedRecipes.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" />}
          title="No saved steps yet"
          description="Apply cleaning steps inside Clean, then click Save steps—or import an existing configuration JSON file."
          action={
            <Button variant="primary" size="md" onClick={() => setActiveNav('clean')}>
              Go to Clean
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 auto-rows-auto md:grid-cols-2 gap-4">
          {savedRecipes.map((recipe) => {
            const isRenaming = renamingId === recipe.id;
            return (
              <Card key={recipe.id} className="flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    {isRenaming ? (
                      <div className="flex flex-1 items-center gap-2">
                        <Input
                          aria-label="Saved steps name"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              renameRecipe(recipe.id, renameDraft);
                              setRenamingId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingId(null);
                            }
                          }}
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          aria-label="Confirm rename"
                          onClick={() => {
                            renameRecipe(recipe.id, renameDraft);
                            setRenamingId(null);
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <h2 className="font-display text-[17px] font-semibold text-[var(--ink)] truncate">
                          {recipe.name}
                        </h2>
                        <p className="font-mono text-[12px] text-[var(--text-3)]">
                          {recipe.steps.length} step{recipe.steps.length === 1 ? '' : 's'} · Updated{' '}
                          {new Date(recipe.updatedAt).toLocaleDateString()}
                        </p>
                      </div>
                    )}
                    <Badge tone="accent" showIcon={false}>v{recipe.version}</Badge>
                  </div>

                  {recipe.compatibilityNotes && (
                    <p className="text-[14px] text-[var(--text-2)]">
                      {recipe.compatibilityNotes}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {recipe.steps.slice(0, 6).map((step, i) => (
                      <span
                        key={i}
                        className="rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-2.5 py-0.5 font-mono text-[12px] text-[var(--text-2)]"
                      >
                        Step {i + 1}: {step.operationType}
                      </span>
                    ))}
                    {recipe.steps.length > 6 && (
                      <span className="font-mono text-[12px] text-[var(--text-3)] px-1 py-0.5">
                        +{recipe.steps.length - 6} more
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <Button
                    variant="primary"
                    size="sm"
                    leadingIcon={<Play className="h-3.5 w-3.5" />}
                    onClick={() => openRunModal(recipe)}
                  >
                    Run steps
                  </Button>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Rename ${recipe.name}`}
                      onClick={() => {
                        setRenamingId(recipe.id);
                        setRenameDraft(recipe.name);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Export ${recipe.name} to JSON`}
                      onClick={() => {
                        const slug = recipe.name
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '');
                        downloadTextFile(
                          exportRecipeToJson(recipe),
                          `${slug || 'alveil-steps'}.json`,
                        );
                        toast('Saved steps exported as JSON', { tone: 'info' });
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="quiet-danger"
                      size="sm"
                      aria-label={`Delete ${recipe.name}`}
                      onClick={() => setDeleteTarget(recipe)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Interactive Column Mapping Modal */}
      <Modal
        open={Boolean(runRecipe)}
        onClose={() => setRunRecipe(null)}
        maxWidthClass="max-w-[620px]"
        title={runRecipe ? `Run “${runRecipe.name}”` : 'Run saved steps'}
        description="Verify how each expected column maps by name & type onto your target file before running."
      >
        {runRecipe && selectedDataset && (
          <div className="space-y-4">
            <Select
              label="Target file"
              value={selectedDataset.meta.id}
              onChange={(e) => handleDatasetSwitchInModal(e.target.value as DatasetId)}
              options={loadedDatasets.map((ds) => ({
                value: ds.meta.id,
                label: `${ds.meta.sourceFilename}${ds.meta.sheetName ? ` · ${ds.meta.sheetName}` : ''} (${ds.rowCount.toLocaleString()} rows)`,
              }))}
            />

            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[var(--ink)]">
                Column mapping ({compatibilityRows.length} referenced column
                {compatibilityRows.length === 1 ? '' : 's'})
              </div>

              {compatibilityRows.length === 0 ? (
                <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3 text-[14px] text-[var(--text-2)] flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--cat-match-ink)]" />
                  <span>Table-wide operations only—ready to apply directly.</span>
                </div>
              ) : (
                <div className="max-h-[280px] space-y-2 overflow-y-auto pr-0.5">
                  {compatibilityRows.map((row) => {
                    const mappedId = columnMap[row.recipeColumnName] ?? '';
                    const isMissing = mappedId === '';
                    return (
                      <div
                        key={row.recipeColumnName}
                        className="grid grid-cols-1 sm:grid-cols-[1fr_220px] items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-medium text-[14px] text-[var(--ink)]">
                              {row.recipeColumnName}
                            </span>
                            <Badge
                              tone={
                                row.matchQuality === 'exact'
                                  ? 'match'
                                  : isMissing
                                    ? 'only-in-A'
                                    : 'ambiguous'
                              }
                              showIcon={false}
                            >
                              {row.matchQuality === 'exact'
                                ? 'Matched'
                                : isMissing
                                  ? 'Missing'
                                  : 'Case match'}
                            </Badge>
                          </div>
                          <span className="text-[12px] text-[var(--text-3)]">
                            Expected type: {row.expectedType}
                          </span>
                        </div>

                        <Select
                          aria-label={`Map ${row.recipeColumnName}`}
                          value={mappedId}
                          onChange={(e) =>
                            setColumnMap((prev) => ({
                              ...prev,
                              [row.recipeColumnName]: e.target.value as ColumnId | '',
                            }))
                          }
                          options={[
                            { value: '', label: '— Skip steps using this column —' },
                            ...selectedDataset.meta.columns.map((c) => ({
                              value: c.id,
                              label: `${c.displayName} (${c.confirmedType ?? c.inferredType})`,
                            })),
                          ]}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <Button variant="ghost" size="md" onClick={() => setRunRecipe(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                disabled={running}
                leadingIcon={<Play className="h-4 w-4" />}
                onClick={() => void handleConfirmRun()}
              >
                {running
                  ? 'Applying...'
                  : `Apply ${runRecipe.steps.length} step${runRecipe.steps.length === 1 ? '' : 's'}`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete saved steps?"
        description={
          deleteTarget
            ? `Permanently removes "${deleteTarget.name}" from browser storage.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="ghost" size="md" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="quiet-danger"
            size="md"
            leadingIcon={<Trash2 className="h-4 w-4" />}
            onClick={() => {
              if (deleteTarget) {
                deleteRecipe(deleteTarget.id);
                setDeleteTarget(null);
                toast('Saved steps deleted', { tone: 'info' });
              }
            }}
          >
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
