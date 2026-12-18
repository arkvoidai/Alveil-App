import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CsvDelimiterOption,
  EncodingOption,
  HeaderEditItem,
  ImportFinalizationSheetConfig,
} from '../../engine/import/types';
import { resolveHeaderRow } from '../../engine/import/warnings';
import {
  releasePendingRawFileBytes,
  useWorkbenchStore,
} from '../../store/workbenchStore';
import { workerManager } from '../../workers/workerManager';
import {
  Badge,
  Button,
  Input,
  Modal,
  ProgressBar,
  Select,
  toast,
} from '../ui';
import { runInspectQueuedFile } from './ImportView';

const DELIMITER_OPTIONS: Array<{ value: CsvDelimiterOption; label: string }> = [
  { value: 'auto', label: 'Auto-detect delimiter' },
  { value: ',', label: 'Comma (,)' },
  { value: ';', label: 'Semicolon (;)' },
  { value: '\t', label: 'Tab (\\t)' },
  { value: '|', label: 'Pipe (|)' },
];

const ENCODING_OPTIONS: Array<{ value: EncodingOption; label: string }> = [
  { value: 'auto', label: 'Auto-detect (UTF-8 / Win-1252)' },
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'windows-1252', label: 'Windows-1252 (Latin-1)' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImportWizardModal() {
  const pending = useWorkbenchStore((s) => s.pendingInspection);
  const setPendingInspection = useWorkbenchStore((s) => s.setPendingInspection);
  const setImportError = useWorkbenchStore((s) => s.setImportError);
  const addDatasets = useWorkbenchStore((s) => s.addDatasets);
  const attachImportedInputFileSpecs = useWorkbenchStore(
    (s) => s.attachImportedInputFileSpecs,
  );
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const uiMode = useWorkbenchStore((s) => s.uiMode);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [headerRowsBySheet, setHeaderRowsBySheet] = useState<Record<string, number>>({});
  const [headersBySheet, setHeadersBySheet] = useState<Record<string, HeaderEditItem[]>>({});
  const [activePreviewSheet, setActivePreviewSheet] = useState<string>('');
  const [delimiterOpt, setDelimiterOpt] = useState<CsvDelimiterOption>('auto');
  const [encodingOpt, setEncodingOpt] = useState<EncodingOption>('auto');
  const [showCsvOverrides, setShowCsvOverrides] = useState(false);
  const [reparsing, setReparsing] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeProgress, setFinalizeProgress] = useState(0);

  const inspection = pending?.inspection ?? null;

  useEffect(() => {
    if (!inspection) {
      return;
    }
    setStep(1);
    setFinalizing(false);
    setFinalizeProgress(0);
    setDelimiterOpt('auto');
    setEncodingOpt('auto');
    setShowCsvOverrides(uiMode === 'advanced');

    const nonBlank = inspection.sheets.filter((s) => !s.isBlank).map((s) => s.sheetName);
    const initialSelected =
      nonBlank.length > 0
        ? nonBlank
        : inspection.sheets[0]
          ? [inspection.sheets[0].sheetName]
          : [];

    setSelectedSheets(initialSelected);
    setActivePreviewSheet(initialSelected[0] ?? inspection.sheets[0]?.sheetName ?? '');

    const initialHeaderRows: Record<string, number> = {};
    const initialResolved: Record<string, HeaderEditItem[]> = {};
    for (const sheet of inspection.sheets) {
      initialHeaderRows[sheet.sheetName] = sheet.suggestedHeaderRow;
      const rawRow = sheet.previewRows[sheet.suggestedHeaderRow] ?? [];
      initialResolved[sheet.sheetName] = resolveHeaderRow(
        rawRow,
        Math.max(sheet.estimatedCols, rawRow.length),
      );
    }
    setHeaderRowsBySheet(initialHeaderRows);
    setHeadersBySheet(initialResolved);
  }, [inspection?.fileId]);

  const advanceNextQueued = () => {
    const next = useWorkbenchStore.getState().shiftQueuedImportFile();
    if (next) {
      void runInspectQueuedFile(next.file, next.via);
    }
  };

  const handleClose = () => {
    if (finalizing) {
      return;
    }
    if (inspection) {
      releasePendingRawFileBytes(inspection.fileId);
      workerManager.releaseFile(inspection.fileId);
    }
    setPendingInspection(null);
    advanceNextQueued();
  };

  const handleCsvOptionChange = async (
    nextDelim: CsvDelimiterOption,
    nextEnc: EncodingOption,
  ) => {
    if (!inspection || !pending) {
      return;
    }
    setDelimiterOpt(nextDelim);
    setEncodingOpt(nextEnc);
    setReparsing(true);
    try {
      const updated = await workerManager.reparseCsv({
        requestId: workerManager.nextRequestId('reparse'),
        fileId: inspection.fileId,
        delimiterOverride: nextDelim,
        encodingOverride: nextEnc,
      });
      setPendingInspection({
        inspection: updated,
        importedVia: pending.importedVia,
      });
      const sheet = updated.sheets[0];
      if (sheet) {
        const headerIdx = sheet.suggestedHeaderRow;
        const rawRow = sheet.previewRows[headerIdx] ?? [];
        setHeaderRowsBySheet({ [sheet.sheetName]: headerIdx });
        setHeadersBySheet({
          [sheet.sheetName]: resolveHeaderRow(
            rawRow,
            Math.max(sheet.estimatedCols, rawRow.length),
          ),
        });
      }
    } catch (err) {
      toast('Could not re-parse with selected options', {
        description: err instanceof Error ? err.message : 'Try another encoding or delimiter.',
        tone: 'error',
      });
    } finally {
      setReparsing(false);
    }
  };

  const toggleSheetSelection = (name: string) => {
    setSelectedSheets((prev) => {
      const exists = prev.includes(name);
      const next = exists ? prev.filter((n) => n !== name) : [...prev, name];
      if (!next.includes(activePreviewSheet) && next[0]) {
        setActivePreviewSheet(next[0]);
      } else if (next.length === 1 && next[0]) {
        setActivePreviewSheet(next[0]);
      }
      return next;
    });
  };

  const currentSheetCandidate = useMemo(() => {
    if (!inspection) {
      return null;
    }
    return (
      inspection.sheets.find((s) => s.sheetName === activePreviewSheet) ??
      inspection.sheets[0] ??
      null
    );
  }, [inspection, activePreviewSheet]);

  const handleSelectHeaderRow = (sheetName: string, rowIdx: number) => {
    if (!inspection) {
      return;
    }
    const sheet = inspection.sheets.find((s) => s.sheetName === sheetName);
    if (!sheet) {
      return;
    }
    const rawRow = sheet.previewRows[rowIdx] ?? [];
    setHeaderRowsBySheet((prev) => ({ ...prev, [sheetName]: rowIdx }));
    setHeadersBySheet((prev) => ({
      ...prev,
      [sheetName]: resolveHeaderRow(rawRow, Math.max(sheet.estimatedCols, rawRow.length)),
    }));
  };

  const handleRenameHeader = (sheetName: string, position: number, value: string) => {
    setHeadersBySheet((prev) => {
      const list = prev[sheetName] ?? [];
      return {
        ...prev,
        [sheetName]: list.map((item) =>
          item.position === position ? { ...item, resolvedName: value } : item,
        ),
      };
    });
  };

  const handleFinalize = async () => {
    if (!inspection || !pending || selectedSheets.length === 0) {
      return;
    }
    setFinalizing(true);
    setFinalizeProgress(10);

    const sheetConfigs: ImportFinalizationSheetConfig[] = selectedSheets.map(
      (sheetName) => ({
        sheetName,
        headerRowIndex: headerRowsBySheet[sheetName] ?? 0,
        columnNames: (headersBySheet[sheetName] ?? []).map((h) => h.resolvedName),
      }),
    );

    const reqId = workerManager.nextRequestId('finalize');
    try {
      const importedDatasets = await workerManager.finalizeImport(
        {
          requestId: reqId,
          fileId: inspection.fileId,
          importedVia: pending.importedVia,
          sheets: sheetConfigs,
        },
        (progress) => setFinalizeProgress(progress.percent),
      );
      attachImportedInputFileSpecs({
        fileId: inspection.fileId,
        importedDatasets,
        headerRowsBySheet,
        columnNamesBySheet: Object.fromEntries(
          Object.entries(headersBySheet).map(([k, list]) => [
            k,
            list.map((h) => h.resolvedName),
          ]),
        ),
      });
      addDatasets(importedDatasets);
      setPendingInspection(null);
      const next = useWorkbenchStore.getState().shiftQueuedImportFile();
      if (next) {
        toast(
          `Imported ${importedDatasets.length} table${importedDatasets.length === 1 ? '' : 's'} — loading next file`,
          {
            description: `${next.file.name} opening in import wizard.`,
            tone: 'success',
          },
        );
        void runInspectQueuedFile(next.file, next.via);
      } else {
        setActiveNav('explorer');
        toast(
          `Imported ${importedDatasets.length} table${importedDatasets.length === 1 ? '' : 's'} into memory`,
          {
            description: `${importedDatasets.reduce((s, d) => s + d.rowCount, 0).toLocaleString()} rows ready in Explorer.`,
            tone: 'success',
          },
        );
      }
    } catch (err) {
      releasePendingRawFileBytes(inspection.fileId);
      setFinalizing(false);
      if (err && typeof err === 'object' && 'payload' in err) {
        setImportError((err as { payload: Parameters<typeof setImportError>[0] }).payload);
      }
      setPendingInspection(null);
    }
  };

  const activeHeaderList = currentSheetCandidate
    ? (headersBySheet[currentSheetCandidate.sheetName] ?? [])
    : [];
  const activeHeaderIdx = currentSheetCandidate
    ? (headerRowsBySheet[currentSheetCandidate.sheetName] ?? 0)
    : 0;

  return (
    <Modal
      open={Boolean(inspection)}
      onClose={handleClose}
      title={inspection ? `Import ${inspection.filename}` : 'Import spreadsheet'}
      description={
        inspection
          ? `${inspection.format.toUpperCase()} · ${formatBytes(inspection.byteSize)}${inspection.detectedEncoding ? ` · ${inspection.detectedEncoding}` : ''}${inspection.detectedDelimiter ? ` · Delimiter "${inspection.detectedDelimiter === '\t' ? '\\t' : inspection.detectedDelimiter}"` : ''}`
          : undefined
      }
      maxWidthClass="max-w-[780px]"
    >
      {inspection && (
        <div className="space-y-5">
          {/* 3-step indicator */}
          <nav aria-label="Import steps" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { n: 1 as const, label: '1. Select sheets' },
              { n: 2 as const, label: '2. Header row' },
              { n: 3 as const, label: '3. Review headers' },
            ].map((item) => {
              const active = step === item.n;
              const completed = step > item.n;
              return (
                <button
                  key={item.n}
                  type="button"
                  onClick={() => {
                    if (!finalizing && (item.n === 1 || selectedSheets.length > 0)) {
                      setStep(item.n);
                    }
                  }}
                  className={[
                    'flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-[14px] sm:text-[13px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                      : completed
                        ? 'border-[var(--line)] bg-[var(--paper-2)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                  ].join(' ')}
                >
                  {completed && <Check className="h-3.5 w-3.5 text-[var(--cat-match-ink)]" />}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* STEP 1: Select sheets & delimiter/encoding */}
          {step === 1 && (
            <div className="space-y-4">
              {inspection.sheets.length > 1 || inspection.format === 'xlsx' ? (
                <div className="space-y-2.5">
                  <p className="text-[14px] font-medium text-[var(--ink)]">
                    Choose worksheets to import ({selectedSheets.length} selected)
                  </p>
                  <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
                    {inspection.sheets.map((sheet) => {
                      const checked = selectedSheets.includes(sheet.sheetName);
                      return (
                        <label
                          key={sheet.sheetName}
                          className={[
                            'flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-control)] border px-3.5 py-2.5 transition-colors',
                            checked
                              ? 'border-[var(--ink)] bg-[var(--lime-soft)]'
                              : 'border-[var(--line)] bg-[var(--white)] hover:border-[var(--line-strong)]',
                          ].join(' ')}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSheetSelection(sheet.sheetName)}
                              className="h-4 w-4 accent-[var(--ink)] cursor-pointer"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--ink)]" />
                                <span className="truncate text-[14px] font-medium text-[var(--ink)]">
                                  {sheet.sheetName}
                                </span>
                                {sheet.isBlank && (
                                  <Badge tone="missing-key" showIcon={false}>
                                    Blank sheet
                                  </Badge>
                                )}
                                {sheet.hasFormulas && (
                                  <Badge tone="accent" showIcon={false}>
                                    Formulas
                                  </Badge>
                                )}
                                {sheet.hasMergedCells && (
                                  <Badge tone="differs" showIcon={false}>
                                    Merged cells
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-[13px] text-[var(--text-2)] tabular-nums">
                                {sheet.estimatedRows.toLocaleString()} rows × {sheet.estimatedCols} columns
                              </p>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[var(--ink)]">
                        {inspection.sheets[0]?.estimatedRows.toLocaleString()} rows ×{' '}
                        {inspection.sheets[0]?.estimatedCols} columns detected
                      </p>
                      <p className="mt-0.5 text-[13px] text-[var(--text-2)]">
                        Encoding: {inspection.detectedEncoding ?? 'UTF-8'} · Delimiter:{' '}
                        {inspection.detectedDelimiter === '\t'
                          ? 'Tab (\\t)'
                          : `"${inspection.detectedDelimiter ?? ','}"`}
                      </p>
                    </div>
                    {uiMode === 'guided' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        leadingIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                        onClick={() => setShowCsvOverrides((v) => !v)}
                      >
                        {showCsvOverrides ? 'Hide format overrides' : 'Adjust delimiter / encoding'}
                      </Button>
                    )}
                  </div>

                  {(uiMode === 'advanced' || showCsvOverrides) && (
                    <div className="mt-4 grid gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-2">
                      <Select
                        label="Delimiter"
                        value={delimiterOpt}
                        disabled={reparsing}
                        onChange={(e) =>
                          void handleCsvOptionChange(
                            e.target.value as CsvDelimiterOption,
                            encodingOpt,
                          )
                        }
                        options={DELIMITER_OPTIONS}
                      />
                      <Select
                        label="Text encoding"
                        value={encodingOpt}
                        disabled={reparsing}
                        onChange={(e) =>
                          void handleCsvOptionChange(
                            delimiterOpt,
                            e.target.value as EncodingOption,
                          )
                        }
                        options={ENCODING_OPTIONS}
                      />
                    </div>
                  )}
                </div>
              )}

              {inspection.warnings.length > 0 && (
                <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5">
                  <p className="flex items-center gap-2 text-[14px] font-medium text-[var(--ink)]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--cat-differs-ink)]" />
                    <span>Detection notices ({inspection.warnings.length})</span>
                  </p>
                  <ul className="mt-2 space-y-1 text-[13px] text-[var(--text-2)]">
                    {inspection.warnings.map((w) => (
                      <li key={w.id} className="wrap-anywhere">
                        • {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Click any row to set header row */}
          {step === 2 && currentSheetCandidate && (
            <div className="space-y-3">
              {selectedSheets.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedSheets.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActivePreviewSheet(name)}
                      className={[
                        'min-h-[44px] sm:min-h-[36px] rounded-[var(--radius-pill)] border px-3 text-[13px] font-medium cursor-pointer',
                        activePreviewSheet === name
                          ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                      ].join(' ')}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                <p className="text-[var(--text-2)]">
                  Click any row below to designate it as the column header row.
                </p>
                <Badge tone="accent" showIcon={false}>
                  Row {activeHeaderIdx + 1} selected
                  {activeHeaderIdx === currentSheetCandidate.suggestedHeaderRow
                    ? ' (auto-detected)'
                    : ''}
                </Badge>
              </div>

              <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] overflow-hidden">
                <div className="scroll-fade-x-inner max-h-[40dvh] overflow-y-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <tbody>
                      {currentSheetCandidate.previewRows.map((row, rowIdx) => {
                        const isHeader = rowIdx === activeHeaderIdx;
                        const isAboveHeader = rowIdx < activeHeaderIdx;
                        return (
                          <tr
                            key={rowIdx}
                            onClick={() =>
                              handleSelectHeaderRow(currentSheetCandidate.sheetName, rowIdx)
                            }
                            className={[
                              'cursor-pointer border-b border-[var(--line)] transition-colors',
                              isHeader
                                ? 'bg-[var(--lime-soft)] font-medium text-[var(--ink)]'
                                : isAboveHeader
                                  ? 'bg-[var(--paper-2)] text-[var(--text-3)]'
                                  : 'hover:bg-[var(--row-hover)] text-[var(--ink)]',
                            ].join(' ')}
                          >
                            <td className="w-12 border-r border-[var(--line)] px-2.5 py-2.5 font-mono text-[12px] tabular-nums">
                              {rowIdx + 1}
                            </td>
                            {Array.from(
                              { length: Math.min(8, Math.max(1, currentSheetCandidate.estimatedCols)) },
                              (_, colIdx) => {
                                const val = row[colIdx];
                                return (
                                  <td
                                    key={colIdx}
                                    className="max-w-[160px] truncate border-r border-[var(--line)] px-2.5 py-2.5"
                                  >
                                    {val === null || val === undefined ? (
                                      <span className="text-[var(--text-3)]">—</span>
                                    ) : (
                                      String(val)
                                    )}
                                  </td>
                                );
                              },
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Review warnings & resolve empty/duplicate headers */}
          {step === 3 && currentSheetCandidate && (
            <div className="space-y-4">
              {selectedSheets.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedSheets.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActivePreviewSheet(name)}
                      className={[
                        'min-h-[44px] sm:min-h-[36px] rounded-[var(--radius-pill)] border px-3 text-[13px] font-medium cursor-pointer',
                        activePreviewSheet === name
                          ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                      ].join(' ')}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 py-2.5 text-[14px]">
                <span className="font-medium text-[var(--ink)]">
                  {currentSheetCandidate.sheetName}:{' '}
                  {Math.max(0, currentSheetCandidate.estimatedRows - activeHeaderIdx - 1).toLocaleString()}{' '}
                  data rows
                </span>
                <span className="text-[var(--text-2)]">
                  {activeHeaderList.length} column headers (editable)
                </span>
              </div>

              <div className="max-h-[250px] space-y-2 overflow-y-auto pr-1">
                {activeHeaderList.map((col) => (
                  <div
                    key={col.position}
                    className="flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] p-2.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-center gap-2 sm:w-44 shrink-0">
                      <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                        C{col.position + 1}
                      </span>
                      {col.issue === 'empty' ? (
                        <Badge tone="missing-key" showIcon={false}>
                          Empty header
                        </Badge>
                      ) : col.issue === 'duplicate' ? (
                        <Badge tone="duplicate" showIcon={false}>
                          Duplicate
                        </Badge>
                      ) : (
                        <Badge tone="neutral" showIcon={false}>
                          Header OK
                        </Badge>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Input
                        aria-label={`Column ${col.position + 1} name`}
                        value={col.resolvedName}
                        onChange={(e) =>
                          handleRenameHeader(
                            currentSheetCandidate.sheetName,
                            col.position,
                            e.target.value,
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {finalizing && (
            <ProgressBar
              value={finalizeProgress}
              label="Building columnar workspace..."
              showValue
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
            <Button
              variant="ghost"
              size="md"
              disabled={finalizing}
              onClick={step === 1 ? handleClose : () => setStep((s) => (s === 3 ? 2 : 1))}
              leadingIcon={step > 1 ? <ChevronLeft className="h-4 w-4" /> : undefined}
            >
              {step === 1 ? 'Cancel' : 'Back'}
            </Button>

            {step < 3 ? (
              <Button
                variant="primary"
                size="md"
                disabled={selectedSheets.length === 0 || reparsing}
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                trailingIcon={<ChevronRight className="h-4 w-4" />}
              >
                Continue
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                loading={finalizing}
                disabled={selectedSheets.length === 0}
                onClick={() => void handleFinalize()}
              >
                Import into workspace
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
