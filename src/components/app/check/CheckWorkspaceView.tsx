import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Download,
  FileJson,
  Info,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import {
  EU_VAT_COUNTRY_OPTIONS,
  FORMAT_CHECK_DISCLAIMER,
  FORMAT_PACK_LIST,
  PHONE_REGION_OPTIONS,
  type FormatPackId,
} from '../../../core/validation/formatPacks';
import {
  serializeValidationProfileJson,
  VALIDATION_PROFILE_SCHEMA_VERSION,
  type ValidationProfile,
  type ValidationRule,
  type ValidationRuleType,
  type ValidationSeverity,
} from '../../../core/validation/types';
import {
  computeDatasetQualityScorecard,
  DEFAULT_QUALITY_WEIGHTS,
  normalizeQualityWeights,
  type QualityWeights,
} from '../../../core/quality/scorecard';
import { compareQualitySnapshots } from '../../../core/quality/snapshot';
import {
  WORKFLOW_SCHEMA_VERSION,
  type WorkflowDefinition,
} from '../../../core/workflows/types';
import type { DatasetId } from '../../../engine/types';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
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

type CheckTab = 'rules' | 'scorecard';

const RULE_TYPE_OPTIONS: ReadonlyArray<{ value: ValidationRuleType; label: string }> = [
  { value: 'required', label: 'Required (non-empty)' },
  { value: 'unique', label: 'Unique (single or composite)' },
  { value: 'format-pack', label: 'Format pack (email, phone, IBAN, tax ID…)' },
  { value: 'regex', label: 'Regular expression (regex)' },
  { value: 'numeric-range', label: 'Numeric range (min / max)' },
  { value: 'text-length', label: 'Text length (min / max chars)' },
  { value: 'allowed-values', label: 'Allowed list of values' },
  { value: 'date-range', label: 'Date range (earliest / latest)' },
  { value: 'cross-field', label: 'Cross-field comparison' },
  { value: 'referential', label: 'Referential lookup (in another table)' },
  { value: 'expression', label: 'Custom formula expression' },
];

