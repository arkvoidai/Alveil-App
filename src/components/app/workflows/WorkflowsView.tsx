import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  FileCode2,
  GripVertical,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import { defaultRegistry } from '../../../core/operations/registry';
import {
  canDeleteWorkflowStep,
  deleteWorkflowStepSafely,
  reorderWorkflowStep,
} from '../../../core/workflows/dag';
import {
  checkWorkflowSchemaContract,
  type SlotContractReport,
} from '../../../core/workflows/schemaContract';
import { WORKFLOW_TEMPLATES } from '../../../core/workflows/templates';
import {
  migrateWorkflow,
  serializeWorkflowJson,
  type WorkflowDefinition,
} from '../../../core/workflows/types';
import type {
  WorkflowDriftReport,
  WorkflowDryRunReport,
} from '../../../core/workflows/runner';
import { useAccountStore } from '../../../store/accountStore';
import { getPlatformExecutor, useWorkbenchStore } from '../../../store/workbenchStore';
import type { DatasetId } from '../../../engine/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  ProgressBar,
  Segmented,
  Select,
  Switch,
  toast,
} from '../../ui';

type WorkflowSubTab = 'library' | 'templates' | 'editor';

export function WorkflowsView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const savedWorkflows = useWorkbenchStore((s) => s.savedWorkflows);
  const validationProfiles = useWorkbenchStore((s) => s.validationProfiles);
  const selectedWorkflowId = useWorkbenchStore((s) => s.selectedWorkflowId);
  const pendingTemplateId = useWorkbenchStore((s) => s.pendingTemplateId);
  const ledgerTick = useWorkbenchStore((s) => s.ledgerTick);

  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const setSelectedWorkflowId = useWorkbenchStore((s) => s.setSelectedWorkflowId);
  const setPendingTemplateId = useWorkbenchStore((s) => s.setPendingTemplateId);
  const saveWorkflowDefinition = useWorkbenchStore((s) => s.saveWorkflowDefinition);
  const deleteWorkflowDefinition = useWorkbenchStore((s) => s.deleteWorkflowDefinition);
  const saveWorkspaceAsWorkflow = useWorkbenchStore((s) => s.saveWorkspaceAsWorkflow);
  const openWorkflowTemplate = useWorkbenchStore((s) => s.openWorkflowTemplate);
  const resolveDatasetVersionForDataset = useWorkbenchStore(
    (s) => s.resolveDatasetVersionForDataset,
  );
  const dryRunWorkflowAction = useWorkbenchStore((s) => s.dryRunWorkflowAction);
  const executeWorkflowAction = useWorkbenchStore((s) => s.executeWorkflowAction);
  const cancelWorkflowExecution = useWorkbenchStore((s) => s.cancelWorkflowExecution);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const ledgerEntryCount = useMemo(() => {
    void ledgerTick;
    return getPlatformExecutor().ledger.getActiveBranchRuns().length;
  }, [ledgerTick]);

  const [subTab, setSubTab] = useState<WorkflowSubTab>('library');
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfDesc, setNewWfDesc] = useState('');

  // Editor state
  const [dragStepIdx, setDragStepIdx] = useState<number | null>(null);
  const [dagError, setDagError] = useState<string | null>(null);
  const [cascadeDeleteCandidate, setCascadeDeleteCandidate] = useState<{
    stepId: string;
    dependents: readonly string[];
  } | null>(null);
  const [selectedProfileForStep, setSelectedProfileForStep] = useState<string>('');

  // Run Wizard Modal State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardWorkflow, setWizardWorkflow] = useState<WorkflowDefinition | null>(null);
  const [boundSlots, setBoundSlots] = useState<Record<string, DatasetId | ''>>({});
  const [remappingsBySlot, setRemappingsBySlot] = useState<
    Record<string, Record<string, string>>
  >({});
  const [dryRunReport, setDryRunReport] = useState<WorkflowDryRunReport | null>(null);
  const [running, setRunning] = useState(false);
  const [runPercent, setRunPercent] = useState(0);
  const [runDetail, setRunDetail] = useState('');
  const [runDriftReport, setRunDriftReport] = useState<WorkflowDriftReport | null>(null);
  const [runCompletedSummary, setRunCompletedSummary] = useState<string | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const selectedWorkflow = useMemo(
    () =>
      savedWorkflows.find((w) => w.id === selectedWorkflowId) ??
      savedWorkflows[0] ??
      null,
    [savedWorkflows, selectedWorkflowId],
  );

  // Auto-open Run Wizard when arriving via "Run a template" CTA
  useEffect(() => {
    if (!pendingTemplateId) return;
    const wf = savedWorkflows.find((w) => w.id === pendingTemplateId);
    if (wf) {
      openRunWizard(wf);
      setPendingTemplateId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTemplateId, savedWorkflows]);

  const openRunWizard = (wf: WorkflowDefinition) => {
    setWizardWorkflow(wf);
    const initialBindings: Record<string, DatasetId | ''> = {};
    wf.inputSlots.forEach((slot, idx) => {
      initialBindings[slot.slotId] = loadedDatasets[idx]?.meta.id ?? loadedDatasets[0]?.meta.id ?? '';
    });
    setBoundSlots(initialBindings);
    setRemappingsBySlot({});
    setDryRunReport(null);
    setRunDriftReport(null);
    setRunCompletedSummary(null);
    setRunPercent(0);
    setRunDetail('');
    setWizardOpen(true);
  };

  const contractCheck = useMemo(() => {
    if (!wizardWorkflow) return null;
    const boundInputs: Record<string, import('../../../core/model/DatasetVersion').DatasetVersion> =
      {};
    for (const slot of wizardWorkflow.inputSlots) {
      const dsId = boundSlots[slot.slotId];
      if (!dsId) continue;
      const ver = resolveDatasetVersionForDataset(dsId);
      if (ver) {
        boundInputs[slot.slotId] = ver;
      }
    }
    return checkWorkflowSchemaContract(wizardWorkflow, boundInputs, remappingsBySlot);
  }, [boundSlots, remappingsBySlot, resolveDatasetVersionForDataset, wizardWorkflow]);

  const slotContracts: Record<string, SlotContractReport | undefined> = useMemo(() => {
    const map: Record<string, SlotContractReport | undefined> = {};
    for (const rep of contractCheck?.slots ?? []) {
      map[rep.slotId] = rep;
    }
    return map;
  }, [contractCheck]);

  const allRequiredContractsSatisfied = useMemo(() => {
    if (!wizardWorkflow || !contractCheck) return false;
    const allBound = wizardWorkflow.inputSlots.every((slot) => Boolean(boundSlots[slot.slotId]));
    return allBound && contractCheck.canRunSafely;
  }, [boundSlots, contractCheck, wizardWorkflow]);

  const handleReorderStep = (fromIdx: number, toIdx: number) => {
    if (!selectedWorkflow) return;
    const step = selectedWorkflow.steps[fromIdx];
    if (!step) return;
    setDagError(null);
    const res = reorderWorkflowStep(selectedWorkflow, step.id, toIdx);
    if (res.ok) {
      saveWorkflowDefinition(res.workflow);
    } else {
      setDagError(res.reason);
    }
  };

  const handleRequestDeleteStep = (stepId: string) => {
    if (!selectedWorkflow) return;
    if (selectedWorkflow.steps.length <= 1) {
      setDagError('A workflow must retain at least one step.');
      return;
    }
    const guard = canDeleteWorkflowStep(selectedWorkflow, stepId);
    if (!guard.allowed) {
      setCascadeDeleteCandidate({
        stepId,
        dependents: guard.dependents.map((d) => d.id),
      });
      return;
    }
    const next = deleteWorkflowStepSafely(selectedWorkflow, stepId);
    saveWorkflowDefinition(next);
    setDagError(null);
  };

  const handleExportWorkflowJson = (wf: WorkflowDefinition) => {
    const json = serializeWorkflowJson(wf);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug =
      wf.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'workflow';
    a.download = `${slug}.alveil-workflow.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Workflow JSON exported', { tone: 'success' });
  };

  const handleImportWorkflowJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      const migrated = migrateWorkflow(raw);
      const uniqueCopy: WorkflowDefinition = {
        ...migrated,
        id: `wf_imp_${Date.now()}`,
        updatedAt: Date.now(),
      };
      saveWorkflowDefinition(uniqueCopy);
      setSubTab('editor');
      toast('Workflow imported', {
        description: `Loaded "${uniqueCopy.name}" (${uniqueCopy.steps.length} steps, schema v${uniqueCopy.schemaVersion}).`,
        tone: 'success',
      });
    } catch (err) {
      toast('Could not import workflow JSON', {
        description: err instanceof Error ? err.message : 'Check JSON file format.',
        tone: 'error',
      });
    }
  };

  const handleSaveFromLedger = () => {
    if (!newWfName.trim()) {
      toast('Enter a workflow name', { tone: 'error' });
      return;
    }
    try {
      const wf = saveWorkspaceAsWorkflow({
        name: newWfName.trim(),
        description: newWfDesc.trim(),
      });
      setSaveDialogOpen(false);
      setNewWfName('');
      setNewWfDesc('');
      setSubTab('editor');
      toast('Workflow saved locally', {
        description: `Extracted ${wf.steps.length} reproducible steps from your Ledger.`,
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Free plan limit reached')) {
        setSaveDialogOpen(false);
        return;
      }
      toast('Cannot extract workflow yet', {
        description:
          msg ||
          'Apply at least one cleaning, transform, combine, or compare step first.',
        tone: 'info',
      });
    }
  };

  const handleRunDryRun = async () => {
    if (!wizardWorkflow) return;
    const validBindings: Record<string, DatasetId> = {};
    for (const [slotId, dsId] of Object.entries(boundSlots)) {
      if (dsId) validBindings[slotId] = dsId;
    }
    try {
      const rep = await dryRunWorkflowAction({
        workflow: wizardWorkflow,
        boundDatasetIdsBySlot: validBindings,
        remappingsBySlot,
      });
      setDryRunReport(rep);
    } catch (err) {
      toast('Dry run failed', {
        description: err instanceof Error ? err.message : 'Check bound tables.',
        tone: 'error',
      });
    }
  };

  const handleExecuteWorkflow = async () => {
    if (!wizardWorkflow) return;
    const validBindings: Record<string, DatasetId> = {};
    for (const [slotId, dsId] of Object.entries(boundSlots)) {
      if (dsId) validBindings[slotId] = dsId;
    }
    setRunning(true);
    setRunPercent(5);
    setRunDetail('Starting workflow…');
    try {
      const res = await executeWorkflowAction({
        workflow: wizardWorkflow,
        boundDatasetIdsBySlot: validBindings,
        remappingsBySlot,
        onProgress: (ev) => {
          setRunPercent(ev.percent);
          setRunDetail(ev.detail ?? `Running step ${ev.stepIndex + 1} of ${ev.totalSteps}`);
        },
      });
      setRunDriftReport(res.driftReport);
      setRunCompletedSummary(
        `Finished ${wizardWorkflow.steps.length} steps (${res.outputDataset ? `${res.outputDataset.rowCount.toLocaleString()} output rows` : 'completed'}).`,
      );
      toast('Workflow run completed', {
        description: res.outputDataset
          ? `Created "${res.outputDataset.meta.sourceFilename}".`
          : 'Committed cleanly to Ledger.',
        tone: 'success',
      });
    } catch (err) {
      toast('Workflow execution stopped', {
        description: err instanceof Error ? err.message : 'Execution interrupted.',
        tone: 'error',
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Repeatable workflows</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Automate recurring jobs locally
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            Turn one-off clean, combine, transform, or compare jobs into saved DAG workflows with schema matching, dry runs, and run-over-run drift checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportWorkflowJsonFile(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            shape="pill"
            leadingIcon={<Upload className="h-3.5 w-3.5" />}
            onClick={() => importInputRef.current?.click()}
          >
            Import JSON
          </Button>
          <Button
            variant="primary"
            size="sm"
            shape="pill"
            leadingIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setNewWfName('Monthly Data Pipeline');
              setSaveDialogOpen(true);
            }}
          >
            Save current work as workflow
          </Button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<WorkflowSubTab>
          ariaLabel="Workflows section"
          surface="dark"
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: 'library', label: `Saved (${savedWorkflows.length})` },
            { value: 'templates', label: `Templates (${WORKFLOW_TEMPLATES.length})` },
            { value: 'editor', label: 'Workflow Editor' },
          ]}
        />
      </div>

      {/* TAB 1: SAVED LIBRARY */}
      {subTab === 'library' && (
        <div className="space-y-4">
          {savedWorkflows.length === 0 ? (
            <EmptyState
              title="No saved workflows yet"
              description="Run cleaning, transform, or reconciliation steps and save them as a workflow, or start right now with one of our 4 ready-to-run templates."
              action={
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    size="md"
                    leadingIcon={<Sparkles className="h-4 w-4" />}
                    onClick={() => setSubTab('templates')}
                  >
                    Browse 4 templates
                  </Button>
                  {ledgerEntryCount > 0 && (
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => setSaveDialogOpen(true)}
                    >
                      Save workspace ledger
                    </Button>
                  )}
                </div>
              }
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {savedWorkflows.map((wf) => (
                <Card key={wf.id} radius="lg" surface="subtle" padding="lg" className="flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <WorkflowIcon className="h-4 w-4 shrink-0 text-[var(--lime)]" />
                          <h2 className="truncate font-display text-[18px] font-medium text-[var(--ink)]">
                            {wf.name}
                          </h2>
                        </div>
                        <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                          {wf.description || 'Reusable multi-step pipeline.'}
                        </p>
                      </div>
                      <Badge tone="neutral" showIcon={false}>
                        {wf.steps.length} {wf.steps.length === 1 ? 'step' : 'steps'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--ink-3)] tabular-nums">
                      <span>{wf.inputSlots.length} input {wf.inputSlots.length === 1 ? 'file' : 'files'}</span>
                      <span>·</span>
                      {wf.lastRun ? (
                        <span>
                          Last run {new Date(wf.lastRun.timestamp).toLocaleDateString()} ({wf.lastRun.outputRowCount.toLocaleString()} output rows)
                        </span>
                      ) : (
                        <span>Never run yet</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        shape="pill"
                        leadingIcon={<Play className="h-3.5 w-3.5" />}
                        onClick={() => openRunWizard(wf)}
                      >
                        Run
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        shape="pill"
                        onClick={() => {
                          setSelectedWorkflowId(wf.id);
                          setSubTab('editor');
                        }}
                      >
                        Edit steps
                      </Button>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Export ${wf.name} JSON`}
                        onClick={() => handleExportWorkflowJson(wf)}
                      >
                        <Download className="h-4 w-4 text-[var(--ink-2)]" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${wf.name}`}
                        onClick={() => {
                          deleteWorkflowDefinition(wf.id);
                          toast('Workflow deleted from local browser storage', { tone: 'info' });
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DOMAIN TEMPLATES */}
      {subTab === 'templates' && (
        <div className="grid gap-4 md:grid-cols-2">
          {WORKFLOW_TEMPLATES.map((entry) => {
            const tpl = entry.workflow;
            return (
              <Card key={tpl.id} radius="lg" surface="subtle" padding="lg" className="flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="accent" showIcon={false}>
                      {entry.category} · {tpl.steps.length} steps
                    </Badge>
                    <span className="font-mono text-[11px] text-[var(--ink-3)]">
                      {tpl.inputSlots.length} input {tpl.inputSlots.length === 1 ? 'table' : 'tables'}
                    </span>
                  </div>
                  <h2 className="font-display text-[19px] font-medium text-[var(--ink)]">
                    {tpl.name}
                  </h2>
                  <p className="text-[13px] leading-relaxed text-[var(--ink-2)]">
                    {tpl.description}
                  </p>
                  <ul className="space-y-1 text-[12px] text-[var(--ink-2)] pt-1">
                    {tpl.steps.map((st, idx) => (
                      <li key={st.id} className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="truncate">
                          {st.label || defaultRegistry.explain(st.operationId, st.config)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
                  <Button
                    variant="primary"
                    size="sm"
                    shape="pill"
                    leadingIcon={<Play className="h-3.5 w-3.5" />}
                    onClick={() => openWorkflowTemplate(tpl.id, { loadSample: true })}
                  >
                    Run template
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    shape="pill"
                    onClick={() => {
                      if (
                        !useAccountStore.getState().requireFeature({
                          feature: 'workflowTemplates',
                          blockedAction: 'Customize built-in workflow template',
                          reason:
                            'Domain workflow templates unlock on Pro and Team plans (or during a free 14-day Pro trial).',
                          requiredPlan: 'pro',
                        })
                      ) {
                        return;
                      }
                      openWorkflowTemplate(tpl.id, { loadSample: false });
                      setPendingTemplateId(null);
                      setSubTab('editor');
                      toast('Template added to saved workflows', { tone: 'success' });
                    }}
                  >
                    Customize steps
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* TAB 3: DAG WORKFLOW EDITOR */}
      {subTab === 'editor' && (
        <div className="space-y-5">
          {!selectedWorkflow ? (
            <EmptyState
              title="Pick a workflow to edit"
              description="Save your workspace work or select a workflow template first."
              action={
                <Button variant="primary" size="md" onClick={() => setSubTab('templates')}>
                  Open templates
                </Button>
              }
            />
          ) : (
            <>
              <Card radius="md" surface="subtle" padding="md">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        aria-label="Active workflow in editor"
                        value={selectedWorkflow.id}
                        onChange={(e) => {
                          setSelectedWorkflowId(e.target.value);
                          setDagError(null);
                        }}
                        options={savedWorkflows.map((w) => ({
                          value: w.id,
                          label: w.name,
                        }))}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {validationProfiles.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <Select
                          aria-label="Validation profile to add"
                          value={selectedProfileForStep || validationProfiles[0]?.id || ''}
                          onChange={(e) => setSelectedProfileForStep(e.target.value)}
                          options={validationProfiles.map((p) => ({
                            value: p.id,
                            label: `Check: ${p.name} (${p.rules.length} rules)`,
                          }))}
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          shape="pill"
                          leadingIcon={<Plus className="h-3.5 w-3.5" />}
                          onClick={() => {
                            const profId =
                              selectedProfileForStep || validationProfiles[0]?.id;
                            const prof = validationProfiles.find((p) => p.id === profId);
                            if (!prof) return;
                            const lastStep =
                              selectedWorkflow.steps[selectedWorkflow.steps.length - 1];
                            const inputRef = lastStep
                              ? ({
                                  kind: 'step-output',
                                  stepId: lastStep.id,
                                  outputSlot:
                                    lastStep.outputs.dataset ??
                                    Object.values(lastStep.outputs)[0] ??
                                    'dataset',
                                } as const)
                              : ({
                                  kind: 'input-slot',
                                  slotId:
                                    selectedWorkflow.inputSlots[0]?.slotId ?? 'dataset',
                                } as const);
                            const nextStep = {
                              id: `step_val_${Date.now()}`,
                              operationId: 'validate.rules',
                              label: `Check: ${prof.name}`,
                              inputs: { dataset: inputRef },
                              config: {
                                profileId: prof.id,
                                profileName: prof.name,
                                passMode: 'no-issues',
                                rules: prof.rules,
                              },
                              outputs: {
                                passed: 'passed',
                                failed: 'failed',
                                report: 'report',
                              },
                            };
                            saveWorkflowDefinition({
                              ...selectedWorkflow,
                              updatedAt: Date.now(),
                              steps: [...selectedWorkflow.steps, nextStep],
                            });
                            toast('Added Check rules step to workflow', { tone: 'success' });
                          }}
                        >
                          Add Check step
                        </Button>
                      </div>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<FileCode2 className="h-3.5 w-3.5" />}
                      onClick={() => handleExportWorkflowJson(selectedWorkflow)}
                    >
                      Export JSON
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      shape="pill"
                      leadingIcon={<Play className="h-3.5 w-3.5" />}
                      onClick={() => openRunWizard(selectedWorkflow)}
                    >
                      Run workflow
                    </Button>
                  </div>
                </div>
              </Card>

              {dagError && (
                <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/45 bg-[var(--cat-only-a-bg)] px-4 py-3 text-[13px] text-[var(--cat-only-a-ink)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{dagError}</span>
                </div>
              )}

              <div className="space-y-3">
                {selectedWorkflow.steps.map((step, idx) => {
                  const explanation = defaultRegistry.explain(
                    step.operationId,
                    step.config,
                    step.label,
                  );
                  return (
                    <Card
                      key={step.id}
                      radius="md"
                      surface="subtle"
                      padding="md"
                      className="transition-colors"
                      draggable
                      onDragStart={() => setDragStepIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragStepIdx !== null && dragStepIdx !== idx) {
                          handleReorderStep(dragStepIdx, idx);
                        }
                        setDragStepIdx(null);
                      }}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            aria-hidden="true"
                            className="mt-1 hidden cursor-grab text-[var(--ink-3)] sm:block"
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[12px] text-[var(--lime)] tabular-nums">
                                Step {idx + 1}
                              </span>
                              <span className="font-medium text-[15px] text-[var(--ink)]">
                                {step.label || defaultRegistry.require(step.operationId).title}
                              </span>
                              <Badge tone="neutral" showIcon={false}>
                                {step.operationId}
                              </Badge>
                            </div>
                            <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                              {explanation}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={idx === 0}
                            aria-label={`Move step ${idx + 1} up`}
                            onClick={() => handleReorderStep(idx, idx - 1)}
                          >
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={idx === selectedWorkflow.steps.length - 1}
                            aria-label={`Move step ${idx + 1} down`}
                            onClick={() => handleReorderStep(idx, idx + 1)}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove step ${idx + 1}`}
                            onClick={() => handleRequestDeleteStep(step.id)}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Drift Alert Thresholds */}
              <Card radius="md" surface="subtle" padding="md" className="space-y-4">
                <div>
                  <p className="text-label-subtle">Drift report settings</p>
                  <p className="text-[13px] text-[var(--ink-2)]">
                    Alert whenever future monthly runs diverge noticeably from the previous run.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Input
                    label="Max row count swing (%)"
                    type="number"
                    min={1}
                    max={500}
                    value={String(selectedWorkflow.driftThresholds.maxRowCountDeltaPct)}
                    onChange={(e) => {
                      const num = Math.max(0, Number(e.target.value) || 0);
                      saveWorkflowDefinition({
                        ...selectedWorkflow,
                        updatedAt: Date.now(),
                        driftThresholds: {
                          ...selectedWorkflow.driftThresholds,
                          maxRowCountDeltaPct: num,
                        },
                      });
                    }}
                  />
                  <div className="flex items-end pb-1">
                    <Switch
                      surface="dark"
                      checked={selectedWorkflow.driftThresholds.flagAddedColumns}
                      onCheckedChange={(checked) =>
                        saveWorkflowDefinition({
                          ...selectedWorkflow,
                          updatedAt: Date.now(),
                          driftThresholds: {
                            ...selectedWorkflow.driftThresholds,
                            flagAddedColumns: checked,
                          },
                        })
                      }
                      label="Flag new columns"
                    />
                  </div>
                  <div className="flex items-end pb-1">
                    <Switch
                      surface="dark"
                      checked={selectedWorkflow.driftThresholds.flagRemovedColumns}
                      onCheckedChange={(checked) =>
                        saveWorkflowDefinition({
                          ...selectedWorkflow,
                          updatedAt: Date.now(),
                          driftThresholds: {
                            ...selectedWorkflow.driftThresholds,
                            flagRemovedColumns: checked,
                          },
                        })
                      }
                      label="Flag missing columns"
                    />
                  </div>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Save Current Workspace as Workflow Modal */}
      <Modal
        open={saveDialogOpen}
        onClose={() => setSaveDialogOpen(false)}
        title="Save current work as workflow"
        description="Captures every committed step on your active Ledger branch (data values are never saved inside a workflow)."
      >
        <div className="space-y-4">
          <Input
            label="Workflow name"
            value={newWfName}
            onChange={(e) => setNewWfName(e.target.value)}
            placeholder="e.g. Monthly Bank Payout Reconciliation"
          />
          <Input
            label="Description (optional)"
            value={newWfDesc}
            onChange={(e) => setNewWfDesc(e.target.value)}
            placeholder="What files does this process expect?"
          />
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3 text-[13px] text-[var(--ink-2)]">
            {ledgerEntryCount > 0 ? (
              <span>
                Ready to extract from {ledgerEntryCount} active Ledger step(s).
              </span>
            ) : (
              <span>
                Run at least one Clean, Transform, Combine, or Compare step first to extract a workflow.
              </span>
            )}
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="ghost" size="md" onClick={() => setSaveDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={ledgerEntryCount === 0}
              onClick={handleSaveFromLedger}
            >
              Save workflow
            </Button>
          </div>
        </div>
      </Modal>

      {/* Cascade Delete Dependency Guard Modal */}
      <Modal
        open={Boolean(cascadeDeleteCandidate)}
        onClose={() => setCascadeDeleteCandidate(null)}
        title="Step has downstream dependents"
        description="Removing this step also affects later steps that read its output."
      >
        <div className="space-y-4">
          <p className="text-[14px] text-[var(--ink-2)]">
            Downstream step IDs depending on this step:{' '}
            <span className="font-mono text-[var(--ink)]">
              {cascadeDeleteCandidate?.dependents.join(', ')}
            </span>
          </p>
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button
              variant="ghost"
              size="md"
              onClick={() => setCascadeDeleteCandidate(null)}
            >
              Cancel
            </Button>
            <Button
              variant="quiet-danger"
              size="md"
              onClick={() => {
                if (selectedWorkflow && cascadeDeleteCandidate) {
                  const toRemove = new Set<string>([cascadeDeleteCandidate.stepId]);
                  let changed = true;
                  while (changed) {
                    changed = false;
                    for (const step of selectedWorkflow.steps) {
                      if (toRemove.has(step.id)) continue;
                      const depends = Object.values(step.inputs).some(
                        (ref) => ref.kind === 'step-output' && toRemove.has(ref.stepId),
                      );
                      if (depends) {
                        toRemove.add(step.id);
                        changed = true;
                      }
                    }
                  }
                  const remaining = selectedWorkflow.steps.filter((s) => !toRemove.has(s.id));
                  if (remaining.length === 0) {
                    setCascadeDeleteCandidate(null);
                    setDagError('Cannot remove every step from a workflow.');
                    return;
                  }
                  saveWorkflowDefinition({
                    ...selectedWorkflow,
                    updatedAt: Date.now(),
                    steps: remaining,
                  });
                  setCascadeDeleteCandidate(null);
                  toast('Removed step and dependent steps', { tone: 'info' });
                }
              }}
            >
              Delete step and dependents
            </Button>
          </div>
        </div>
      </Modal>

      {/* Workflow Run Wizard (Modal on Desktop -> Bottom Sheet on Mobile) */}
      <Modal
        open={wizardOpen && Boolean(wizardWorkflow)}
        onClose={() => {
          if (!running) setWizardOpen(false);
        }}
        title={wizardWorkflow?.name ?? 'Run workflow'}
        description="Bind loaded tables to each input slot, verify expected columns, and run locally."
        maxWidthClass="max-w-[740px]"
      >
        {wizardWorkflow && (
          <div className="space-y-5">
            {loadedDatasets.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/40 bg-[var(--cat-differs-bg)] px-4 py-3 text-[13px] text-[var(--cat-differs-ink)]">
                <span>No files loaded in tab RAM yet.</span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      loadSampleData();
                    }}
                  >
                    Load sample data
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setWizardOpen(false);
                      setActiveNav('import');
                    }}
                  >
                    Add files
                  </Button>
                </div>
              </div>
            )}

            {/* Slot Bindings + Schema Contract Check */}
            <div className="space-y-3">
              {wizardWorkflow.inputSlots.map((slot) => {
                const dsId = boundSlots[slot.slotId] ?? '';
                const contract = slotContracts[slot.slotId];
                const ds = dsId ? datasets[dsId] : undefined;
                const dsColNames = (ds?.meta.columns ?? []).map((c) => c.displayName);

                return (
                  <div
                    key={slot.slotId}
                    className="space-y-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-4"
                  >
                    <Select
                      label={slot.label}
                      value={dsId}
                      onChange={(e) => {
                        const val = e.target.value as DatasetId;
                        setBoundSlots((prev) => ({ ...prev, [slot.slotId]: val }));
                        setRemappingsBySlot((prev) => {
                          const next = { ...prev };
                          delete next[slot.slotId];
                          return next;
                        });
                        setDryRunReport(null);
                      }}
                      options={[
                        { value: '', label: 'Select a loaded spreadsheet...' },
                        ...loadedDatasets.map((d) => ({
                          value: d.meta.id,
                          label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
                        })),
                      ]}
                    />

                    {contract && dsId && (
                      <div className="space-y-2 text-[12px]">
                        {contract.missingRequiredCount === 0 ? (
                          <p className="inline-flex items-center gap-1.5 text-[var(--lime)]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            All required columns matched (
                            {contract.columnChecks.filter((c) => c.status !== 'missing').length}{' '}
                            matched).
                          </p>
                        ) : (
                          <div className="space-y-2 rounded-[12px] border border-[var(--cat-differs-ink)]/40 bg-[var(--cat-differs-bg)] p-3 text-[var(--cat-differs-ink)]">
                            <p className="font-medium">
                              Missing expected columns — map them to your file headers:
                            </p>
                            {contract.columnChecks
                              .filter((c) => c.status === 'missing')
                              .map((m) => (
                                <div
                                  key={m.expectedName}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface)] p-2 text-[var(--ink)]"
                                >
                                  <span className="font-mono text-[12px]">
                                    {m.expectedName}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {m.suggestions.slice(0, 2).map((s) => (
                                      <button
                                        key={s.actualColumnName}
                                        type="button"
                                        onClick={() =>
                                          setRemappingsBySlot((prev) => ({
                                            ...prev,
                                            [slot.slotId]: {
                                              ...(prev[slot.slotId] ?? {}),
                                              [m.expectedName]: s.actualColumnName,
                                            },
                                          }))
                                        }
                                        className="rounded-[var(--radius-pill)] border border-[var(--lime)]/40 bg-[var(--lime-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--lime)] cursor-pointer"
                                      >
                                        Use {s.actualColumnName}
                                      </button>
                                    ))}
                                    <select
                                      aria-label={`Map column ${m.expectedName}`}
                                      value={remappingsBySlot[slot.slotId]?.[m.expectedName] ?? ''}
                                      onChange={(e) => {
                                        const v = e.target.value;
                                        setRemappingsBySlot((prev) => ({
                                          ...prev,
                                          [slot.slotId]: {
                                            ...(prev[slot.slotId] ?? {}),
                                            [m.expectedName]: v,
                                          },
                                        }));
                                      }}
                                      className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--surface-2)] px-2 text-[12px] text-[var(--ink)]"
                                    >
                                      <option value="">Map column…</option>
                                      {dsColNames.map((cn) => (
                                        <option key={cn} value={cn}>
                                          {cn}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Dry Run Estimates */}
            {dryRunReport && (
              <div className="space-y-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-medium text-[var(--ink)]">
                    Dry run estimate
                  </p>
                  <span className="font-mono text-[12px] text-[var(--lime)] tabular-nums">
                    ~{dryRunReport.totalEstimatedRows.toLocaleString()} output rows
                  </span>
                </div>
                <ul className="space-y-1.5 text-[12px] text-[var(--ink-2)]">
                  {dryRunReport.steps.map((s, idx) => (
                    <li key={s.stepId} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {idx + 1}. {s.explanation}
                      </span>
                      <span className="shrink-0 font-mono text-[var(--ink-3)] tabular-nums">
                        ~{s.estimatedOutputRows.toLocaleString()} rows
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Progress Bar while running */}
            {running && (
              <div className="space-y-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-[var(--ink)]">{runDetail}</span>
                  <span className="font-mono text-[var(--ink-2)] tabular-nums">{runPercent}%</span>
                </div>
                <ProgressBar value={runPercent} />
              </div>
            )}

            {/* Run Completed + Drift Report */}
            {runCompletedSummary && (
              <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--lime)]/45 bg-[var(--surface-2)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14px] font-medium text-[var(--lime)]">
                    {runCompletedSummary}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    shape="pill"
                    onClick={() => {
                      setWizardOpen(false);
                      setActiveNav('explorer');
                    }}
                  >
                    Open output in Explorer
                  </Button>
                </div>

                {runDriftReport && (
                  <div className="border-t border-[var(--line)] pt-3 text-[13px]">
                    <p className="font-medium text-[var(--ink)]">
                      Drift report vs previous run
                    </p>
                    {runDriftReport.alerts.length === 0 ? (
                      <p className="mt-1 text-[var(--ink-2)]">
                        All row count ({runDriftReport.rowCountDeltaPct}% delta) and schema checks stayed within configured thresholds.
                      </p>
                    ) : (
                      <ul className="mt-1.5 space-y-1 text-[var(--cat-differs-ink)]">
                        {runDriftReport.alerts.map((a, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{a.message}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--line)] pt-3">
              <Button
                variant="secondary"
                size="md"
                disabled={running || !allRequiredContractsSatisfied}
                onClick={() => void handleRunDryRun()}
              >
                Dry run
              </Button>
              <div className="flex flex-wrap gap-2">
                {running ? (
                  <Button
                    variant="quiet-danger"
                    size="md"
                    onClick={() => cancelWorkflowExecution()}
                  >
                    Cancel run
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="md"
                    onClick={() => setWizardOpen(false)}
                  >
                    Close
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="md"
                  leadingIcon={<Play className="h-4 w-4" />}
                  disabled={running || !allRequiredContractsSatisfied}
                  onClick={() => void handleExecuteWorkflow()}
                >
                  {running ? 'Running…' : 'Run workflow'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
