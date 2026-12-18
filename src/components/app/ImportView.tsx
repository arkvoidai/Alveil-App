import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  FileSpreadsheet,
  FolderOpen,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SPRING_SOFT, usePrefersReducedMotion } from '../../design/motion';
import { AlveilImportError } from '../../engine/import/types';
import {
  registerPendingRawFileBytes,
  releasePendingRawFileBytes,
  useWorkbenchStore,
} from '../../store/workbenchStore';
import { workerManager } from '../../workers/workerManager';
import { Badge, Button, Card, ProgressBar, toast } from '../ui';

export async function runInspectQueuedFile(
  file: File,
  via: 'file-picker' | 'dropzone',
): Promise<void> {
  const store = useWorkbenchStore.getState();
  const requestId = workerManager.nextRequestId('inspect');
  const fileId = `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  store.upsertImportJob({
    requestId,
    fileId,
    filename: file.name,
    byteSize: file.size,
    status: 'inspecting',
    stage: 'parsing',
    percent: 5,
    processedRows: 0,
  });

  try {
    const buffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(buffer);
    registerPendingRawFileBytes(fileId, rawBytes);
    const workerBuffer = rawBytes.slice().buffer;
    const inspection = await workerManager.inspectFile(
      {
        requestId,
        fileId,
        filename: file.name,
        buffer: workerBuffer,
        lastModifiedAt: file.lastModified,
      },
      (progress) => {
        useWorkbenchStore.getState().upsertImportJob({
          requestId,
          fileId,
          filename: file.name,
          byteSize: file.size,
          status: 'inspecting',
          stage: progress.stage,
          percent: progress.percent,
          processedRows: progress.processedRows,
        });
      },
    );

    useWorkbenchStore.getState().removeImportJob(requestId);
    useWorkbenchStore.getState().setPendingInspection({
      inspection,
      importedVia: via,
    });
  } catch (err) {
    releasePendingRawFileBytes(fileId);
    useWorkbenchStore.getState().removeImportJob(requestId);
    if (err instanceof AlveilImportError) {
      if (err.payload.code !== 'CANCELLED') {
        useWorkbenchStore.getState().setImportError(err.payload);
      } else {
        useWorkbenchStore.getState().clearQueuedImportFiles();
      }
    } else {
      useWorkbenchStore.getState().setImportError({
        code: 'PARSE_FAILED',
        filename: file.name,
        whatHappened: `Failed to read "${file.name}": ${err instanceof Error ? err.message : 'Unknown error'}.`,
        sourceUnchangedNote: 'Your source file on disk was not modified.',
        nextStep: 'Check that the file is accessible and formatted as CSV, TSV, or XLSX.',
      });
    }
  }
}

function MiniVeilIllustration() {
  return (
    <svg
      viewBox="0 0 88 60"
      fill="none"
      aria-hidden="true"
      className="mx-auto w-[88px] h-auto"
    >
      <rect
        x="8"
        y="12"
        width="38"
        height="40"
        rx="8"
        fill="var(--white)"
        stroke="var(--line-strong)"
        strokeWidth="1.5"
      />
      <rect x="14" y="20" width="18" height="3" rx="1.5" fill="var(--line-strong)" />
      <rect x="14" y="27" width="24" height="3" rx="1.5" fill="var(--line)" />
      <rect x="14" y="34" width="20" height="3" rx="1.5" fill="var(--line)" />
      <rect
        x="38"
        y="6"
        width="40"
        height="42"
        rx="8"
        fill="var(--white)"
        stroke="var(--ink)"
        strokeWidth="1.75"
      />
      <rect x="45" y="14" width="18" height="3.5" rx="1.75" fill="var(--ink)" />
      <rect x="45" y="22" width="26" height="3" rx="1.5" fill="var(--mist)" />
      <rect x="45" y="29" width="22" height="3" rx="1.5" fill="var(--line)" />
      <rect x="45" y="36" width="24" height="3" rx="1.5" fill="var(--line)" />
      <circle cx="69" cy="15.5" r="3.5" fill="var(--lime)" stroke="var(--ink)" strokeWidth="1" />
    </svg>
  );
}

export function ImportView() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const importJobs = useWorkbenchStore((s) => s.importJobs);
  const importError = useWorkbenchStore((s) => s.importError);
  const pendingInspection = useWorkbenchStore((s) => s.pendingInspection);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);

  const enqueueImportFiles = useWorkbenchStore((s) => s.enqueueImportFiles);
  const removeImportJob = useWorkbenchStore((s) => s.removeImportJob);
  const setImportError = useWorkbenchStore((s) => s.setImportError);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const removeDataset = useWorkbenchStore((s) => s.removeDataset);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);

  const processFiles = async (
    files: File[],
    via: 'file-picker' | 'dropzone',
  ) => {
    if (files.length === 0) {
      return;
    }
    setImportError(null);
    const [first, ...rest] = files;
    if (rest.length > 0) {
      enqueueImportFiles(rest.map((file) => ({ file, via })));
    }
    if (first && !pendingInspection && importJobs.length === 0) {
      await runInspectQueuedFile(first, via);
    } else if (first) {
      enqueueImportFiles([{ file: first, via }]);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    void processFiles(files, 'dropzone');
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void processFiles(files, 'file-picker');
  };

  const handleLoadSample = () => {
    loadSampleData();
    toast('Sample files loaded', {
      description: 'Sample data. Nothing is uploaded.',
      tone: 'success',
    });
  };

  const loadedDatasets = datasetOrder
    .map((id) => datasets[id])
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Add files</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Add your files
          </h1>
          <p className="mt-1.5 max-w-[58ch] text-[15px] text-[var(--text-2)]">
            Drop CSV or Excel files here. They stay in this tab and are never uploaded.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 shrink-0">
          <Button
            variant="secondary"
            size="md"
            leadingIcon={<Sparkles className="h-4 w-4" />}
            onClick={handleLoadSample}
          >
            Use sample data
          </Button>
          <Button
            variant="primary"
            size="md"
            leadingIcon={<FolderOpen className="h-4 w-4" />}
            onClick={() => fileInputRef.current?.click()}
          >
            Choose files
          </Button>
        </div>
      </div>

      {uiMode === 'guided' && (
        <Card radius="md" elevation={1} surface="subtle" padding="md">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-[var(--ink)]">
                Guided import steps
              </p>
              <p className="text-[14px] text-[var(--text-2)]">
                1. Drop or choose your files · 2. Pick sheets and click your header row · 3. Fix blank or duplicate headers and open in Explorer.
              </p>
            </div>
            <Badge tone="neutral" showIcon={false} className="self-start sm:self-auto">
              Zero server uploads
            </Badge>
          </div>
        </Card>
      )}

      {/* Error banner */}
      {importError && (
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-[var(--cat-only-a-ink)] bg-[var(--cat-only-a-bg)] p-4 text-[var(--ink)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cat-only-a-ink)]" />
              <div className="min-w-0 space-y-1 text-[14px]">
                <p className="font-medium text-[var(--cat-only-a-ink)] wrap-anywhere">
                  {importError.whatHappened}
                </p>
                <p className="text-[var(--text-2)] wrap-anywhere">
                  File: <span className="font-mono">{importError.filename}</span>
                  {importError.sheetName ? ` · Sheet: ${importError.sheetName}` : ''} ·{' '}
                  {importError.sourceUnchangedNote}
                </p>
                <p className="font-medium text-[var(--ink)] wrap-anywhere">
                  Next step: {importError.nextStep}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setImportError(null)}
              className="flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] hover:bg-[var(--white)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Active worker jobs with cancel */}
      {importJobs.length > 0 && (
        <div className="space-y-3">
          {importJobs.map((job) => (
            <Card key={job.requestId} radius="md" elevation={1} padding="md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-[14px] font-medium text-[var(--ink)]">
                      Inspecting {job.filename}
                    </span>
                    <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                      {job.processedRows > 0
                        ? `${job.processedRows.toLocaleString()} rows`
                        : job.stage}
                    </span>
                  </div>
                  <ProgressBar value={job.percent} showValue />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    releasePendingRawFileBytes(job.fileId);
                    workerManager.cancelImport(job.requestId, job.filename);
                    removeImportJob(job.requestId);
                    toast('Import cancelled', {
                      description: 'Worker stopped; workspace remains unchanged.',
                      tone: 'info',
                    });
                  }}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Dashed-hairline Drop Zone */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".csv,.tsv,.xlsx,.xlsm"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Choose spreadsheet files"
      />

      <motion.div
        animate={
          reducedMotion
            ? undefined
            : {
                scale: isDragging ? 1.01 : 1,
              }
        }
        transition={SPRING_SOFT}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={[
          'rounded-[var(--radius-hero)] border-2 border-dashed px-6 py-12 text-center transition-colors duration-200',
          isDragging
            ? 'border-[var(--ink)] bg-[var(--lime-soft)]'
            : 'border-[var(--line-strong)] bg-[var(--white)] hover:border-[var(--ink)]',
        ].join(' ')}
      >
        <MiniVeilIllustration />
        <h2 className="mt-5 font-display text-[22px] font-semibold tracking-tight text-[var(--ink)]">
          Drop CSV or Excel files here
        </h2>
        <p className="mx-auto mt-2 max-w-[48ch] text-[15px] text-[var(--text-2)]">
          They stay in this tab and are never uploaded.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button
            variant="primary"
            size="md"
            leadingIcon={<Upload className="h-4 w-4" />}
            onClick={() => fileInputRef.current?.click()}
          >
            Choose files
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={handleLoadSample}
          >
            Use sample data
          </Button>
        </div>

        <details className="mx-auto mt-5 max-w-[480px] text-left">
          <summary className="inline-flex cursor-pointer list-none items-center justify-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]">
            File limits
          </summary>
          <div className="mt-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5 text-[13px] text-[var(--text-2)] space-y-1">
            <p>Supported: CSV, TSV, and XLSX spreadsheets up to 300 MB uncompressed.</p>
            <p>Security: Macro-enabled workbooks (.xlsm) and active macros are rejected automatically; formula strings are read as text without evaluation.</p>
          </div>
        </details>
      </motion.div>

      {/* Loaded datasets summary */}
      {loadedDatasets.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-label-subtle">
              Loaded in memory ({loadedDatasets.length})
            </p>
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => setActiveNav('explorer')}
            >
              Open Explorer
            </Button>
          </div>

          <div className="grid auto-rows-auto gap-3 md:grid-cols-2">
            {loadedDatasets.map((ds) => (
              <Card key={ds.meta.id} radius="md" elevation={1} padding="md">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--ink)]" />
                      <span className="truncate text-[15px] font-medium text-[var(--ink)]">
                        {ds.meta.sourceFilename}
                      </span>
                      {ds.meta.provenance.importedVia === 'sample' && (
                        <Badge tone="accent" showIcon={false}>
                          Sample data. Nothing is uploaded.
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-[14px] text-[var(--text-2)] tabular-nums">
                      {ds.meta.sheetName ? `${ds.meta.sheetName} · ` : ''}
                      {ds.rowCount.toLocaleString()} rows · {ds.meta.columns.length} cols
                      {ds.meta.warnings.length > 0
                        ? ` · ${ds.meta.warnings.length} notice${ds.meta.warnings.length === 1 ? '' : 's'}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setActiveDatasetId(ds.meta.id);
                        setActiveNav('explorer');
                      }}
                    >
                      Explore
                    </Button>
                    <button
                      type="button"
                      aria-label={`Remove ${ds.meta.sourceFilename}`}
                      onClick={() => removeDataset(ds.meta.id)}
                      className="flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-[var(--radius-control)] text-[var(--text-2)] hover:bg-[var(--paper-2)] hover:text-[var(--cat-only-a-ink)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
