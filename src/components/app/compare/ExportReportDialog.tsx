import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, XCircle } from 'lucide-react';
import type { CsvDelimiterOption, EncodingOption } from '../../../engine/import/types';
import {
  defaultReconciliationReportOptions,
  exportDifferencesCsvBlob,
} from '../../../engine/export/reconciliationReport';
import type {
  ReconciliationReportOptions,
  ReconciliationRun,
  ReviewAnnotation,
} from '../../../engine/reconciliation/types';
import { workerManager } from '../../../workers/workerManager';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  ProgressBar,
  Select,
  Switch,
  toast,
} from '../../ui';

export interface ExportReportDialogProps {
  open: boolean;
  onClose: () => void;
  run: ReconciliationRun;
  annotations: Record<string, ReviewAnnotation>;
}

const SHEET_LABELS: Array<{
  key: keyof ReconciliationReportOptions['sheets'];
  label: string;
  countText: (run: ReconciliationRun, annotations: Record<string, ReviewAnnotation>) => string;
}> = [
  { key: 'summary', label: 'Summary', countText: () => 'Overview & denominator' },
  {
    key: 'matches',
    label: 'Matches',
    countText: (r) => `${r.summary.exactMatchCount.toLocaleString()} rows`,
  },
  {
    key: 'differences',
    label: 'Differences',
    countText: (r) => `${r.summary.differenceFieldCount.toLocaleString()} field diffs`,
  },
  {
    key: 'onlyInA',
    label: 'Only in File A',
    countText: (r) => `${r.summary.onlyInACount.toLocaleString()} rows`,
  },
  {
    key: 'onlyInB',
    label: 'Only in File B',
    countText: (r) => `${r.summary.onlyInBCount.toLocaleString()} rows`,
  },
  {
    key: 'duplicates',
    label: 'Duplicate groups',
    countText: (r) => `${r.summary.duplicateGroupCount.toLocaleString()} groups`,
  },
  {
    key: 'ambiguous',
    label: 'Needs review',
    countText: (r) => `${r.summary.ambiguousGroupCount.toLocaleString()} groups`,
  },
  {
    key: 'missingAndInvalid',
    label: 'Missing ID and invalid',
    countText: (r) => `${r.summary.missingOrInvalidCount.toLocaleString()} rows`,
  },
  {
    key: 'reviewNotes',
    label: 'Review notes',
    countText: (_r, ann) =>
      `${Object.values(ann).filter((a) => a.state !== 'unreviewed' || a.note.trim().length > 0).length} annotated`,
  },
  {
    key: 'howThisWasMade',
    label: 'How this was made',
    countText: () => 'Audit provenance & rules',
  },
];

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ExportReportDialog({
  open,
  onClose,
  run,
  annotations,
}: ExportReportDialogProps) {
  const [options, setOptions] = useState<ReconciliationReportOptions>(() =>
    defaultReconciliationReportOptions(run),
  );
  const [csvDelimiter, setCsvDelimiter] =
    useState<Exclude<CsvDelimiterOption, 'auto'>>(',');
  const [csvEncoding, setCsvEncoding] =
    useState<Exclude<EncodingOption, 'auto'>>('utf-8');
  const [csvBom, setCsvBom] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressDetail, setProgressDetail] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setOptions(defaultReconciliationReportOptions(run));
      setExportError(null);
      setExporting(false);
      setProgressPercent(0);
    }
  }, [open, run]);

  const selectedSheetCount = useMemo(
    () => Object.values(options.sheets).filter(Boolean).length,
    [options.sheets],
  );

  const toggleSheet = (
    key: keyof ReconciliationReportOptions['sheets'],
    checked: boolean,
  ) => {
    setOptions((prev) => ({
      ...prev,
      sheets: { ...prev.sheets, [key]: checked },
    }));
  };

  const toggleComparisonCol = (id: string, checked: boolean) => {
    setOptions((prev) => {
      const set = new Set(prev.includedComparisonIds);
      if (checked) {
        set.add(id);
      } else {
        set.delete(id);
      }
      return { ...prev, includedComparisonIds: Array.from(set) };
    });
  };

  const handleExportXlsx = async () => {
    if (selectedSheetCount === 0) {
      setExportError('Select at least one sheet to include in the Excel workbook.');
      return;
    }
    setExportError(null);
    setExporting(true);
    setProgressPercent(5);
    setProgressDetail('Preparing Excel report in local worker...');

    try {
      const cleanName = options.filename.trim().endsWith('.xlsx')
        ? options.filename.trim()
        : `${options.filename.trim() || 'alveil-compare-report'}.xlsx`;
      const result = await workerManager.exportReconciliationReport(
        {
          run,
          annotations,
          options: { ...options, filename: cleanName },
        },
        (p) => {
          setProgressPercent(p.percent);
          setProgressDetail(p.detail);
        },
      );
      triggerDownload(result.blob, result.filename);
      toast('Excel report exported', {
        description: `${result.filename} (${selectedSheetCount} sheets)`,
        tone: 'success',
      });
      setExporting(false);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel export failed.';
      if (!msg.toLowerCase().includes('cancel')) {
        setExportError(msg);
      }
      setExporting(false);
    }
  };

  const handleCancelXlsx = () => {
    workerManager.cancelReportExport();
    setExporting(false);
    setProgressPercent(0);
    setProgressDetail('');
    toast('Report generation cancelled', { tone: 'info' });
  };

  const handleExportDifferencesCsv = () => {
    const blob = exportDifferencesCsvBlob(run, {
      delimiter: csvDelimiter,
      encoding: csvEncoding,
      includeUtf8Bom: csvBom,
      includeSourceDetails: options.includeSourceDetails,
    });
    const baseName = options.filename.replace(/\.xlsx$/i, '');
    const csvFilename = `${baseName}-differences.csv`;
    triggerDownload(blob, csvFilename);
    toast('Differences CSV exported', {
      description: `${csvFilename} (${run.summary.differenceFieldCount} discrepancies)`,
      tone: 'success',
    });
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (exporting) {
          handleCancelXlsx();
        }
        onClose();
      }}
      title="Export comparison report"
      description="All exports are built directly in browser memory. Leading zeros are preserved as Excel text and formula cells are neutralized."
      maxWidthClass="max-w-[680px]"
    >
      <div className="space-y-5">
        <Input
          label="Workbook filename"
          value={options.filename}
          onChange={(e) =>
            setOptions((prev) => ({ ...prev, filename: e.target.value }))
          }
        />

        {/* 10 Selectable Sheets */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <span className="text-[14px] font-medium text-[var(--ink)]">
              Excel sheets ({selectedSheetCount} of 10 selected)
            </span>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setOptions((prev) => ({
                    ...prev,
                    sheets: {
                      summary: true,
                      matches: true,
                      differences: true,
                      onlyInA: true,
                      onlyInB: true,
                      duplicates: true,
                      ambiguous: true,
                      missingAndInvalid: true,
                      reviewNotes: true,
                      howThisWasMade: true,
                    },
                  }))
                }
              >
                Select all
              </Button>
            </div>
          </div>

          <div className="grid auto-rows-auto gap-2.5 sm:grid-cols-2">
            {SHEET_LABELS.map((item) => (
              <div
                key={item.key}
                className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper)] px-3 py-2.5"
              >
                <Switch
                  checked={options.sheets[item.key]}
                  onCheckedChange={(checked) => toggleSheet(item.key, checked)}
                  label={item.label}
                  description={item.countText(run, annotations)}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Column Scope & Source Details */}
        <Card radius="md" elevation={1} surface="subtle" padding="md">
          <Switch
            checked={options.includeSourceDetails}
            onCheckedChange={(checked) =>
              setOptions((prev) => ({ ...prev, includeSourceDetails: checked }))
            }
            label="Include source details"
            description="Include filenames, sheet names, and original row numbers in every exported sheet"
          />

          {run.config.comparisons.length > 0 && (
            <div className="mt-4 border-t border-[var(--line)] pt-3">
              <p className="text-[13px] font-medium text-[var(--ink)] mb-2">
                Compared columns included in Matches & Differences
              </p>
              <div className="flex flex-wrap gap-2">
                {run.config.comparisons.map((comp) => {
                  const active = options.includedComparisonIds.includes(comp.id);
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => toggleComparisonCol(comp.id, !active)}
                      className={[
                        'min-h-[38px] rounded-[var(--radius-pill)] border px-3 py-1 text-[13px] font-medium cursor-pointer transition-colors',
                        active
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]'
                          : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                      ].join(' ')}
                    >
                      {comp.leftColumnName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        {/* Live Scope Summary */}
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-2)]">
          <Badge tone="accent" showIcon={false}>
            Scope preview
          </Badge>
          <span>
            {selectedSheetCount} sheets · {options.includedComparisonIds.length} compared columns ·{' '}
            {options.includeSourceDetails ? 'with source rows' : 'summary values only'}
          </span>
        </div>

        {/* Worker Progress & Cancel */}
        {exporting && (
          <Card radius="md" elevation={1} padding="sm">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-medium text-[var(--ink)]">
                  {progressDetail || 'Building Excel workbook...'}
                </span>
                <span className="font-mono text-[var(--text-2)] tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <ProgressBar value={progressPercent} label="Excel export progress" />
              <div className="flex justify-end">
                <Button
                  variant="quiet-danger"
                  size="sm"
                  leadingIcon={<XCircle className="h-3.5 w-3.5" />}
                  onClick={handleCancelXlsx}
                >
                  Cancel export
                </Button>
              </div>
            </div>
          </Card>
        )}

        {exportError && (
          <div className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/30 bg-[var(--cat-only-a-bg)] px-3.5 py-2.5 text-[13px] text-[var(--cat-only-a-ink)]">
            {exportError}
          </div>
        )}

        {/* Primary Excel Download CTA */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--line)] pt-4">
          <Button variant="ghost" size="md" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={exporting}
            leadingIcon={<FileSpreadsheet className="h-4 w-4" />}
            onClick={handleExportXlsx}
          >
            Download Excel report (.xlsx)
          </Button>
        </div>

        {/* Quick CSV Export for Differences Only */}
        <Card radius="md" elevation={1} surface="subtle" padding="md">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--ink)]">
                  CSV of differences only
                </p>
                <p className="text-[13px] text-[var(--text-2)]">
                  Export the {run.summary.differenceFieldCount.toLocaleString()} differences with custom delimiter and text encoding.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Download className="h-3.5 w-3.5" />}
                onClick={handleExportDifferencesCsv}
              >
                <FileText className="h-3.5 w-3.5 mr-1" />
                Download CSV
              </Button>
            </div>

            <div className="grid auto-rows-auto gap-3 sm:grid-cols-3 items-end">
              <Select
                label="Delimiter"
                value={csvDelimiter}
                onChange={(e) =>
                  setCsvDelimiter(e.target.value as Exclude<CsvDelimiterOption, 'auto'>)
                }
                options={[
                  { value: ',', label: 'Comma (,)' },
                  { value: ';', label: 'Semicolon (;)' },
                  { value: '\t', label: 'Tab (TSV)' },
                  { value: '|', label: 'Pipe (|)' },
                ]}
              />
              <Select
                label="Encoding"
                value={csvEncoding}
                onChange={(e) =>
                  setCsvEncoding(e.target.value as Exclude<EncodingOption, 'auto'>)
                }
                options={[
                  { value: 'utf-8', label: 'UTF-8' },
                  { value: 'utf-16le', label: 'UTF-16 LE' },
                  { value: 'utf-16be', label: 'UTF-16 BE' },
                  { value: 'windows-1252', label: 'Windows-1252' },
                ]}
              />
              <div className="pb-1">
                <Switch
                  checked={csvBom}
                  disabled={csvEncoding !== 'utf-8'}
                  onCheckedChange={setCsvBom}
                  label="Include UTF-8 BOM"
                />
              </div>
            </div>
          </div>
        </Card>
      </div>
    </Modal>
  );
}
