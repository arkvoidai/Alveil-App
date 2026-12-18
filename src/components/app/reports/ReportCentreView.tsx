import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  AUDIT_PACK_STATEMENT,
  type AuditPackExecutionMode,
  type AuditPackInputFileSpec,
  type AuditPackVerificationReport,
} from '../../../core/audit/auditPack';
import { computeDatasetQualityScorecard } from '../../../core/quality/scorecard';
import { compareQualitySnapshots } from '../../../core/quality/snapshot';
import type { DatasetVersion } from '../../../core/model/DatasetVersion';
import { buildWorkflowFromLedger } from '../../../core/workflows/ledgerExtractor';
import { loadDefaultPdfFontBytes } from '../../../engine/export/pdfSummary';
import {
  buildChangeReportOnReconcileMatch,
  buildReportSheetsAndPreview,
  getDefaultSectionsForTemplate,
  safeCellDisplay,
  type ReportTemplateId,
} from '../../../engine/export/reportCentre';
import type { DatasetId } from '../../../engine/types';
import { trackTelemetryEvent } from '../../../analytics/telemetry';
import { useAccountStore } from '../../../store/accountStore';
import {
  getPlatformExecutor,
  useWorkbenchStore,
} from '../../../store/workbenchStore';
import { serializeDatasetVersion } from '../../../workers/coreSerialization';
import { workerManager } from '../../../workers/workerManager';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  ProgressBar,
  Segmented,
  Select,
  toast,
} from '../../ui';

type ReportCentreMode = 'export' | 'verify';

const TEMPLATE_OPTIONS: ReadonlyArray<{
  value: ReportTemplateId;
  label: string;
}> = [
  { value: 'data-quality', label: 'Data quality report' },
  { value: 'reconciliation', label: 'Reconciliation report' },
  { value: 'change-report', label: 'Change report (version diff)' },
  { value: 'workflow-run', label: 'Workflow run report' },
];

