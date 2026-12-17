import { useState } from 'react';
import { Download, FileSpreadsheet, Save, ShieldCheck } from 'lucide-react';
import type {
  CleaningTransformation,
  DerivedDatasetResult,
  RemovedRowRecord,
} from '../../../engine/cleaning/types';
import {
  exportCleanedCsvBlob,
  exportCleanedXlsxBlob,
} from '../../../engine/export/exporters';
import type {
  ColumnarDataset,
  CsvDelimiterOption,
  EncodingOption,
} from '../../../engine/import/types';
import { Badge, Button, Input, Modal, Select, Switch, toast } from '../../ui';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseFileName(sourceFilename: string): string {
  return sourceFilename.replace(/\.(csv|tsv|xlsx|xls|txt)$/i, '') || 'dataset';
}

export interface ExportCleanModalProps {
  open: boolean;
  onClose: () => void;
  dataset: ColumnarDataset;
  derived: DerivedDatasetResult;
  appliedSteps: CleaningTransformation[];
}

export function ExportCleanModal({
  open,
  onClose,
  dataset,
  derived,
  appliedSteps,
}: ExportCleanModalProps) {
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [delimiter, setDelimiter] = useState<Exclude<CsvDelimiterOption, 'auto'>>(',');
  const [encoding, setEncoding] = useState<Exclude<EncodingOption, 'auto'>>('utf-8');
  const [includeBom, setIncludeBom] = useState(true);

  const handleDownload = () => {
    const stem = baseFileName(dataset.meta.sourceFilename);
    if (format === 'csv') {
      const blob = exportCleanedCsvBlob(derived.dataset, {
        delimiter,
        encoding,
        includeUtf8Bom: includeBom,
      });
      triggerBlobDownload(blob, `${stem}_cleaned.csv`);
      toast('Cleaned CSV downloaded', {
        description: `${derived.dataset.rowCount.toLocaleString()} rows exported with formula-injection protection.`,
        tone: 'success',
      });
    } else {
      const blob = exportCleanedXlsxBlob(derived, appliedSteps);
      triggerBlobDownload(blob, `${stem}_cleaned.xlsx`);
      toast('Cleaned XLSX workbook downloaded', {
        description: 'Includes Cleaned Data, Step History, and Rows Requiring Review.',
        tone: 'success',
      });
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Download cleaned file"
      description="All exports run locally in memory. Formula-injection protection prefixes string cells starting with =, +, -, @, tab, or carriage return."
    >
      <div className="space-y-4">
        <Select
          label="Export format"
          value={format}
          onChange={(e) => setFormat(e.target.value as 'xlsx' | 'csv')}
          options={[
            {
              value: 'xlsx',
              label: 'Excel (.xlsx) — 3 sheets: Cleaned Data, History, Review Rows',
            },
            { value: 'csv', label: 'CSV / Delimited text (.csv)' },
          ]}
        />

        {format === 'csv' && (
          <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Delimiter"
                value={delimiter}
                onChange={(e) =>
                  setDelimiter(e.target.value as Exclude<CsvDelimiterOption, 'auto'>)
                }
                options={[
                  { value: ',', label: 'Comma (,)' },
                  { value: ';', label: 'Semicolon (;)' },
                  { value: '\t', label: 'Tab (TSV)' },
                  { value: '|', label: 'Pipe (|)' },
                ]}
              />
              <Select
                label="Text encoding"
                value={encoding}
                onChange={(e) =>
                  setEncoding(e.target.value as Exclude<EncodingOption, 'auto'>)
                }
                options={[
                  { value: 'utf-8', label: 'UTF-8' },
                  { value: 'windows-1252', label: 'Windows-1252 (ANSI)' },
                  { value: 'utf-16le', label: 'UTF-16 LE' },
                  { value: 'utf-16be', label: 'UTF-16 BE' },
                ]}
              />
            </div>

            {encoding === 'utf-8' && (
              <Switch
                label="Include UTF-8 BOM for Excel compatibility"
                checked={includeBom}
                onCheckedChange={setIncludeBom}
              />
            )}
          </div>
        )}

        {format === 'xlsx' && (
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5 text-[14px] sm:text-[13px] text-[var(--text-2)] space-y-1.5">
            <div className="flex items-center gap-2 font-medium text-[var(--ink)]">
              <FileSpreadsheet className="h-4 w-4 text-[var(--ink)]" />
              <span>Included workbook sheets</span>
            </div>
            <ul className="space-y-1 pl-6 list-disc text-[13px]">
              <li>
                <strong className="text-[var(--ink)]">Cleaned Data</strong> —{' '}
                {derived.dataset.rowCount.toLocaleString()} rows ×{' '}
                {derived.dataset.meta.columns.length} columns
              </li>
              <li>
                <strong className="text-[var(--ink)]">Step History</strong> —{' '}
                {appliedSteps.length} applied step{appliedSteps.length === 1 ? '' : 's'}
              </li>
              <li>
                <strong className="text-[var(--ink)]">Rows Requiring Review</strong> —{' '}
                {(derived.rowsRequiringReview.length + derived.removedRows.length).toLocaleString()}{' '}
                flagged or removed record
                {derived.rowsRequiringReview.length + derived.removedRows.length === 1 ? '' : 's'}
              </li>
            </ul>
          </div>
        )}

        <div className="flex items-center gap-2 text-[13px] text-[var(--text-2)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--ink)]" />
          <span>Numeric values stay numeric; formula-like text is safely escaped.</span>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            leadingIcon={<Download className="h-4 w-4" />}
            onClick={handleDownload}
          >
            Download {format.toUpperCase()}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export interface SaveRecipeModalProps {
  open: boolean;
  onClose: () => void;
  defaultName: string;
  stepCount: number;
  onSave: (name: string, compatibilityNotes: string) => void;
}

export function SaveRecipeModal({
  open,
  onClose,
  defaultName,
  stepCount,
  onSave,
}: SaveRecipeModalProps) {
  const [name, setName] = useState(defaultName);
  const [notes, setNotes] = useState('');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Save cleaning steps"
      description="Saved steps store rule configurations and column name expectations in browser preferences only—never row or cell values."
    >
      <div className="space-y-4">
        <Input
          label="Saved steps name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Monthly Bank Export Cleanup"
        />
        <Input
          label="Compatibility notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Expects Account Number, Amount, and Post Date columns"
        />
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3 py-2.5 text-[13px] text-[var(--text-2)]">
          Captures <strong className="text-[var(--ink)]">{stepCount}</strong> active step
          {stepCount === 1 ? '' : 's'} using column names & types (never positions).
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={name.trim().length === 0 || stepCount === 0}
            leadingIcon={<Save className="h-4 w-4" />}
            onClick={() => {
              onSave(name, notes);
              onClose();
            }}
          >
            Save steps
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export interface RemovedRowsModalProps {
  open: boolean;
  onClose: () => void;
  removedRows: RemovedRowRecord[];
}

export function RemovedRowsModal({
  open,
  onClose,
  removedRows,
}: RemovedRowsModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-[680px]"
      title={`Removed rows tray (${removedRows.length})`}
      description="Deleted blank rows and duplicates are never silently destroyed. Undo any step in History to restore them."
    >
      {removedRows.length === 0 ? (
        <div className="rounded-[var(--radius-control)] border border-dashed border-[var(--line-strong)] p-8 text-center text-[14px] text-[var(--text-2)]">
          No rows have been removed by deduplication or blank-row cleanup yet.
        </div>
      ) : (
        <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
          {removedRows.map((rec, idx) => {
            const entries = Object.entries(rec.values).slice(0, 4);
            return (
              <div
                key={`${rec.stepId}-${rec.originalRowIndex}-${idx}`}
                className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3 text-[13px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[12px] font-medium text-[var(--ink)]">
                      Original Row #{rec.originalRowIndex + 1}
                    </span>
                    <Badge tone={rec.reason === 'duplicate' ? 'ambiguous' : 'neutral'} showIcon={false}>
                      {rec.reason === 'duplicate' ? 'Duplicate' : 'Blank row'}
                    </Badge>
                  </div>
                  <span className="text-[12px] text-[var(--text-3)] truncate max-w-[260px]">
                    {rec.stepSummary}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entries.map(([colId, val]) => (
                    <span
                      key={colId}
                      className="rounded-[8px] border border-[var(--line)] bg-[var(--white)] px-2 py-0.5 font-mono text-[12px]"
                    >
                      <span className="text-[var(--text-3)]">
                        {rec.columnHeaders[colId as keyof typeof rec.columnHeaders] ?? colId}:
                      </span>{' '}
                      <span className="text-[var(--ink)]">
                        {val === null || String(val).trim() === '' ? '(empty)' : String(val)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex justify-end pt-4">
        <Button variant="secondary" size="md" onClick={onClose}>
          Close tray
        </Button>
      </div>
    </Modal>
  );
}