function createDefaultRule(
  type: ValidationRuleType,
  firstColId: string,
  secondColId: string,
): ValidationRule {
  const id = `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'required':
      return {
        id,
        name: 'Required value',
        enabled: true,
        severity: 'error',
        type: 'required',
        columnId: firstColId,
        treatWhitespaceAsEmpty: true,
      };
    case 'unique':
      return {
        id,
        name: 'Unique identifier',
        enabled: true,
        severity: 'error',
        type: 'unique',
        columnIds: firstColId ? [firstColId] : [],
        ignoreBlanks: true,
        caseInsensitive: false,
      };
    case 'regex':
      return {
        id,
        name: 'Pattern match',
        enabled: true,
        severity: 'error',
        type: 'regex',
        columnId: firstColId,
        pattern: '^[A-Za-z0-9-]+$',
        flags: '',
        ignoreBlanks: true,
      };
    case 'numeric-range':
      return {
        id,
        name: 'Numeric bounds',
        enabled: true,
        severity: 'error',
        type: 'numeric-range',
        columnId: firstColId,
        min: 0,
        max: undefined,
        inclusiveMin: true,
        inclusiveMax: true,
        allowCurrency: true,
        ignoreBlanks: true,
      };
    case 'text-length':
      return {
        id,
        name: 'Text length bounds',
        enabled: true,
        severity: 'warning',
        type: 'text-length',
        columnId: firstColId,
        minLength: 1,
        maxLength: 120,
        trimFirst: false,
        ignoreBlanks: true,
      };
    case 'allowed-values':
      return {
        id,
        name: 'Allowed status values',
        enabled: true,
        severity: 'error',
        type: 'allowed-values',
        columnId: firstColId,
        values: ['Approved', 'Pending', 'Paid'],
        caseInsensitive: true,
        trimFirst: true,
        ignoreBlanks: true,
      };
    case 'date-range':
      return {
        id,
        name: 'Date within window',
        enabled: true,
        severity: 'error',
        type: 'date-range',
        columnId: firstColId,
        minDate: '2020-01-01',
        maxDate: '2030-12-31',
        sourceFormat: 'auto-strict',
        ignoreBlanks: true,
      };
    case 'cross-field':
      return {
        id,
        name: 'Cross-field constraint',
        enabled: true,
        severity: 'error',
        type: 'cross-field',
        leftColumnId: firstColId,
        operator: '>=',
        rightColumnId: secondColId || firstColId,
        ignoreIfEitherBlank: true,
      };
    case 'referential':
      return {
        id,
        name: 'Exists in reference table',
        enabled: true,
        severity: 'error',
        type: 'referential',
        columnId: firstColId,
        referenceSlot: 'reference',
        referenceColumnId: '',
        caseInsensitive: false,
        trimFirst: true,
        ignoreBlanks: true,
      };
    case 'expression':
      return {
        id,
        name: 'Custom row rule',
        enabled: true,
        severity: 'error',
        type: 'expression',
        columnId: firstColId,
        expression: `[${firstColId}] != ""`,
      };
    case 'format-pack':
      return {
        id,
        name: 'Email format check',
        enabled: true,
        severity: 'warning',
        type: 'format-pack',
        columnId: firstColId,
        packId: 'email',
        params: { allowPlusAddressing: true },
        ignoreBlanks: true,
      };
  }
}

function heatCellStyle(score: number): { bg: string; ink: string; tier: string } {
  if (score >= 90) {
    return {
      bg: 'bg-[var(--cat-match-bg)]',
      ink: 'text-[var(--cat-match-ink)]',
      tier: 'High',
    };
  }
  if (score >= 70) {
    return {
      bg: 'bg-[var(--cat-differs-bg)]',
      ink: 'text-[var(--cat-differs-ink)]',
      tier: 'Fair',
    };
  }
  return {
    bg: 'bg-[var(--cat-only-a-bg)]',
    ink: 'text-[var(--cat-only-a-ink)]',
    tier: 'Low',
  };
}

export function CheckWorkspaceView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const validationProfiles = useWorkbenchStore((s) => s.validationProfiles);
  const validationRulesByDatasetId = useWorkbenchStore((s) => s.validationRulesByDatasetId);
  const validationReportsByDatasetId = useWorkbenchStore((s) => s.validationReportsByDatasetId);
  const qualityWeights = useWorkbenchStore((s) => s.qualityWeights);
  const qualitySnapshotsByDatasetKey = useWorkbenchStore((s) => s.qualitySnapshotsByDatasetKey);

  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const resolveDatasetVersionForDataset = useWorkbenchStore((s) => s.resolveDatasetVersionForDataset);
  const setDatasetValidationRules = useWorkbenchStore((s) => s.setDatasetValidationRules);
  const saveValidationProfile = useWorkbenchStore((s) => s.saveValidationProfile);
  const importValidationProfileJson = useWorkbenchStore((s) => s.importValidationProfileJson);
  const runValidationCheck = useWorkbenchStore((s) => s.runValidationCheck);
  const cancelValidationCheck = useWorkbenchStore((s) => s.cancelValidationCheck);
  const openValidationSplitDataset = useWorkbenchStore((s) => s.openValidationSplitDataset);
  const setQualityWeights = useWorkbenchStore((s) => s.setQualityWeights);
  const captureQualitySnapshot = useWorkbenchStore((s) => s.captureQualitySnapshot);
  const saveWorkflowDefinition = useWorkbenchStore((s) => s.saveWorkflowDefinition);
  const setSelectedWorkflowId = useWorkbenchStore((s) => s.setSelectedWorkflowId);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const targetDataset = useMemo(
    () =>
      (activeDatasetId ? datasets[activeDatasetId] : undefined) ??
      loadedDatasets[0] ??
      null,
    [activeDatasetId, datasets, loadedDatasets],
  );

  const targetDatasetId = targetDataset?.meta.id ?? null;

  const [activeTab, setActiveTab] = useState<CheckTab>('rules');
  const [referenceDatasetId, setReferenceDatasetId] = useState<DatasetId | ''>('');
  const [passMode, setPassMode] = useState<'no-issues' | 'no-errors'>('no-issues');
  const [newRuleType, setNewRuleType] = useState<ValidationRuleType>('required');
  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressDetail, setProgressDetail] = useState('');

  const [saveProfileOpen, setSaveProfileOpen] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileDescDraft, setProfileDescDraft] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');

  const [baselineSnapId, setBaselineSnapId] = useState('');
  const [currentSnapId, setCurrentSnapId] = useState('');

  const profileImportRef = useRef<HTMLInputElement | null>(null);

  const columns = targetDataset?.meta.columns ?? [];
  const referenceDataset = referenceDatasetId ? datasets[referenceDatasetId] ?? null : null;
  const referenceColumns = referenceDataset?.meta.columns ?? [];

  const rules: ValidationRule[] = targetDatasetId
    ? (validationRulesByDatasetId[targetDatasetId] ?? [])
    : [];

  const report = targetDatasetId
    ? (validationReportsByDatasetId[targetDatasetId] ?? null)
    : null;

  const datasetVersion = useMemo(
    () => (targetDatasetId ? resolveDatasetVersionForDataset(targetDatasetId) : null),
    [targetDatasetId, resolveDatasetVersionForDataset, targetDataset],
  );

  const scorecard = useMemo(() => {
    if (!datasetVersion) return null;
    return computeDatasetQualityScorecard({
      dataset: datasetVersion,
      weights: qualityWeights,
      validationReport: report,
    });
  }, [datasetVersion, qualityWeights, report]);

  const datasetSnapshots = useMemo(() => {
    if (!targetDataset) return [];
    const key = targetDataset.meta.sourceFilename.toLowerCase();
    return qualitySnapshotsByDatasetKey[key] ?? [];
  }, [targetDataset, qualitySnapshotsByDatasetKey]);

  useEffect(() => {
    if (datasetSnapshots.length >= 2) {
      setBaselineSnapId(datasetSnapshots[0]!.id);
      setCurrentSnapId(datasetSnapshots[datasetSnapshots.length - 1]!.id);
    } else if (datasetSnapshots.length === 1) {
      setBaselineSnapId(datasetSnapshots[0]!.id);
      setCurrentSnapId(datasetSnapshots[0]!.id);
    } else {
      setBaselineSnapId('');
      setCurrentSnapId('');
    }
  }, [targetDatasetId, datasetSnapshots.length]);

  const driftComparison = useMemo(() => {
    if (datasetSnapshots.length < 2) return null;
    const prev = datasetSnapshots.find((s) => s.id === baselineSnapId) ?? datasetSnapshots[0]!;
    const cur =
      datasetSnapshots.find((s) => s.id === currentSnapId) ??
      datasetSnapshots[datasetSnapshots.length - 1]!;
    if (prev.id === cur.id) return null;
    return compareQualitySnapshots(prev, cur);
  }, [datasetSnapshots, baselineSnapId, currentSnapId]);

  const updateRules = (next: ValidationRule[]) => {
    if (!targetDatasetId) return;
    setDatasetValidationRules(targetDatasetId, next);
  };

  const handleAddRule = (ruleType: ValidationRuleType) => {
    if (!targetDatasetId || columns.length === 0) return;
    const col0 = columns[0]!.id;
    const col1 = columns[1]?.id ?? col0;
    const rule = createDefaultRule(ruleType, col0, col1);
    if (rule.type === 'expression') {
      const colName = columns[0]!.displayName;
      const numericCol = columns.find((c) => {
        const t = c.confirmedType ?? c.inferredType;
        return t === 'number' || t === 'currency' || t === 'integer';
      });
      rule.columnId = numericCol?.id ?? col0;
      rule.expression = numericCol
        ? `[${numericCol.displayName}] >= 0`
        : `[${colName}] != ""`;
    }
    updateRules([...rules, rule]);
  };

  const handleLoadStarterRules = () => {
    if (!targetDatasetId || columns.length === 0) return;
    const first = columns[0]!;
    const numericCol = columns.find((c) => {
      const t = c.confirmedType ?? c.inferredType;
      return t === 'number' || t === 'currency' || t === 'integer';
    });
    const emailCol = columns.find((c) =>
      c.displayName.toLowerCase().includes('email'),
    );
    const dateCol = columns.find((c) => {
      const t = c.confirmedType ?? c.inferredType;
      return t === 'date' || c.displayName.toLowerCase().includes('date');
    });

    const starters: ValidationRule[] = [
      {
        id: `rule_req_${Date.now()}`,
        name: `${first.displayName} required`,
        enabled: true,
        severity: 'error',
        type: 'required',
        columnId: first.id,
        treatWhitespaceAsEmpty: true,
      },
      {
        id: `rule_uniq_${Date.now() + 1}`,
        name: `${first.displayName} unique`,
        enabled: true,
        severity: 'warning',
        type: 'unique',
        columnIds: [first.id],
        ignoreBlanks: true,
        caseInsensitive: false,
      },
    ];
    if (numericCol) {
      starters.push({
        id: `rule_num_${Date.now() + 2}`,
        name: `${numericCol.displayName} non-negative`,
        enabled: true,
        severity: 'error',
        type: 'numeric-range',
        columnId: numericCol.id,
        min: 0,
        inclusiveMin: true,
        inclusiveMax: true,
        allowCurrency: true,
        ignoreBlanks: true,
      });
    }
    if (emailCol) {
      starters.push({
        id: `rule_email_${Date.now() + 3}`,
        name: `${emailCol.displayName} email format`,
        enabled: true,
        severity: 'warning',
        type: 'format-pack',
        columnId: emailCol.id,
        packId: 'email',
        params: { allowPlusAddressing: true },
        ignoreBlanks: true,
      });
    }
    if (dateCol) {
      starters.push({
        id: `rule_iso_${Date.now() + 4}`,
        name: `${dateCol.displayName} ISO date format`,
        enabled: true,
        severity: 'warning',
        type: 'format-pack',
        columnId: dateCol.id,
        packId: 'iso-date',
        params: { allowTimestamp: false },
        ignoreBlanks: true,
      });
    }
    updateRules(starters);
    toast('Loaded starter validation rules', { tone: 'success' });
  };

  const patchRule = (ruleId: string, updater: (r: ValidationRule) => ValidationRule) => {
    updateRules(rules.map((r) => (r.id === ruleId ? updater(r) : r)));
  };

  const handleRunValidation = async () => {
    if (!targetDatasetId) return;
    if (rules.filter((r) => r.enabled).length === 0) {
      toast('Add or enable at least one validation rule', { tone: 'info' });
      return;
    }
    setRunning(true);
    setProgressPct(5);
    setProgressDetail('Evaluating rules locally…');
    try {
      const selectedProfile = validationProfiles.find((p) => p.id === selectedProfileId);
      const rep = await runValidationCheck({
        datasetId: targetDatasetId,
        rules,
        referenceDatasetId: referenceDatasetId || undefined,
        passMode,
        profileId: selectedProfile?.id,
        profileName: selectedProfile?.name,
        onProgress: (ev) => {
          setProgressPct(ev.percent);
          if (ev.detail) setProgressDetail(ev.detail);
        },
      });
      toast('Check completed', {
        description: `${rep.passedRowCount.toLocaleString()} passed · ${rep.failedRowCount.toLocaleString()} failed · ${rep.totalIssueCount.toLocaleString()} issues logged to Inbox.`,
        tone: rep.errorCount > 0 ? 'info' : 'success',
      });
    } catch (err) {
      toast('Validation check stopped', {
        description: err instanceof Error ? err.message : 'Check cancelled or failed.',
        tone: 'error',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleSaveProfile = () => {
    if (!profileNameDraft.trim()) {
      toast('Enter a profile name', { tone: 'error' });
      return;
    }
    const now = Date.now();
    const profile: ValidationProfile = {
      schemaVersion: VALIDATION_PROFILE_SCHEMA_VERSION,
      id: `vp_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: profileNameDraft.trim(),
      description: profileDescDraft.trim(),
      createdAt: now,
      updatedAt: now,
      rules,
    };
    saveValidationProfile(profile);
    setSelectedProfileId(profile.id);
    setSaveProfileOpen(false);
    setProfileNameDraft('');
    setProfileDescDraft('');
    toast('Validation profile saved locally', { tone: 'success' });
  };

  const handleExportProfileJson = () => {
    const profile: ValidationProfile = {
      schemaVersion: VALIDATION_PROFILE_SCHEMA_VERSION,
      id: selectedProfileId || `vp_${Date.now()}`,
      name:
        validationProfiles.find((p) => p.id === selectedProfileId)?.name ||
        (targetDataset ? `${targetDataset.meta.sourceFilename} checks` : 'Validation profile'),
      description: 'Exported versioned validation profile (schema v1).',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      rules,
    };
    const json = serializeValidationProfileJson(profile);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'profile'}.alveil-validation.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Validation profile JSON exported', { tone: 'success' });
  };

  const handleImportProfileFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const profile = importValidationProfileJson(parsed);
      if (targetDatasetId) {
        updateRules(profile.rules);
      }
      setSelectedProfileId(profile.id);
      toast('Validation profile imported', {
        description: `Loaded "${profile.name}" (${profile.rules.length} rules).`,
        tone: 'success',
      });
    } catch (err) {
      toast('Could not import validation profile', {
        description: err instanceof Error ? err.message : 'Check JSON format.',
        tone: 'error',
      });
    }
  };

  const handleComposeIntoWorkflow = () => {
    if (!targetDataset || rules.length === 0) {
      toast('Add at least one validation rule before composing a workflow', { tone: 'info' });
      return;
    }
    const now = Date.now();
    const expectedColumns = targetDataset.meta.columns.map((c) => ({
      name: c.displayName,
      required: rules.some(
        (r) =>
          r.enabled &&
          ((r.type === 'unique' && r.columnIds.includes(c.id)) ||
            ('columnId' in r && r.columnId === c.id) ||
            (r.type === 'cross-field' && (r.leftColumnId === c.id || r.rightColumnId === c.id))),
      ),
      expectedType: c.confirmedType ?? c.inferredType,
    }));

    const hasRefRule = rules.some((r) => r.enabled && r.type === 'referential') && Boolean(referenceDatasetId);
    const inputSlots: WorkflowDefinition['inputSlots'] = [
      {
        slotId: 'dataset',
        label: `Primary table (${targetDataset.meta.sourceFilename})`,
        expectedColumns,
      },
      ...(hasRefRule && referenceDataset
        ? [
            {
              slotId: 'reference',
              label: `Reference lookup (${referenceDataset.meta.sourceFilename})`,
              expectedColumns: referenceDataset.meta.columns.map((c) => ({
                name: c.displayName,
                required: false,
                expectedType: c.confirmedType ?? c.inferredType,
              })),
            },
          ]
        : []),
    ];

    const wf: WorkflowDefinition = {
      schemaVersion: WORKFLOW_SCHEMA_VERSION,
      id: `wf_val_${now}`,
      name: `Check ${targetDataset.meta.sourceFilename}`,
      description: `Runs ${rules.filter((r) => r.enabled).length} validation rules locally and splits passed/failed rows.`,
      createdAt: now,
      updatedAt: now,
      inputSlots,
      steps: [
        {
          id: 'step_validate_1',
          operationId: 'validate.rules',
          label: `Validate ${rules.filter((r) => r.enabled).length} rule(s)`,
          inputs: {
            dataset: { kind: 'input-slot', slotId: 'dataset' },
            ...(hasRefRule ? { reference: { kind: 'input-slot', slotId: 'reference' } } : {}),
          },
          config: {
            passMode,
            rules,
            maxRecordedIssues: 50_000,
          },
          outputs: {
            passed: 'passed',
            failed: 'failed',
            report: 'report',
          },
        },
      ],
      driftThresholds: {
        maxRowCountDeltaPct: 25,
        flagAddedColumns: true,
        flagRemovedColumns: true,
        maxCategoryShiftPct: 15,
      },
      lastRun: undefined,
    };
    saveWorkflowDefinition(wf);
    setSelectedWorkflowId(wf.id);
    setActiveNav('workflows');
    toast('Composed validation workflow', {
      description: 'Saved in Workflows and ready to run on next month’s file.',
      tone: 'success',
    });
  };

  if (loadedDatasets.length === 0 || !targetDataset || !targetDatasetId) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <p className="text-label-subtle">Check & Data Quality</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Validate rules & measure quality
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            Verify required columns, uniqueness, format packs, cross-field constraints, and transparent column quality scores. Everything runs locally in browser RAM.
          </p>
        </div>

        <EmptyState
          title="Load a spreadsheet to run Check"
          description="Add a CSV, TSV, or XLSX file, or try the sample invoices and bank export pair."
          action={
            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => {
                  loadSampleData();
                  toast('Sample files loaded', { tone: 'success' });
                }}
              >
                Use sample data
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => setActiveNav('import')}
              >
                Add your files
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const nw = normalizeQualityWeights(qualityWeights);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Check & Data Quality</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Validation rules & scorecard
          </h1>
          <p className="mt-1.5 max-w-[64ch] text-[15px] text-[var(--ink-2)]">
            Test integrity rules, inspect transparent weighted quality scores, and track schema or distribution drift between versions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Segmented<CheckTab>
            ariaLabel="Check workspace tab"
            surface="dark"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { value: 'rules', label: `Rules (${rules.length})` },
              {
                value: 'scorecard',
                label: scorecard ? `Quality ${scorecard.overallScore.toFixed(0)}%` : 'Scorecard',
              },
            ]}
          />
          <Button
            variant="primary"
            size="md"
            shape="pill"
            leadingIcon={<Play className="h-4 w-4" />}
            disabled={running}
            onClick={() => void handleRunValidation()}
          >
            {running ? 'Checking…' : 'Run Check'}
          </Button>
        </div>
      </div>

      {/* Dataset & Execution Controls */}
      <Card radius="md" surface="subtle" padding="md">
        <div className="grid gap-3 md:grid-cols-3">
          <Select
            label="Target dataset"
            value={targetDatasetId}
            onChange={(e) => setActiveDatasetId(e.target.value as DatasetId)}
            options={loadedDatasets.map((d) => ({
              value: d.meta.id,
              label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
            }))}
          />
          <Select
            label="Reference dataset (for lookup rules)"
            value={referenceDatasetId}
            onChange={(e) => setReferenceDatasetId(e.target.value as DatasetId | '')}
            options={[
              { value: '', label: 'None selected' },
              ...loadedDatasets
                .filter((d) => d.meta.id !== targetDatasetId)
                .map((d) => ({
                  value: d.meta.id,
                  label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
                })),
            ]}
          />
          <Select
            label="Row pass threshold"
            value={passMode}
            onChange={(e) => setPassMode(e.target.value as 'no-issues' | 'no-errors')}
            options={[
              { value: 'no-issues', label: 'Strict (any issue fails row)' },
              { value: 'no-errors', label: 'Errors only fail row (allow warnings)' },
            ]}
          />
        </div>

        {running && (
          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--line)] pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-[var(--ink)]">{progressDetail}</span>
                <span className="font-mono text-[var(--ink-2)] tabular-nums">{progressPct}%</span>
              </div>
              <ProgressBar value={progressPct} />
            </div>
            <Button
              variant="quiet-danger"
              size="sm"
              onClick={() => cancelValidationCheck()}
            >
              Cancel
            </Button>
          </div>
        )}
      </Card>

      {/* TAB 1: VALIDATION RULES & PROFILES */}
      {activeTab === 'rules' && (
        <div className="space-y-5">
          {/* Validation Profiles & Workflow Composition */}
          <Card radius="md" surface="subtle" padding="md">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div className="grid gap-3 sm:grid-cols-2 flex-1">
                <Select
                  label="Load saved profile"
                  value={selectedProfileId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedProfileId(pid);
                    const found = validationProfiles.find((p) => p.id === pid);
                    if (found) {
                      updateRules(found.rules);
                      toast(`Loaded profile "${found.name}"`, { tone: 'success' });
                    }
                  }}
                  options={[
                    { value: '', label: `Saved profiles (${validationProfiles.length})…` },
                    ...validationProfiles.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.rules.length} rules)`,
                    })),
                  ]}
                />

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <Select
                      label="Add rule type"
                      value={newRuleType}
                      onChange={(e) => setNewRuleType(e.target.value as ValidationRuleType)}
                      options={RULE_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="md"
                    leadingIcon={<Plus className="h-4 w-4" />}
                    onClick={() => handleAddRule(newRuleType)}
                  >
                    Add rule
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={profileImportRef}
                  type="file"
                  accept=".json,application/json"
                  aria-label="Import validation profile JSON"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportProfileFile(file);
                    e.target.value = '';
                  }}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<Upload className="h-3.5 w-3.5" />}
                  onClick={() => profileImportRef.current?.click()}
                >
                  Import JSON
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={rules.length === 0}
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={handleExportProfileJson}
                >
                  Export JSON
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={rules.length === 0}
                  leadingIcon={<FileJson className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setProfileNameDraft(`${targetDataset.meta.sourceFilename} checks`);
                    setSaveProfileOpen(true);
                  }}
                >
                  Save profile
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={rules.length === 0}
                  leadingIcon={<WorkflowIcon className="h-3.5 w-3.5" />}
                  onClick={handleComposeIntoWorkflow}
                >
                  Compose into workflow
                </Button>
              </div>
            </div>
          </Card>

          {/* Rule List */}
          {rules.length === 0 ? (
            <EmptyState
              title="No validation rules configured for this table"
              description="Add individual rules above or auto-generate a starter set of required, unique, numeric, email, and ISO date rules based on detected column types."
              action={
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    size="md"
                    leadingIcon={<Sparkles className="h-4 w-4" />}
                    onClick={handleLoadStarterRules}
                  >
                    Load starter rules
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    leadingIcon={<Plus className="h-4 w-4" />}
                    onClick={() => handleAddRule('format-pack')}
                  >
                    Add format pack rule
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              {rules.map((rule, idx) => (
                <Card key={rule.id} radius="md" surface="subtle" padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <input
                        type="text"
                        aria-label={`Rule ${idx + 1} name`}
                        value={rule.name}
                        onChange={(e) =>
                          patchRule(rule.id, (r) => ({ ...r, name: e.target.value }))
                        }
                        className="min-h-[38px] min-w-[180px] flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px] font-medium text-[var(--ink)] outline-none focus:border-[var(--lime)]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <select
                        aria-label={`Rule ${idx + 1} severity`}
                        value={rule.severity}
                        onChange={(e) =>
                          patchRule(rule.id, (r) => ({
                            ...r,
                            severity: e.target.value as ValidationSeverity,
                          }))
                        }
                        className="min-h-[38px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--ink)]"
                      >
                        <option value="error">Error</option>
                        <option value="warning">Warning</option>
                        <option value="info">Info</option>
                      </select>

                      <Switch
                        surface="dark"
                        checked={rule.enabled}
                        onCheckedChange={(checked) =>
                          patchRule(rule.id, (r) => ({ ...r, enabled: checked }))
                        }
                        label={rule.enabled ? 'Enabled' : 'Paused'}
                      />

                      <button
                        type="button"
                        aria-label={`Delete rule ${rule.name}`}
                        onClick={() => updateRules(rules.filter((r) => r.id !== rule.id))}
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-[var(--ink-3)] hover:bg-[var(--surface)] hover:text-[var(--cat-only-a-ink)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Rule-specific configuration */}
                  <div className="grid gap-3 md:grid-cols-3">
                    {rule.type === 'unique' ? (
                      <div className="md:col-span-2 space-y-2">
                        <p className="text-[12px] font-medium text-[var(--ink-2)]">
                          Columns checked together for uniqueness
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {columns.map((c) => {
                            const selected = rule.columnIds.includes(c.id);
                            return (
                              <label
                                key={c.id}
                                className={[
                                  'inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[10px] border px-3 text-[13px]',
                                  selected
                                    ? 'border-[var(--lime)] bg-[var(--lime-soft)] text-[var(--ink)]'
                                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)]',
                                ].join(' ')}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => {
                                    const nextIds = selected
                                      ? rule.columnIds.filter((id) => id !== c.id)
                                      : [...rule.columnIds, c.id];
                                    patchRule(rule.id, (r) =>
                                      r.type === 'unique'
                                        ? {
                                            ...r,
                                            columnIds: nextIds.length > 0 ? nextIds : [c.id],
                                          }
                                        : r,
                                    );
                                  }}
                                  className="accent-[var(--lime)]"
                                />
                                <span>{c.displayName}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ) : rule.type === 'cross-field' ? (
                      <>
                        <Select
                          label="Left column"
                          value={rule.leftColumnId}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'cross-field'
                                ? { ...r, leftColumnId: e.target.value }
                                : r,
                            )
                          }
                          options={columns.map((c) => ({ value: c.id, label: c.displayName }))}
                        />
                        <Select
                          label="Condition"
                          value={rule.operator}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'cross-field'
                                ? { ...r, operator: e.target.value as typeof rule.operator }
                                : r,
                            )
                          }
                          options={[
                            { value: 'after-date', label: 'is after date (>)' },
                            { value: 'after-or-equal-date', label: 'is on or after date (>=)' },
                            { value: 'before-date', label: 'is before date (<)' },
                            { value: 'before-or-equal-date', label: 'is on or before date (<=)' },
                            { value: 'equals-date', label: 'equals date (=)' },
                            { value: '>', label: '> (numeric / text)' },
                            { value: '>=', label: '>= (numeric / text)' },
                            { value: '<', label: '< (numeric / text)' },
                            { value: '<=', label: '<= (numeric / text)' },
                            { value: '=', label: '= (exact)' },
                            { value: '!=', label: '!= (not equal)' },
                          ]}
                        />
                        <Select
                          label="Right column"
                          value={rule.rightColumnId}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'cross-field'
                                ? { ...r, rightColumnId: e.target.value }
                                : r,
                            )
                          }
                          options={columns.map((c) => ({ value: c.id, label: c.displayName }))}
                        />
                      </>
                    ) : (
                      <Select
                        label={rule.type === 'expression' ? 'Primary display column' : 'Target column'}
                        value={rule.columnId ?? ''}
                        onChange={(e) =>
                          patchRule(rule.id, (r) =>
                            'columnId' in r ? { ...r, columnId: e.target.value } : r,
                          )
                        }
                        options={columns.map((c) => ({ value: c.id, label: c.displayName }))}
                      />
                    )}

                    {/* Per-type parameter inputs */}
                    {rule.type === 'regex' && (
                      <>
                        <Input
                          label="Regex pattern"
                          value={rule.pattern}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'regex' ? { ...r, pattern: e.target.value } : r,
                            )
                          }
                        />
                        <Input
                          label="Flags (e.g. i)"
                          value={rule.flags}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'regex' ? { ...r, flags: e.target.value } : r,
                            )
                          }
                        />
                      </>
                    )}

                    {rule.type === 'numeric-range' && (
                      <>
                        <Input
                          label="Minimum"
                          type="number"
                          value={rule.min !== undefined ? String(rule.min) : ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'numeric-range'
                                ? {
                                    ...r,
                                    min: e.target.value === '' ? undefined : Number(e.target.value),
                                  }
                                : r,
                            )
                          }
                        />
                        <Input
                          label="Maximum"
                          type="number"
                          value={rule.max !== undefined ? String(rule.max) : ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'numeric-range'
                                ? {
                                    ...r,
                                    max: e.target.value === '' ? undefined : Number(e.target.value),
                                  }
                                : r,
                            )
                          }
                        />
                      </>
                    )}

                    {rule.type === 'text-length' && (
                      <>
                        <Input
                          label="Min characters"
                          type="number"
                          min={0}
                          value={rule.minLength !== undefined ? String(rule.minLength) : ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'text-length'
                                ? {
                                    ...r,
                                    minLength:
                                      e.target.value === ''
                                        ? undefined
                                        : Math.max(0, Number(e.target.value)),
                                  }
                                : r,
                            )
                          }
                        />
                        <Input
                          label="Max characters"
                          type="number"
                          min={0}
                          value={rule.maxLength !== undefined ? String(rule.maxLength) : ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'text-length'
                                ? {
                                    ...r,
                                    maxLength:
                                      e.target.value === ''
                                        ? undefined
                                        : Math.max(0, Number(e.target.value)),
                                  }
                                : r,
                            )
                          }
                        />
                      </>
                    )}

                    {rule.type === 'allowed-values' && (
                      <div className="md:col-span-2">
                        <Input
                          label="Allowed values (comma-separated)"
                          value={rule.values.join(', ')}
                          onChange={(e) => {
                            const vals = e.target.value
                              .split(',')
                              .map((v) => v.trim())
                              .filter((v) => v.length > 0);
                            patchRule(rule.id, (r) =>
                              r.type === 'allowed-values'
                                ? { ...r, values: vals.length > 0 ? vals : [''] }
                                : r,
                            );
                          }}
                        />
                      </div>
                    )}

                    {rule.type === 'date-range' && (
                      <>
                        <Input
                          label="Earliest date (YYYY-MM-DD)"
                          value={rule.minDate ?? ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'date-range'
                                ? { ...r, minDate: e.target.value || undefined }
                                : r,
                            )
                          }
                        />
                        <Input
                          label="Latest date (YYYY-MM-DD)"
                          value={rule.maxDate ?? ''}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'date-range'
                                ? { ...r, maxDate: e.target.value || undefined }
                                : r,
                            )
                          }
                        />
                      </>
                    )}

                    {rule.type === 'referential' && (
                      <>
                        <Select
                          label="Must exist in reference column"
                          value={rule.referenceColumnId}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'referential'
                                ? { ...r, referenceColumnId: e.target.value }
                                : r,
                            )
                          }
                          options={[
                            {
                              value: '',
                              label:
                                referenceColumns.length > 0
                                  ? 'Pick reference column…'
                                  : 'Select a Reference dataset above first',
                            },
                            ...referenceColumns.map((c) => ({
                              value: c.id,
                              label: c.displayName,
                            })),
                          ]}
                        />
                        <div className="flex items-end pb-1 text-[12px] text-[var(--ink-2)]">
                          <span>
                            Uses reference dataset selected at the top of Check.
                          </span>
                        </div>
                      </>
                    )}

                    {rule.type === 'expression' && (
                      <div className="md:col-span-2">
                        <Input
                          label="Formula expression (safe expression language)"
                          value={rule.expression}
                          onChange={(e) =>
                            patchRule(rule.id, (r) =>
                              r.type === 'expression' ? { ...r, expression: e.target.value } : r,
                            )
                          }
                          placeholder='e.g. [Amount] >= 0 && [Tax] <= [Amount]'
                        />
                      </div>
                    )}

                    {rule.type === 'format-pack' && (
                      <>
                        <Select
                          label="Format pack"
                          value={rule.packId}
                          onChange={(e) => {
                            const packId = e.target.value as FormatPackId;
                            const nextParams: Record<string, unknown> = {};
                            const spec = FORMAT_PACK_LIST.find((p) => p.id === packId);
                            for (const p of spec?.params ?? []) {
                              nextParams[p.key] = p.defaultValue;
                            }
                            patchRule(rule.id, (r) =>
                              r.type === 'format-pack'
                                ? { ...r, packId, params: nextParams }
                                : r,
                            );
                          }}
                          options={FORMAT_PACK_LIST.map((p) => ({
                            value: p.id,
                            label: `${p.label} · ${FORMAT_CHECK_DISCLAIMER}`,
                          }))}
                        />

                        {rule.packId === 'phone' && (
                          <Select
                            label="Explicit region code"
                            value={String(rule.params.region ?? 'US')}
                            onChange={(e) =>
                              patchRule(rule.id, (r) =>
                                r.type === 'format-pack'
                                  ? { ...r, params: { ...r.params, region: e.target.value } }
                                  : r,
                              )
                            }
                            options={PHONE_REGION_OPTIONS.map((o) => ({
                              value: o.value,
                              label: o.label,
                            }))}
                          />
                        )}

                        {rule.packId === 'eu-vat' && (
                          <Select
                            label="EU VAT country"
                            value={String(rule.params.country ?? 'AUTO')}
                            onChange={(e) =>
                              patchRule(rule.id, (r) =>
                                r.type === 'format-pack'
                                  ? { ...r, params: { ...r.params, country: e.target.value } }
                                  : r,
                              )
                            }
                            options={EU_VAT_COUNTRY_OPTIONS.map((o) => ({
                              value: o.value,
                              label: o.label,
                            }))}
                          />
                        )}

                        <div className="md:col-span-3 flex items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--ink-2)]">
                          <Info className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
                          <span>
                            <strong className="font-medium text-[var(--ink)]">
                              {FORMAT_PACK_LIST.find((p) => p.id === rule.packId)?.label}:
                            </strong>{' '}
                            {FORMAT_CHECK_DISCLAIMER} —{' '}
                            {FORMAT_PACK_LIST.find((p) => p.id === rule.packId)?.description}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* Validation Results Summary */}
          {report && (
            <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-label-subtle">Latest validation report</p>
                  <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)] tabular-nums">
                    {report.passedRowCount.toLocaleString()} passed ·{' '}
                    {report.failedRowCount.toLocaleString()} failed ·{' '}
                    {report.totalIssueCount.toLocaleString()} issues
                  </h2>
                  <p className="mt-0.5 text-[13px] text-[var(--ink-2)] tabular-nums">
                    Mode: {report.passMode} · Errors {report.errorCount} · Warnings {report.warningCount} · Info {report.infoCount} · {report.durationMs} ms
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openValidationSplitDataset(targetDatasetId, 'passed')}
                  >
                    Open Passed ({report.passedRowCount.toLocaleString()})
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openValidationSplitDataset(targetDatasetId, 'failed')}
                  >
                    Open Failed ({report.failedRowCount.toLocaleString()})
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openValidationSplitDataset(targetDatasetId, 'report')}
                  >
                    Open Report table
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    onClick={() => setActiveNav('issues')}
                  >
                    Review in Inbox
                  </Button>
                </div>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Validation failures preview"
                className="overflow-x-auto rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)]"
              >
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[12px] text-[var(--ink-3)]">
                      <th className="px-3.5 py-2.5 font-medium">Rule</th>
                      <th className="px-3.5 py-2.5 font-medium">Severity</th>
                      <th className="px-3.5 py-2.5 font-medium">Column(s)</th>
                      <th className="px-3.5 py-2.5 font-medium text-right">Evaluated</th>
                      <th className="px-3.5 py-2.5 font-medium text-right">Failed</th>
                      <th className="px-3.5 py-2.5 font-medium text-right">Pass Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.ruleSummaries.map((rs) => (
                      <tr key={rs.ruleId} className="border-b border-[var(--line)] last:border-b-0">
                        <td className="px-3.5 py-2.5 font-medium text-[var(--ink)]">{rs.ruleName}</td>
                        <td className="px-3.5 py-2.5 text-[var(--ink-2)]">{rs.severity}</td>
                        <td className="px-3.5 py-2.5 text-[var(--ink-2)]">{rs.columnLabel}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink-2)]">
                          {rs.evaluatedCount.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink)]">
                          {rs.failedCount.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink)]">
                          {rs.passRatePct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: DATA QUALITY SCORECARD & DRIFT */}
      {activeTab === 'scorecard' && scorecard && (
        <div className="space-y-6">
          {/* Top Scorecard Hero + Editable Weights Formula */}
          <div className="grid gap-4 lg:grid-cols-12">
            <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-7 space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <p className="text-label-subtle">Dataset quality score</p>
                  <div className="mt-1 flex items-baseline gap-3">
                    <span className="font-display text-[42px] font-semibold leading-none tracking-tight text-[var(--ink)] tabular-nums">
                      {scorecard.overallScore.toFixed(1)}%
                    </span>
                    <span className="text-[13px] text-[var(--ink-2)] tabular-nums">
                      {scorecard.rowCount.toLocaleString()} rows · {scorecard.columnCount} columns
                    </span>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveNav('reports')}
                >
                  Open in Report Centre
                </Button>
              </div>

              {/* Segmented Capsule Meters for Overall & Dimensions */}
              <div className="space-y-3">
                {(
                  [
                    {
                      label: 'Completeness',
                      value: scorecard.dimensionAverages.completeness,
                      weight: nw.completeness,
                    },
                    {
                      label: 'Uniqueness',
                      value: scorecard.dimensionAverages.uniqueness,
                      weight: nw.uniqueness,
                    },
                    {
                      label: 'Validity',
                      value: scorecard.dimensionAverages.validity,
                      weight: nw.validity,
                    },
                    {
                      label: 'Consistency',
                      value: scorecard.dimensionAverages.consistency,
                      weight: nw.consistency,
                    },
                  ] as const
                ).map((dim) => {
                  const filled = dim.value === 0 ? 0 : Math.max(1, Math.round((dim.value / 100) * 16));
                  return (
                    <div key={dim.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-[var(--ink)]">
                          {dim.label}{' '}
                          <span className="text-[var(--ink-3)] font-normal">
                            (weight {dim.weight.toFixed(2)})
                          </span>
                        </span>
                        <span className="font-mono text-[var(--ink)] tabular-nums">
                          {dim.value.toFixed(1)}%
                        </span>
                      </div>
                      <div
                        role="img"
                        aria-label={`${dim.label} ${dim.value.toFixed(1)}%`}
                        className="grid gap-1"
                        style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}
                      >
                        {Array.from({ length: 16 }).map((_, idx) => (
                          <span
                            key={idx}
                            className={[
                              'h-2.5 rounded-[var(--radius-pill)] border',
                              idx < filled
                                ? 'border-[var(--lime)] bg-[var(--lime)]'
                                : 'border-[var(--line)] bg-[var(--surface)]',
                            ].join(' ')}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Transparent Formula Box */}
              <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3.5 space-y-1">
                <p className="text-[12px] font-medium text-[var(--ink-2)]">
                  Formula (weights normalized automatically)
                </p>
                <p className="font-mono text-[12px] text-[var(--ink)] break-words">
                  {scorecard.formulaDisplay}
                </p>
                <p className="font-mono text-[12px] text-[var(--lime)] tabular-nums">
                  {scorecard.formulaNumericDisplay}
                </p>
              </div>
            </Card>

            {/* Editable Weights Card */}
            <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-label-subtle">Editable weights</p>
                  <h2 className="mt-1 font-display text-[19px] font-medium text-[var(--ink)]">
                    Adjust scorecard weights
                  </h2>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setQualityWeights(DEFAULT_QUALITY_WEIGHTS)}
                >
                  Reset
                </Button>
              </div>

              <div className="space-y-3">
                {(
                  [
                    ['completeness', 'Completeness (% non-blank)'],
                    ['uniqueness', 'Uniqueness (distinct / non-blank)'],
                    ['validity', 'Validity (rules or type fit)'],
                    ['consistency', 'Consistency (dominant pattern)'],
                  ] as [keyof QualityWeights, string][]
                ).map(([key, label]) => (
                  <div key={key} className="space-y-1">
                    <div className="flex items-center justify-between text-[13px]">
                      <label htmlFor={`weight-${key}`} className="text-[var(--ink)]">
                        {label}
                      </label>
                      <span className="font-mono text-[var(--ink-2)] tabular-nums">
                        {nw[key].toFixed(2)}
                      </span>
                    </div>
                    <input
                      id={`weight-${key}`}
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(qualityWeights[key] * 100)}
                      onChange={(e) => {
                        const val = Number(e.target.value) / 100;
                        setQualityWeights({
                          ...qualityWeights,
                          [key]: val,
                        });
                      }}
                      className="w-full accent-[var(--lime)] cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Column-by-Column Heat Grid */}
          <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-label-subtle">Column quality matrix</p>
                <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)]">
                  Column-by-column heat grid
                </h2>
              </div>
              <span className="text-[12px] text-[var(--ink-2)]">
                High (&gt;=90%) · Fair (70–89.9%) · Low (&lt;70%)
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Column quality breakdown"
              className="overflow-x-auto rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)]"
            >
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[12px] text-[var(--ink-3)]">
                    <th className="px-3.5 py-2.5 font-medium">Column</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Completeness</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Uniqueness</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Validity</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Consistency</th>
                    <th className="px-3.5 py-2.5 font-medium">Dominant pattern</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {scorecard.columns.map((col) => {
                    const comp = heatCellStyle(col.completeness);
                    const uniq = heatCellStyle(col.uniqueness);
                    const val = heatCellStyle(col.validity);
                    const cons = heatCellStyle(col.consistency);
                    const total = heatCellStyle(col.compositeScore);
                    return (
                      <tr key={col.columnId} className="border-b border-[var(--line)] last:border-b-0">
                        <td className="px-3.5 py-2.5">
                          <span className="font-medium text-[var(--ink)]">{col.columnName}</span>
                          <span className="ml-2 text-[11px] font-mono text-[var(--ink-3)]">
                            {col.columnType}
                          </span>
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono tabular-nums ${comp.bg} ${comp.ink}`}>
                          {col.completeness.toFixed(1)}% · {comp.tier}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono tabular-nums ${uniq.bg} ${uniq.ink}`}>
                          {col.uniqueness.toFixed(1)}% · {uniq.tier}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono tabular-nums ${val.bg} ${val.ink}`}>
                          <div>{col.validity.toFixed(1)}% · {val.tier}</div>
                          <div className="text-[10px] opacity-80">{col.validitySource}</div>
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono tabular-nums ${cons.bg} ${cons.ink}`}>
                          {col.consistency.toFixed(1)}% · {cons.tier}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[12px] text-[var(--ink-2)]">
                          {col.dominantPattern}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums ${total.bg} ${total.ink}`}>
                          {col.compositeScore.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Snapshot Drift Comparison */}
          <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-label-subtle">Profile snapshots & drift</p>
                <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)]">
                  Compare runs & schema/distribution drift
                </h2>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Camera className="h-3.5 w-3.5" />}
                onClick={() => {
                  const snap = captureQualitySnapshot(targetDatasetId);
                  if (snap) {
                    toast('Captured profile snapshot', { tone: 'success' });
                  }
                }}
              >
                Capture snapshot
              </Button>
            </div>

            {datasetSnapshots.length < 2 ? (
              <div className="rounded-[var(--radius-control)] border border-dashed border-[var(--line)] bg-[var(--surface)] p-4 text-[13px] text-[var(--ink-2)]">
                {datasetSnapshots.length} snapshot recorded for{' '}
                <span className="font-mono text-[var(--ink)]">{targetDataset.meta.sourceFilename}</span>.
                Capture another snapshot after cleaning or upload a new file with the same filename to inspect schema and distribution drift.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Baseline snapshot"
                    value={baselineSnapId}
                    onChange={(e) => setBaselineSnapId(e.target.value)}
                    options={datasetSnapshots.map((s, i) => ({
                      value: s.id,
                      label: `#${i + 1} · ${new Date(s.capturedAt).toLocaleString()} · ${s.overallScore.toFixed(1)}% (${s.rowCount} rows)`,
                    }))}
                  />
                  <Select
                    label="Comparison snapshot"
                    value={currentSnapId}
                    onChange={(e) => setCurrentSnapId(e.target.value)}
                    options={datasetSnapshots.map((s, i) => ({
                      value: s.id,
                      label: `#${i + 1} · ${new Date(s.capturedAt).toLocaleString()} · ${s.overallScore.toFixed(1)}% (${s.rowCount} rows)`,
                    }))}
                  />
                </div>

                {driftComparison && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-4 text-[13px] text-[var(--ink-2)] tabular-nums">
                      <span>
                        Score delta:{' '}
                        <strong className="font-mono text-[var(--ink)]">
                          {driftComparison.scoreDelta >= 0 ? '+' : ''}
                          {driftComparison.scoreDelta.toFixed(1)} pts
                        </strong>
                      </span>
                      <span>
                        Row delta:{' '}
                        <strong className="font-mono text-[var(--ink)]">
                          {driftComparison.rowCountDelta >= 0 ? '+' : ''}
                          {driftComparison.rowCountDelta.toLocaleString()} rows
                        </strong>
                      </span>
                    </div>

                    {driftComparison.items.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] text-[var(--cat-match-ink)]">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>No schema drift or major distribution shifts detected between selected snapshots.</span>
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {driftComparison.items.map((item, idx) => (
                          <li
                            key={`${item.kind}-${idx}`}
                            className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px]"
                          >
                            <AlertTriangle
                              className={[
                                'mt-0.5 h-4 w-4 shrink-0',
                                item.severity === 'warning'
                                  ? 'text-[var(--cat-differs-ink)]'
                                  : 'text-[var(--ink-2)]',
                              ].join(' ')}
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--ink)]">{item.message}</p>
                              <p className="text-[12px] text-[var(--ink-2)]">{item.detail}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Save Validation Profile Modal */}
      <Modal
        open={saveProfileOpen}
        onClose={() => setSaveProfileOpen(false)}
        title="Save validation profile"
        description="Profiles store rules as versioned JSON locally in this browser—no spreadsheet data is included."
      >
        <div className="space-y-4">
          <Input
            label="Profile name"
            value={profileNameDraft}
            onChange={(e) => setProfileNameDraft(e.target.value)}
            placeholder="e.g. Monthly AP Invoices Ruleset"
          />
          <Input
            label="Description (optional)"
            value={profileDescDraft}
            onChange={(e) => setProfileDescDraft(e.target.value)}
            placeholder="Required invoice fields, tax IDs, and amount bounds"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="md" onClick={() => setSaveProfileOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={handleSaveProfile}>
              Save profile
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