function triggerBinaryDownload(bytes: Uint8Array, filename: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const BAR_TONE_CLASS = {
  lime: 'bg-[var(--lime)]',
  teal: 'bg-[var(--cat-only-b-on-dark)]',
  amber: 'bg-[var(--cat-only-a-on-dark)]',
  coral: 'bg-[var(--cat-differs-on-dark)]',
  slate: 'bg-[var(--ink-3)]',
} as const;

export function ReportCentreView() {
  const workspaceName = useWorkbenchStore((s) => s.workspaceName);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const compareRuns = useWorkbenchStore((s) => s.compareRuns);
  const activeCompareRunId = useWorkbenchStore((s) => s.activeCompareRunId);
  const reviewAnnotationsByRunId = useWorkbenchStore((s) => s.reviewAnnotationsByRunId);
  const reconciliationOutputVersionsByRunId = useWorkbenchStore(
    (s) => s.reconciliationOutputVersionsByRunId,
  );
  const validationReportsByDatasetId = useWorkbenchStore(
    (s) => s.validationReportsByDatasetId,
  );
  const validationSplitVersionsByDatasetId = useWorkbenchStore(
    (s) => s.validationSplitVersionsByDatasetId,
  );
  const lastValidationConfigByDatasetId = useWorkbenchStore(
    (s) => s.lastValidationConfigByDatasetId,
  );
  const qualityWeights = useWorkbenchStore((s) => s.qualityWeights);
  const qualitySnapshotsByDatasetKey = useWorkbenchStore(
    (s) => s.qualitySnapshotsByDatasetKey,
  );
  const savedWorkflows = useWorkbenchStore((s) => s.savedWorkflows);
  const lastWorkflowRunInfo = useWorkbenchStore((s) => s.lastWorkflowRunInfo);
  const issues = useWorkbenchStore((s) => s.issues);
  const rawInputFilesByDatasetId = useWorkbenchStore((s) => s.rawInputFilesByDatasetId);
  const ledgerTick = useWorkbenchStore((s) => s.ledgerTick);
  const resolveDatasetVersionForDataset = useWorkbenchStore(
    (s) => s.resolveDatasetVersionForDataset,
  );
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);

  const loadedDatasets = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const [mode, setMode] = useState<ReportCentreMode>('export');
  const [templateId, setTemplateId] = useState<ReportTemplateId>('data-quality');
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [selectedCompareId, setSelectedCompareId] = useState<string>('');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [changePrevVersionId, setChangePrevVersionId] = useState<string>('');
  const [changeCurVersionId, setChangeCurVersionId] = useState<string>('');
  const [changeKeyColumn, setChangeKeyColumn] = useState<string>('');

  const [sectionStateByTemplate, setSectionStateByTemplate] = useState<
    Record<ReportTemplateId, Record<string, boolean>>
  >(() => ({
    reconciliation: Object.fromEntries(
      getDefaultSectionsForTemplate('reconciliation').map((s) => [s.id, s.included]),
    ),
    'data-quality': Object.fromEntries(
      getDefaultSectionsForTemplate('data-quality').map((s) => [s.id, s.included]),
    ),
    'change-report': Object.fromEntries(
      getDefaultSectionsForTemplate('change-report').map((s) => [s.id, s.included]),
    ),
    'workflow-run': Object.fromEntries(
      getDefaultSectionsForTemplate('workflow-run').map((s) => [s.id, s.included]),
    ),
  }));

  const [customFilename, setCustomFilename] = useState('alveil-report');
  const [activeSheetTab, setActiveSheetTab] = useState(0);

  // Worker job state
  const [busy, setBusy] = useState(false);
  const [jobPercent, setJobPercent] = useState(0);
  const [jobDetail, setJobDetail] = useState('');

  // Audit Pack Verification state
  const [packFile, setPackFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [verificationReport, setVerificationReport] =
    useState<AuditPackVerificationReport | null>(null);

  const effectiveDatasetId = (
    selectedDatasetId && datasets[selectedDatasetId as DatasetId]
      ? selectedDatasetId
      : activeDatasetId ?? loadedDatasets[0]?.meta.id ?? ''
  ) as DatasetId | '';

  const effectiveCompareRun = useMemo(() => {
    if (compareRuns.length === 0) return null;
    if (selectedCompareId) {
      return compareRuns.find((r) => r.id === selectedCompareId) ?? compareRuns[0]!;
    }
    return (
      compareRuns.find((r) => r.id === activeCompareRunId) ?? compareRuns[0]!
    );
  }, [activeCompareRunId, compareRuns, selectedCompareId]);

  const effectiveWorkflow = useMemo(() => {
    if (savedWorkflows.length === 0) return null;
    if (selectedWorkflowId) {
      return savedWorkflows.find((w) => w.id === selectedWorkflowId) ?? savedWorkflows[0]!;
    }
    return savedWorkflows[0]!;
  }, [savedWorkflows, selectedWorkflowId]);

  // All registered DatasetVersions (for Change Report across two versions of same dataset or two tables)
  const allVersions = useMemo(() => {
    void ledgerTick;
    return getPlatformExecutor().versions.list();
  }, [ledgerTick]);

  const resolvedChangePrev = useMemo(() => {
    if (changePrevVersionId) {
      const ver = allVersions.find((v) => v.id === changePrevVersionId);
      if (ver) return ver;
    }
    if (loadedDatasets.length >= 2) {
      return resolveDatasetVersionForDataset(loadedDatasets[0]!.meta.id);
    }
    return allVersions[0] ?? null;
  }, [allVersions, changePrevVersionId, loadedDatasets, resolveDatasetVersionForDataset]);

  const resolvedChangeCur = useMemo(() => {
    if (changeCurVersionId) {
      const ver = allVersions.find((v) => v.id === changeCurVersionId);
      if (ver) return ver;
    }
    if (loadedDatasets.length >= 2) {
      return resolveDatasetVersionForDataset(loadedDatasets[1]!.meta.id);
    }
    return allVersions[allVersions.length - 1] ?? null;
  }, [allVersions, changeCurVersionId, loadedDatasets, resolveDatasetVersionForDataset]);

  const { previewModel, specs, buildError } = useMemo(() => {
    void ledgerTick;
    const exec = getPlatformExecutor();
    const chainHead = exec.ledger.getChainHead();
    const entryCount = exec.ledger.getActiveBranchRuns().length;

    const ds = effectiveDatasetId ? datasets[effectiveDatasetId] : undefined;
    const dsVer = effectiveDatasetId
      ? resolveDatasetVersionForDataset(effectiveDatasetId)
      : null;
    const valReport = effectiveDatasetId
      ? validationReportsByDatasetId[effectiveDatasetId] ?? null
      : null;

    const scorecard = dsVer
      ? computeDatasetQualityScorecard({
          dataset: dsVer,
          weights: qualityWeights,
          validationReport: valReport,
        })
      : null;

    const dsKey = ds?.meta.sourceFilename.toLowerCase();
    const snaps = dsKey ? qualitySnapshotsByDatasetKey[dsKey] ?? [] : [];
    const qualityDrift =
      snaps.length >= 2
        ? compareQualitySnapshots(snaps[snaps.length - 2]!, snaps[snaps.length - 1]!)
        : null;

    const inputFileHashes = Object.values(rawInputFilesByDatasetId).map((spec) => ({
      filename: spec.filename,
      sha256: spec.sha256,
    }));

    const changeReportData =
      templateId === 'change-report' && resolvedChangePrev && resolvedChangeCur
        ? (() => {
            try {
              return buildChangeReportOnReconcileMatch({
                previousVersion: resolvedChangePrev,
                currentVersion: resolvedChangeCur,
                keyColumnName: changeKeyColumn || undefined,
              });
            } catch {
              return null;
            }
          })()
        : null;

    const wfOutVer =
      lastWorkflowRunInfo?.workflowId === effectiveWorkflow?.id &&
      lastWorkflowRunInfo?.outputDatasetId
        ? resolveDatasetVersionForDataset(lastWorkflowRunInfo.outputDatasetId as DatasetId)
        : null;

    try {
      const built = buildReportSheetsAndPreview({
        templateId,
        filename: `${customFilename.trim() || `alveil-${templateId}`}.xlsx`,
        sections: sectionStateByTemplate[templateId],
        workspaceName,
        compareRun: effectiveCompareRun,
        annotations: effectiveCompareRun
          ? reviewAnnotationsByRunId[effectiveCompareRun.id] ?? {}
          : {},
        issues,
        activeDatasetVersion: dsVer,
        scorecard,
        validationReport: valReport,
        qualityDrift,
        changeReport: changeReportData,
        changePreviousVersion: resolvedChangePrev,
        changeCurrentVersion: resolvedChangeCur,
        workflow: effectiveWorkflow,
        workflowDrift:
          lastWorkflowRunInfo &&
          effectiveWorkflow &&
          lastWorkflowRunInfo.workflowId === effectiveWorkflow.id
            ? lastWorkflowRunInfo.driftReport
            : null,
        workflowOutputVersion: wfOutVer,
        ledgerChainHead: chainHead,
        ledgerEntryCount: entryCount,
        inputFileHashes,
      });
      return { previewModel: built.preview, specs: built.specs, buildError: null };
    } catch (err) {
      return {
        previewModel: null,
        specs: null,
        buildError: err instanceof Error ? err.message : 'Unable to build preview.',
      };
    }
  }, [
    changeKeyColumn,
    customFilename,
    datasets,
    effectiveCompareRun,
    effectiveDatasetId,
    effectiveWorkflow,
    issues,
    lastWorkflowRunInfo,
    ledgerTick,
    qualitySnapshotsByDatasetKey,
    qualityWeights,
    rawInputFilesByDatasetId,
    resolvedChangeCur,
    resolvedChangePrev,
    resolveDatasetVersionForDataset,
    reviewAnnotationsByRunId,
    sectionStateByTemplate,
    templateId,
    validationReportsByDatasetId,
    workspaceName,
  ]);

  const sectionsList = useMemo(
    () =>
      getDefaultSectionsForTemplate(templateId).map((s) => ({
        ...s,
        included: sectionStateByTemplate[templateId]?.[s.id] ?? s.included,
      })),
    [sectionStateByTemplate, templateId],
  );

  const handleToggleSection = (secId: string) => {
    setSectionStateByTemplate((prev) => ({
      ...prev,
      [templateId]: {
        ...(prev[templateId] ?? {}),
        [secId]: !(prev[templateId]?.[secId] ?? true),
      },
    }));
  };

  const handleExportXlsx = async () => {
    if (!specs || !previewModel) return;
    setBusy(true);
    setJobPercent(10);
    setJobDetail('Starting Excel export worker…');
    try {
      const baseName = customFilename.trim() || `alveil-${templateId}`;
      const res = await workerManager.runReportXlsxExport(
        {
          filename: baseName.endsWith('.xlsx') ? baseName : `${baseName}.xlsx`,
          specs,
        },
        (p) => {
          setJobPercent(p.percent);
          setJobDetail(p.detail);
        },
      );
      triggerBinaryDownload(res.bytes, res.filename, res.mimeType);
      void trackTelemetryEvent('report_exported', { reportKind: 'xlsx' });
      toast('Excel report exported', { description: res.filename, tone: 'success' });
    } catch (err) {
      toast('Excel export stopped', {
        description: err instanceof Error ? err.message : 'Cancelled or failed.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (!previewModel) return;
    const allowed = useAccountStore.getState().requireFeature({
      feature: 'pdfReports',
      blockedAction: 'Export one-page PDF summary',
      reason:
        'Executive Unicode PDF summaries with embedded fonts, hatched outcome bars, and SHA-256 configuration hashes unlock on Pro and Team plans (or during a free 14-day Pro trial).',
      requiredPlan: 'pro',
    });
    if (!allowed) return;

    setBusy(true);
    setJobPercent(15);
    setJobDetail('Loading Unicode font subset & rendering PDF…');
    try {
      const fonts = await loadDefaultPdfFontBytes();
      const baseName = customFilename.trim() || `alveil-${templateId}`;
      const res = await workerManager.runReportPdfExport(
        {
          filename: baseName.endsWith('.pdf') ? baseName : `${baseName}.pdf`,
          payload: previewModel.pdfPayload,
          fonts: fonts ?? undefined,
        },
        (p) => {
          setJobPercent(p.percent);
          setJobDetail(p.detail);
        },
      );
      triggerBinaryDownload(res.bytes, res.filename, res.mimeType);
      void trackTelemetryEvent('report_exported', { reportKind: 'pdf' });
      toast('One-page PDF exported', { description: res.filename, tone: 'success' });
    } catch (err) {
      toast('PDF export stopped', {
        description: err instanceof Error ? err.message : 'Cancelled or failed.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportAuditPack = async () => {
    if (!specs || !previewModel) return;
    const allowed = useAccountStore.getState().requireFeature({
      feature: 'auditPack',
      blockedAction: 'Export Audit Pack (.zip)',
      reason:
        'Cryptographic Audit Pack archives bundling manifest.json, report.xlsx, summary.pdf, issues.csv, and review-notes.csv unlock on Pro and Team plans (or during a free 14-day Pro trial).',
      requiredPlan: 'pro',
    });
    if (!allowed) return;

    setBusy(true);
    setJobPercent(10);
    setJobDetail('Preparing audit pack manifest & cryptographic hashes…');
    try {
      const fonts = await loadDefaultPdfFontBytes();
      const exec = getPlatformExecutor();

      let executionMode: AuditPackExecutionMode = 'dataset';
      let workflowDef = null as import('../../../core/workflows/types').WorkflowDefinition | null;
      let validationCfg: Record<string, unknown> | null = null;
      let reconciliationCfg: Record<string, unknown> | null = null;
      const inputFiles: AuditPackInputFileSpec[] = [];
      const outputVersions: { slot: string; version: DatasetVersion }[] = [];

      if (templateId === 'reconciliation' && effectiveCompareRun) {
        executionMode = 'reconciliation';
        reconciliationCfg = effectiveCompareRun.config as unknown as Record<string, unknown>;
        const leftId = effectiveCompareRun.config.leftDataset.datasetId;
        const rightId = effectiveCompareRun.config.rightDataset.datasetId;
        if (rawInputFilesByDatasetId[leftId]) {
          inputFiles.push({ ...rawInputFilesByDatasetId[leftId]!, slotId: 'left' });
        }
        if (rawInputFilesByDatasetId[rightId]) {
          inputFiles.push({ ...rawInputFilesByDatasetId[rightId]!, slotId: 'right' });
        }
        const verMap = reconciliationOutputVersionsByRunId[effectiveCompareRun.id] ?? {};
        for (const [slot, verId] of Object.entries(verMap)) {
          const ver = exec.versions.get(verId);
          if (ver) outputVersions.push({ slot, version: ver });
        }
      } else if (templateId === 'workflow-run' && effectiveWorkflow) {
        executionMode = 'workflow';
        workflowDef = effectiveWorkflow;
        effectiveWorkflow.inputSlots.forEach((slot, idx) => {
          const dsId = datasetOrder[idx];
          if (dsId && rawInputFilesByDatasetId[dsId]) {
            inputFiles.push({
              ...rawInputFilesByDatasetId[dsId]!,
              slotId: slot.slotId,
            });
          }
        });
        if (
          lastWorkflowRunInfo?.workflowId === effectiveWorkflow.id &&
          lastWorkflowRunInfo.outputDatasetId
        ) {
          const ver = resolveDatasetVersionForDataset(
            lastWorkflowRunInfo.outputDatasetId as DatasetId,
          );
          if (ver) outputVersions.push({ slot: 'dataset', version: ver });
        }
      } else if (effectiveDatasetId) {
        const valCfg = lastValidationConfigByDatasetId[effectiveDatasetId];
        const splits = validationSplitVersionsByDatasetId[effectiveDatasetId];
        const rawSpec = rawInputFilesByDatasetId[effectiveDatasetId];
        const dsVer = resolveDatasetVersionForDataset(effectiveDatasetId);
        const isUnmodifiedRoot =
          dsVer && dsVer.id === useWorkbenchStore.getState().rootVersionIdByDatasetId[effectiveDatasetId];

        if (valCfg && splits) {
          executionMode = 'validation';
          validationCfg = valCfg;
          if (rawSpec) {
            inputFiles.push({ ...rawSpec, slotId: 'dataset' });
          }
          // If the user applied an automated Fix before/after running Check, extract linear workflow if present
          const extracted = (() => {
            try {
              const runs = exec.ledger.getActiveBranchRuns();
              if (runs.some((r) => r.operationId.startsWith('prepare.') || r.operationId.startsWith('transform.'))) {
                return buildWorkflowFromLedger({
                  ledger: exec.ledger,
                  versions: exec.versions,
                  name: 'Audit workflow',
                }).workflow;
              }
              return null;
            } catch {
              return null;
            }
          })();
          if (extracted && !isUnmodifiedRoot) {
            workflowDef = extracted;
            executionMode = 'workflow';
          }
          for (const [slot, vId] of [
            ['passed', splits.passedVersionId],
            ['failed', splits.failedVersionId],
            ['report', splits.reportVersionId],
          ] as const) {
            const v = vId ? exec.versions.get(vId) : undefined;
            if (v) outputVersions.push({ slot, version: v });
          }
        } else {
          executionMode = 'dataset';
          if (rawSpec) {
            inputFiles.push({ ...rawSpec, slotId: 'dataset' });
          }
          if (dsVer) {
            outputVersions.push({ slot: 'dataset', version: dsVer });
          }
        }
      }

      const baseName = customFilename.trim() || `alveil-${templateId}-audit-pack`;
      const res = await workerManager.runAuditPackExport(
        {
          filename: baseName.endsWith('.zip') ? baseName : `${baseName}.zip`,
          specs,
          pdfPayload: previewModel.pdfPayload,
          fonts: fonts ?? undefined,
          workspaceName,
          executionMode,
          workflowDefinition: workflowDef,
          validationConfig: validationCfg,
          reconciliationConfig: reconciliationCfg,
          inputFiles,
          outputVersions: outputVersions.map((ov) => ({
            slot: ov.slot,
            version: serializeDatasetVersion(ov.version),
          })),
          ledger: exec.ledger.exportJson(),
          issues,
        },
        (p) => {
          setJobPercent(p.percent);
          setJobDetail(p.detail);
        },
      );
      triggerBinaryDownload(res.bytes, res.filename, res.mimeType);
      void trackTelemetryEvent('report_exported', { reportKind: 'audit_pack' });
      toast('Audit pack exported', { description: res.filename, tone: 'success' });
    } catch (err) {
      toast('Audit pack export stopped', {
        description: err instanceof Error ? err.message : 'Cancelled or failed.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunVerification = async () => {
    if (!packFile) {
      toast('Select an audit-pack.zip archive first', { tone: 'error' });
      return;
    }
    setBusy(true);
    setJobPercent(20);
    setJobDetail('Reading zip archive & supplied source files…');
    try {
      const packZipBytes = new Uint8Array(await packFile.arrayBuffer());
      const suppliedFiles = await Promise.all(
        sourceFiles.map(async (f) => ({
          filename: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        })),
      );

      const report = await workerManager.runAuditPackVerify(
        { packZipBytes, suppliedFiles },
        (p) => {
          setJobPercent(p.percent);
          setJobDetail(p.detail);
        },
      );
      setVerificationReport(report);
      toast(
        report.overallStatus === 'PASS'
          ? 'Audit pack verified: PASS'
          : 'Audit pack verification failed',
        {
          description: `${report.passedCount} passed · ${report.failedCount} failed`,
          tone: report.overallStatus === 'PASS' ? 'success' : 'error',
        },
      );
    } catch (err) {
      toast('Could not verify audit pack', {
        description: err instanceof Error ? err.message : 'Verification error.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const activePreviewSheet =
    previewModel?.sheets[activeSheetTab] ?? previewModel?.sheets[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Report centre & audit packs</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Generate defensible reports and verify reproducibility
          </h1>
          <p className="mt-1.5 max-w-[68ch] text-[15px] text-[var(--ink-2)]">
            Preview spreadsheets, one-page Unicode PDF summaries, and cryptographic audit packs in browser memory — then verify any archive locally against original input bytes.
          </p>
        </div>

        <Segmented<ReportCentreMode>
          ariaLabel="Report centre mode"
          surface="dark"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'export', label: 'Build & export' },
            { value: 'verify', label: 'Verify audit pack' },
          ]}
        />
      </div>

      {/* Progress / Cancel Banner while worker runs */}
      {busy && (
        <Card radius="md" surface="subtle" padding="md" className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[var(--ink)]">
              {jobDetail}
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[12px] text-[var(--ink-2)] tabular-nums">
                {jobPercent}%
              </span>
              <Button
                variant="quiet-danger"
                size="sm"
                onClick={() => workerManager.cancelReportWorkerJob()}
              >
                Cancel
              </Button>
            </div>
          </div>
          <ProgressBar value={jobPercent} />
        </Card>
      )}

      {mode === 'export' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Configurator */}
          <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-5 space-y-4">
            <Select
              label="Report template"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value as ReportTemplateId);
                setActiveSheetTab(0);
              }}
              options={[...TEMPLATE_OPTIONS]}
            />

            {templateId === 'data-quality' && (
              <Select
                label="Dataset"
                value={effectiveDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                options={[
                  { value: '', label: 'Select dataset…' },
                  ...loadedDatasets.map((d) => ({
                    value: d.meta.id,
                    label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
                  })),
                ]}
              />
            )}

            {templateId === 'reconciliation' && (
              <Select
                label="Comparison run"
                value={effectiveCompareRun?.id ?? ''}
                onChange={(e) => setSelectedCompareId(e.target.value)}
                options={
                  compareRuns.length > 0
                    ? compareRuns.map((r) => ({
                        value: r.id,
                        label: `${r.config.leftDataset.filename} vs ${r.config.rightDataset.filename}`,
                      }))
                    : [{ value: '', label: 'No comparison runs yet' }]
                }
              />
            )}

            {templateId === 'change-report' && (
              <div className="space-y-3">
                <Select
                  label="Baseline version (File A)"
                  value={resolvedChangePrev?.id ?? ''}
                  onChange={(e) => setChangePrevVersionId(e.target.value)}
                  options={
                    allVersions.length > 0
                      ? allVersions.map((v) => ({
                          value: v.id,
                          label: `${v.label} (${v.rowCount.toLocaleString()} rows)`,
                        }))
                      : [{ value: '', label: 'No versions in workspace' }]
                  }
                />
                <Select
                  label="Updated version (File B)"
                  value={resolvedChangeCur?.id ?? ''}
                  onChange={(e) => setChangeCurVersionId(e.target.value)}
                  options={
                    allVersions.length > 0
                      ? allVersions.map((v) => ({
                          value: v.id,
                          label: `${v.label} (${v.rowCount.toLocaleString()} rows)`,
                        }))
                      : [{ value: '', label: 'No versions in workspace' }]
                  }
                />
                <Select
                  label="Key column"
                  value={changeKeyColumn}
                  onChange={(e) => setChangeKeyColumn(e.target.value)}
                  options={[
                    { value: '', label: 'First shared column (auto)' },
                    ...(resolvedChangePrev?.schema ?? []).map((c) => ({
                      value: c.displayName,
                      label: c.displayName,
                    })),
                  ]}
                />
              </div>
            )}

            {templateId === 'workflow-run' && (
              <Select
                label="Saved workflow"
                value={effectiveWorkflow?.id ?? ''}
                onChange={(e) => setSelectedWorkflowId(e.target.value)}
                options={
                  savedWorkflows.length > 0
                    ? savedWorkflows.map((w) => ({
                        value: w.id,
                        label: `${w.name} (${w.steps.length} steps)`,
                      }))
                    : [{ value: '', label: 'No saved workflows yet' }]
                }
              />
            )}

            <Input
              label="Base filename"
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="alveil-audit-report"
              hint="Extensions (.xlsx, .pdf, .zip) are added automatically."
            />

            {/* Include / Exclude Sections */}
            <div className="space-y-2 border-t border-[var(--line)] pt-3">
              <p className="text-label-subtle">Included sections</p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {sectionsList.map((sec) => (
                  <label
                    key={sec.id}
                    className="flex min-h-[36px] items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[12px] text-[var(--ink)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={sec.included}
                      onChange={() => handleToggleSection(sec.id)}
                      className="h-4 w-4 accent-[var(--lime)]"
                    />
                    <span className="truncate">{sec.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Export Triggers */}
            <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  variant="secondary"
                  size="md"
                  disabled={!previewModel || busy}
                  leadingIcon={<FileSpreadsheet className="h-4 w-4" />}
                  onClick={() => void handleExportXlsx()}
                >
                  Export Excel (.xlsx)
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  disabled={!previewModel || busy}
                  leadingIcon={<FileText className="h-4 w-4" />}
                  onClick={() => void handleExportPdf()}
                >
                  Export PDF summary
                </Button>
              </div>
              <Button
                variant="primary"
                size="lg"
                shape="pill"
                className="w-full"
                disabled={!previewModel || busy}
                leadingIcon={<FolderArchive className="h-4 w-4" />}
                onClick={() => void handleExportAuditPack()}
              >
                Export audit pack (.zip)
              </Button>
              <p className="text-[11px] leading-relaxed text-[var(--ink-3)]">
                {AUDIT_PACK_STATEMENT}
              </p>
            </div>
          </Card>

          {/* Right Live Preview */}
          <div className="lg:col-span-7 space-y-4">
            {buildError || !previewModel ? (
              <EmptyState
                title="Preview waiting for data"
                description={
                  buildError ??
                  'Load files or run Check / Compare / Workflows first to preview and export.'
                }
                action={
                  loadedDatasets.length === 0 ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="md"
                        onClick={() => setActiveNav('import')}
                      >
                        Add files
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={() => loadSampleData()}
                      >
                        Load sample data
                      </Button>
                    </div>
                  ) : null
                }
              />
            ) : (
              <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line)] pb-4">
                  <div>
                    <p className="text-label-subtle">Report preview</p>
                    <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)]">
                      {previewModel.title}
                    </h2>
                    <p className="text-[12px] text-[var(--ink-2)]">
                      {previewModel.subtitle} · {previewModel.filename}
                    </p>
                  </div>
                  <Badge surface="dark" tone="accent" showIcon={false}>
                    <Lock className="mr-1 h-3 w-3" />
                    Client-side only
                  </Badge>
                </div>

                {/* KPI Grid */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {previewModel.kpis.map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3"
                    >
                      <p className="text-[11px] text-[var(--ink-3)]">{kpi.label}</p>
                      <p className="mt-1 font-display text-[20px] font-semibold text-[var(--ink)] tabular-nums">
                        {kpi.value}
                      </p>
                      {kpi.subtext && (
                        <p className="mt-0.5 truncate text-[11px] text-[var(--ink-2)]">
                          {kpi.subtext}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {/* Visual Segmented Breakdown Bar */}
                <div className="space-y-2">
                  <p className="text-label-subtle">{previewModel.barTitle}</p>
                  <div className="flex h-3 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--surface-2)]">
                    {(() => {
                      const total = previewModel.barSegments.reduce(
                        (s, seg) => s + Math.max(0, seg.value),
                        0,
                      );
                      if (total === 0) return null;
                      return previewModel.barSegments.map((seg) =>
                        seg.value > 0 ? (
                          <span
                            key={seg.label}
                            style={{ width: `${(seg.value / total) * 100}%` }}
                            className={`block h-full ${BAR_TONE_CLASS[seg.tone]}`}
                            title={`${seg.label}: ${seg.value.toLocaleString()}`}
                          />
                        ) : null,
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--ink-2)] tabular-nums">
                    {previewModel.barSegments.map((seg) => (
                      <span key={seg.label}>
                        {seg.label}: <strong className="text-[var(--ink)]">{seg.value.toLocaleString()}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Cryptographic Hashes Preview */}
                <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3">
                  <p className="text-label-subtle">Included cryptographic hashes</p>
                  <div className="space-y-1 text-[12px]">
                    {previewModel.hashes.map((h) => (
                      <div key={h.key} className="flex flex-wrap justify-between gap-2">
                        <span className="text-[var(--ink-2)]">{h.key}</span>
                        <span className="font-mono text-[11px] text-[var(--ink)] break-all">
                          {h.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Sheet Preview Tabs */}
                {previewModel.sheets.length > 0 && activePreviewSheet && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {previewModel.sheets.map((sh, idx) => (
                        <button
                          key={sh.name}
                          type="button"
                          onClick={() => setActiveSheetTab(idx)}
                          className={[
                            'min-h-[34px] rounded-[var(--radius-pill)] border px-3 text-[12px] font-medium cursor-pointer',
                            idx === activeSheetTab
                              ? 'border-[var(--lime)] bg-[var(--lime-soft)] text-[var(--lime)]'
                              : 'border-[var(--line)] bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]',
                          ].join(' ')}
                        >
                          {sh.name} ({sh.rowCount})
                        </button>
                      ))}
                    </div>

                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Report sheet preview"
                      className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
                    >
                      <table className="w-full text-left text-[12px]">
                        <thead className="border-b border-[var(--line)] bg-[var(--surface-2)] text-[11px] text-[var(--ink-3)]">
                          <tr>
                            {activePreviewSheet.headers.map((h) => (
                              <th key={h} className="px-3 py-2 whitespace-nowrap font-medium">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)] tabular-nums">
                          {activePreviewSheet.sampleRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={activePreviewSheet.headers.length}
                                className="px-3 py-4 text-[var(--ink-3)]"
                              >
                                No rows in this sheet section.
                              </td>
                            </tr>
                          ) : (
                            activePreviewSheet.sampleRows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-3 py-2 text-[var(--ink-2)] max-w-[240px] truncate"
                                  >
                                    {safeCellDisplay(cell) || '—'}
                                  </td>
                                ))}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </Card>
            )}
          </div>
        </div>
      ) : (
        /* VERIFY AN AUDIT PACK MODE */
        <div className="space-y-5">
          <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
            <div>
              <h2 className="font-display text-[20px] font-medium text-[var(--ink)]">
                Verify an audit pack against original input files
              </h2>
              <p className="mt-1 max-w-[68ch] text-[13px] text-[var(--ink-2)]">
                Drop or choose an ALVEIL audit pack archive (.zip) along with the original CSV, TSV, or Excel files. Everything runs locally: ALVEIL checks bundled artifacts, verifies the hash-chained ledger, validates input file SHA-256 checksums, and re-executes operations to confirm every output digest.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2">
                <label
                  htmlFor="verify-pack-input"
                  className="block text-[13px] font-medium text-[var(--ink)]"
                >
                  1. Audit pack archive (.zip)
                </label>
                <input
                  id="verify-pack-input"
                  type="file"
                  accept=".zip,application/zip"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setPackFile(f);
                    setVerificationReport(null);
                  }}
                  className="block w-full text-[13px] text-[var(--ink-2)] file:mr-3 file:rounded-[var(--radius-pill)] file:border file:border-[var(--line)] file:bg-[var(--surface)] file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-[var(--ink)]"
                />
                {packFile && (
                  <p className="text-[12px] text-[var(--lime)] tabular-nums">
                    Selected: {packFile.name} ({packFile.size.toLocaleString()} bytes)
                  </p>
                )}
              </div>

              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2">
                <label
                  htmlFor="verify-sources-input"
                  className="block text-[13px] font-medium text-[var(--ink)]"
                >
                  2. Original source file(s)
                </label>
                <input
                  id="verify-sources-input"
                  type="file"
                  multiple
                  accept=".csv,.tsv,.txt,.xlsx"
                  onChange={(e) => {
                    setSourceFiles(Array.from(e.target.files ?? []));
                    setVerificationReport(null);
                  }}
                  className="block w-full text-[13px] text-[var(--ink-2)] file:mr-3 file:rounded-[var(--radius-pill)] file:border file:border-[var(--line)] file:bg-[var(--surface)] file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-[var(--ink)]"
                />
                {sourceFiles.length > 0 && (
                  <p className="text-[12px] text-[var(--lime)] tabular-nums">
                    {sourceFiles.length} file(s): {sourceFiles.map((f) => f.name).join(', ')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[12px] text-[var(--ink-3)]">
                {AUDIT_PACK_STATEMENT}
              </span>
              <Button
                variant="primary"
                size="md"
                shape="pill"
                disabled={!packFile || busy}
                leadingIcon={<FileCheck2 className="h-4 w-4" />}
                onClick={() => void handleRunVerification()}
              >
                Verify audit pack locally
              </Button>
            </div>
          </Card>

          {verificationReport && (
            <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div className="flex items-center gap-3">
                  {verificationReport.overallStatus === 'PASS' ? (
                    <ShieldCheck className="h-7 w-7 text-[var(--lime)]" aria-hidden="true" />
                  ) : (
                    <ShieldAlert
                      className="h-7 w-7 text-[var(--cat-differs-on-dark)]"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <p className="text-label-subtle">Verification result</p>
                    <h3 className="font-display text-[22px] font-semibold text-[var(--ink)]">
                      {verificationReport.overallStatus === 'PASS'
                        ? 'PASS · Reproducible match'
                        : 'FAIL · Hash mismatch detected'}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-[13px] tabular-nums">
                  <Badge
                    surface="dark"
                    tone={verificationReport.overallStatus === 'PASS' ? 'match' : 'differs'}
                    showIcon={false}
                  >
                    {verificationReport.overallStatus}
                  </Badge>
                  <span className="text-[var(--ink-2)]">
                    {verificationReport.passedCount} PASS · {verificationReport.failedCount} FAIL
                  </span>
                </div>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Verification results"
                className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
              >
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-[var(--line)] bg-[var(--surface-2)] text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
                    <tr>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5">Element</th>
                      <th className="px-3.5 py-2.5">Category</th>
                      <th className="px-3.5 py-2.5">Explanation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {verificationReport.checks.map((chk) => (
                      <tr key={chk.id}>
                        <td className="px-3.5 py-2.5">
                          <Badge
                            surface="dark"
                            tone={chk.status === 'PASS' ? 'match' : 'differs'}
                            showIcon={false}
                          >
                            {chk.status === 'PASS' ? (
                              <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ShieldAlert className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {chk.status}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5 font-medium text-[var(--ink)]">
                          {chk.elementName}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[12px] text-[var(--ink-3)]">
                          {chk.category}
                        </td>
                        <td className="px-3.5 py-2.5 text-[var(--ink-2)]">
                          <p>{chk.explanation}</p>
                          {(chk.expectedHash || chk.actualHash) && (
                            <p className="mt-1 font-mono text-[11px] text-[var(--ink-3)] break-all">
                              {chk.expectedHash ? `Expected: ${chk.expectedHash.slice(0, 16)}… ` : ''}
                              {chk.actualHash ? `Actual: ${chk.actualHash.slice(0, 16)}…` : ''}
                            </p>
                          )}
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
    </div>
  );
}
