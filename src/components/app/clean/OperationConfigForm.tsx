import { useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ColumnId } from '../../../engine/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import type {
  CandidateDateFormatStat,
  CleaningOperationType,
  CleaningPreviewResult,
  DateFormatPattern,
  DerivedRule,
  DuplicateGroup,
} from '../../../engine/cleaning/types';
import { Badge, Button, Input, Select, Switch } from '../../ui';
import { getOperationMeta } from './operationCatalog';

export interface OperationConfigFormProps {
  dataset: ColumnarDataset;
  operationType: CleaningOperationType;
  targetColumnIds: ColumnId[];
  onChangeTargetColumnIds: (ids: ColumnId[]) => void;
  config: Record<string, unknown>;
  onChangeConfig: (next: Record<string, unknown>) => void;
  preview: CleaningPreviewResult | null;
  emptyColumnsConfirmed: boolean;
  onChangeEmptyColumnsConfirmed: (checked: boolean) => void;
}

const DEFAULT_PLACEHOLDER_TOKENS = ['NULL', 'N/A', 'NONE', '-', 'N.A.', '--'];

export function OperationConfigForm({
  dataset,
  operationType,
  targetColumnIds,
  onChangeTargetColumnIds,
  config,
  onChangeConfig,
  preview,
  emptyColumnsConfirmed,
  onChangeEmptyColumnsConfirmed,
}: OperationConfigFormProps) {
  const meta = getOperationMeta(operationType);
  const [customTokenInput, setCustomTokenInput] = useState('');
  const [dragColId, setDragColId] = useState<ColumnId | null>(null);

  const toggleTargetColumn = (colId: ColumnId) => {
    if (meta.targetMode === 'single-column') {
      onChangeTargetColumnIds([colId]);
      if (operationType === 'rename-column') {
        const col = dataset.meta.columns.find((c) => c.id === colId);
        onChangeConfig({ ...config, newName: col?.displayName ?? '' });
      }
      return;
    }
    if (targetColumnIds.includes(colId)) {
      const next = targetColumnIds.filter((id) => id !== colId);
      if (meta.targetMode === 'multi-column' && next.length === 0) {
        return;
      }
      onChangeTargetColumnIds(next);
    } else {
      onChangeTargetColumnIds([...targetColumnIds, colId]);
    }
  };

  const selectAllColumns = () => {
    onChangeTargetColumnIds(dataset.meta.columns.map((c) => c.id));
  };

  const updateConfig = (patch: Record<string, unknown>) => {
    onChangeConfig({ ...config, ...patch });
  };

  const candidateFormats: CandidateDateFormatStat[] = preview?.candidateDateFormats ?? [];
  const duplicateGroups: DuplicateGroup[] = preview?.duplicateGroups ?? [];

  return (
    <div className="space-y-4">
      <div>
        <div className="text-[12px] font-medium text-[var(--text-3)]">
          {meta.group}
        </div>
        <h3 className="font-display text-[18px] font-semibold text-[var(--ink)]">
          {meta.label}
        </h3>
        <p className="mt-0.5 text-[14px] sm:text-[13px] text-[var(--text-2)]">{meta.shortDesc}</p>
      </div>

      {/* Column Target Picker */}
      {meta.targetMode !== 'dataset' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[var(--ink)]">
              {meta.targetMode === 'single-column'
                ? 'Target column'
                : meta.targetMode === 'optional-multi-column'
                  ? 'Key columns (optional)'
                  : 'Target columns'}
            </span>
            {meta.targetMode !== 'single-column' && (
              <button
                type="button"
                onClick={selectAllColumns}
                className="min-h-[36px] px-1 text-[13px] font-medium text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)] cursor-pointer"
              >
                Select all ({dataset.meta.columns.length})
              </button>
            )}
          </div>

          {meta.targetMode === 'single-column' ? (
            <Select
              aria-label="Target column"
              label=""
              value={targetColumnIds[0] ?? dataset.meta.columns[0]?.id ?? ''}
              onChange={(e) => toggleTargetColumn(e.target.value as ColumnId)}
              options={dataset.meta.columns.map((c) => ({
                value: c.id,
                label: `${c.displayName} (${c.confirmedType ?? c.inferredType})`,
              }))}
            />
          ) : (
            <div className="flex max-h-[144px] flex-wrap gap-1.5 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-2">
              {dataset.meta.columns.map((col) => {
                const selected = targetColumnIds.includes(col.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => toggleTargetColumn(col.id)}
                    className={[
                      'inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-[var(--radius-pill)] border px-3 py-1 text-[13px] sm:text-[12px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)] hover:border-[var(--line-strong)]',
                    ].join(' ')}
                  >
                    <span className="truncate max-w-[140px]">{col.displayName}</span>
                    <span className="font-mono text-[11px] opacity-75">
                      {col.confirmedType ?? col.inferredType}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Operation-specific forms */}
      {operationType === 'trim' && (
        <Select
          label="Trim edges"
          value={String(config.mode ?? 'both')}
          onChange={(e) => updateConfig({ mode: e.target.value })}
          options={[
            { value: 'both', label: 'Leading & trailing whitespace' },
            { value: 'leading', label: 'Leading whitespace only' },
            { value: 'trailing', label: 'Trailing whitespace only' },
          ]}
        />
      )}

      {operationType === 'collapse-whitespace' && (
        <Switch
          label="Also normalize line breaks to single spaces"
          description="Turns tabs, newlines, and double spaces into one regular space."
          checked={Boolean(config.collapseNewlines ?? true)}
          onCheckedChange={(checked) => updateConfig({ collapseNewlines: checked })}
        />
      )}

      {operationType === 'change-case' && (
        <Select
          label="Target casing"
          value={String(config.mode ?? 'title')}
          onChange={(e) => updateConfig({ mode: e.target.value })}
          options={[
            { value: 'title', label: 'Title Case (Acme Holdings Ltd)' },
            { value: 'lower', label: 'lowercase (acme holdings ltd)' },
            { value: 'upper', label: 'UPPERCASE (ACME HOLDINGS LTD)' },
            { value: 'sentence', label: 'Sentence case (Acme holdings ltd)' },
          ]}
        />
      )}

      {operationType === 'unicode-normalize' && (
        <Select
          label="Normalization form"
          hint="Use NFC for standard composed accents; use NFKC to also fold compatibility glyphs (like ﬁ → fi)."
          value={String(config.form ?? 'NFC')}
          onChange={(e) => updateConfig({ form: e.target.value })}
          options={[
            { value: 'NFC', label: 'NFC — Canonical composition (recommended)' },
            { value: 'NFKC', label: 'NFKC — Compatibility decomposition + composition' },
          ]}
        />
      )}

      {operationType === 'remove-characters' && (
        <div className="space-y-3">
          <Select
            label="Removal rule"
            value={String(config.mode ?? 'preset')}
            onChange={(e) => updateConfig({ mode: e.target.value })}
            options={[
              { value: 'preset', label: 'Built-in character preset' },
              { value: 'custom-chars', label: 'Exact list of characters' },
              { value: 'regex', label: 'Safe regular expression' },
            ]}
          />

          {String(config.mode ?? 'preset') === 'preset' && (
            <Select
              label="Character preset"
              value={String(config.preset ?? 'punctuation')}
              onChange={(e) => updateConfig({ preset: e.target.value })}
              options={[
                { value: 'punctuation', label: 'Punctuation marks' },
                { value: 'digits', label: 'Numeric digits (0–9)' },
                { value: 'non-ascii', label: 'Non-ASCII characters' },
                { value: 'control', label: 'Invisible control characters' },
              ]}
            />
          )}

          {String(config.mode) === 'custom-chars' && (
            <Input
              label="Characters to remove"
              placeholder="e.g. #$*"
              hint="Every character typed here will be stripped verbatim."
              value={String(config.customChars ?? '')}
              onChange={(e) => updateConfig({ customChars: e.target.value })}
            />
          )}

          {String(config.mode) === 'regex' && (
            <Input
              label="Safe regex pattern"
              placeholder="e.g. [\[\]()]"
              hint="Length-limited and guarded against nested quantifiers."
              value={String(config.regexPattern ?? '')}
              onChange={(e) => updateConfig({ regexPattern: e.target.value })}
            />
          )}
        </div>
      )}

      {operationType === 'find-replace' && (
        <div className="space-y-3">
          <Input
            label="Find"
            placeholder="Text or pattern to match"
            value={String(config.find ?? '')}
            onChange={(e) => updateConfig({ find: e.target.value })}
          />
          <Input
            label="Replace with"
            placeholder="Leave empty to delete matches"
            value={String(config.replace ?? '')}
            onChange={(e) => updateConfig({ replace: e.target.value })}
          />
          <div className="space-y-2.5 pt-1">
            <Switch
              label="Use safe regex"
              checked={Boolean(config.useRegex ?? false)}
              onCheckedChange={(checked) => updateConfig({ useRegex: checked })}
            />
            <Switch
              label="Match case exactly"
              checked={Boolean(config.caseSensitive ?? false)}
              onCheckedChange={(checked) => updateConfig({ caseSensitive: checked })}
            />
            <Switch
              label="Replace all occurrences in cell"
              checked={Boolean(config.replaceAll ?? true)}
              onCheckedChange={(checked) => updateConfig({ replaceAll: checked })}
            />
          </div>
        </div>
      )}

      {operationType === 'normalize-placeholders' && (() => {
        const currentTokens = Array.isArray(config.tokens)
          ? (config.tokens as string[])
          : ['NULL', 'N/A', 'NONE', '-'];
        const toggleToken = (tok: string) => {
          const next = currentTokens.includes(tok)
            ? currentTokens.filter((t) => t !== tok)
            : [...currentTokens, tok];
          updateConfig({ tokens: next });
        };
        const addCustomToken = () => {
          const trimmed = customTokenInput.trim();
          if (!trimmed) {
            return;
          }
          if (!currentTokens.includes(trimmed)) {
            updateConfig({ tokens: [...currentTokens, trimmed] });
          }
          setCustomTokenInput('');
        };
        return (
          <div className="space-y-3">
            <div>
              <span className="text-[13px] font-medium text-[var(--ink)]">
                Placeholder values to match
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {Array.from(new Set([...DEFAULT_PLACEHOLDER_TOKENS, ...currentTokens])).map(
                  (tok) => {
                    const active = currentTokens.includes(tok);
                    return (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => toggleToken(tok)}
                        className={[
                          'min-h-[38px] sm:min-h-[34px] rounded-[var(--radius-pill)] border px-3 font-mono text-[12px] cursor-pointer',
                          active
                            ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)] font-medium'
                            : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                        ].join(' ')}
                      >
                        {tok}
                      </button>
                    );
                  },
                )}
              </div>
            </div>

            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  label="Add custom placeholder"
                  placeholder="e.g. TBD"
                  value={customTokenInput}
                  onChange={(e) => setCustomTokenInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomToken();
                    }
                  }}
                />
              </div>
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<Plus className="h-4 w-4" />}
                onClick={addCustomToken}
              >
                Add
              </Button>
            </div>

            <Select
              label="Handling"
              value={String(config.action ?? 'to-empty')}
              onChange={(e) => updateConfig({ action: e.target.value })}
              options={[
                { value: 'to-empty', label: 'Convert matching placeholders to empty cell' },
                { value: 'keep', label: 'Keep existing placeholder values as-is' },
              ]}
            />
            <Switch
              label="Case-sensitive match"
              checked={Boolean(config.caseSensitive ?? false)}
              onCheckedChange={(checked) => updateConfig({ caseSensitive: checked })}
            />
          </div>
        );
      })()}

      {operationType === 'remove-blank-rows' && (
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5 text-[14px] sm:text-[13px] text-[var(--text-2)]">
          Scans all {dataset.meta.columns.length} columns and moves any row where every cell is empty or whitespace into the{' '}
          <strong className="font-medium text-[var(--ink)]">Removed rows</strong> tray.
        </div>
      )}

      {operationType === 'remove-empty-columns' && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/25 bg-[var(--cat-differs-bg)] p-3.5 text-[14px] sm:text-[13px] text-[var(--cat-differs-ink)]">
            Removing columns alters the table structure. You can undo or jump back in History at any time, and this requires explicit confirmation below.
          </div>
          <label className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] px-3 py-2 text-[14px] sm:text-[13px] text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={emptyColumnsConfirmed}
              onChange={(e) => onChangeEmptyColumnsConfirmed(e.target.checked)}
              className="h-4 w-4 accent-[var(--ink)]"
            />
            <span>Confirm removal of all 100% empty columns</span>
          </label>
        </div>
      )}

      {operationType === 'deduplicate' && (
        <div className="space-y-3">
          <Select
            label="Duplicate detection scope"
            value={String(config.scope ?? 'all-columns')}
            onChange={(e) => updateConfig({ scope: e.target.value })}
            options={[
              { value: 'all-columns', label: 'Exact match across all columns' },
              {
                value: 'selected-columns',
                label: `Match on selected columns (${targetColumnIds.length || 'none'})`,
              },
            ]}
          />

          <Select
            label="Resolution rule"
            value={String(config.resolution ?? 'keep-first')}
            onChange={(e) => updateConfig({ resolution: e.target.value })}
            options={[
              { value: 'keep-first', label: 'Keep first occurrence in each group' },
              { value: 'keep-last', label: 'Keep last occurrence in each group' },
              { value: 'manual', label: 'Manual per-group row selection' },
            ]}
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[var(--ink)]">
                Duplicate groups detected ({duplicateGroups.length})
              </span>
              <span className="text-[var(--text-3)]">Deleted rows move to tray</span>
            </div>

            {duplicateGroups.length === 0 ? (
              <p className="rounded-[var(--radius-control)] border border-dashed border-[var(--line)] px-3 py-4 text-center text-[13px] text-[var(--text-2)]">
                No duplicate groups found for this scope.
              </p>
            ) : (
              <div className="max-h-[210px] space-y-2 overflow-y-auto pr-0.5">
                {duplicateGroups.slice(0, 30).map((group) => {
                  const isManual = String(config.resolution) === 'manual';
                  const manualMap = (config.manualKeepByGroup ?? {}) as Record<
                    string,
                    number[]
                  >;
                  const chosenKeepList = manualMap[group.groupKey] ?? [
                    group.originalRowIndices[0]!,
                  ];

                  return (
                    <div
                      key={group.groupKey}
                      className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-2.5 text-[13px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-[var(--ink)]">
                          {group.previewLabel || '(blank key)'}
                        </span>
                        <Badge tone="ambiguous" showIcon={false} className="shrink-0">
                          {group.originalRowIndices.length} rows
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {group.originalRowIndices.map((origIdx) => {
                          const kept =
                            isManual
                              ? chosenKeepList.includes(origIdx)
                              : String(config.resolution) === 'keep-last'
                                ? origIdx ===
                                  group.originalRowIndices[group.originalRowIndices.length - 1]
                                : origIdx === group.originalRowIndices[0];

                          if (!isManual) {
                            return (
                              <span
                                key={origIdx}
                                className={[
                                  'rounded-[var(--radius-pill)] px-2.5 py-0.5 font-mono text-[11px]',
                                  kept
                                    ? 'bg-[var(--cat-match-bg)] text-[var(--cat-match-ink)] font-medium'
                                    : 'bg-[var(--white)] text-[var(--text-3)] line-through border border-[var(--line)]',
                                ].join(' ')}
                              >
                                Row {origIdx + 1} {kept ? '· keep' : ''}
                              </span>
                            );
                          }

                          return (
                            <button
                              key={origIdx}
                              type="button"
                              onClick={() => {
                                updateConfig({
                                  manualKeepByGroup: {
                                    ...manualMap,
                                    [group.groupKey]: [origIdx],
                                  },
                                });
                              }}
                              className={[
                                'min-h-[36px] sm:min-h-[30px] rounded-[var(--radius-pill)] border px-2.5 font-mono text-[12px] cursor-pointer',
                                kept
                                  ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)] font-medium'
                                  : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                              ].join(' ')}
                            >
                              {kept ? 'Keep ' : ''}Row {origIdx + 1}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {operationType === 'standardize-number' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Select
              label="Thousands separator"
              value={String(config.thousandsSeparator ?? ',')}
              onChange={(e) => updateConfig({ thousandsSeparator: e.target.value })}
              options={[
                { value: ',', label: 'Comma (,)' },
                { value: '.', label: 'Period (.)' },
                { value: ' ', label: 'Space ( )' },
                { value: 'none', label: 'None' },
              ]}
            />
            <Select
              label="Decimal separator"
              value={String(config.decimalSeparator ?? '.')}
              onChange={(e) => updateConfig({ decimalSeparator: e.target.value })}
              options={[
                { value: '.', label: 'Period (.)' },
                { value: ',', label: 'Comma (,)' },
              ]}
            />
          </div>

          <Select
            label="Output format"
            value={String(config.outputMode ?? 'number')}
            onChange={(e) => updateConfig({ outputMode: e.target.value })}
            options={[
              { value: 'number', label: 'Numeric value (preserves exact precision)' },
              { value: 'fixed-2', label: 'Fixed 2 decimal places (currency)' },
            ]}
          />

          <Switch
            label="Strip currency symbols & accounting parentheses"
            description="Converts $(1,250.50) or €99,00 cleanly; keeps ambiguous/ID strings unchanged."
            checked={Boolean(config.stripCurrency ?? true)}
            onCheckedChange={(checked) => updateConfig({ stripCurrency: checked })}
          />
        </div>
      )}

      {operationType === 'standardize-date' && (
        <div className="space-y-3">
          {candidateFormats.length > 0 && (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-2.5 space-y-1.5">
              <div className="text-[12px] font-medium text-[var(--text-3)]">
                Detected date formats in first target column
              </div>
              <div className="flex flex-wrap gap-1.5">
                {candidateFormats.map((stat) => (
                  <button
                    key={stat.format}
                    type="button"
                    onClick={() => updateConfig({ sourceFormat: stat.format })}
                    className={[
                      'inline-flex min-h-[36px] sm:min-h-[30px] items-center gap-1.5 rounded-[var(--radius-pill)] border px-2.5 py-1 text-[12px] cursor-pointer',
                      config.sourceFormat === stat.format
                        ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)] font-medium'
                        : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                    ].join(' ')}
                  >
                    <span className="font-mono">{stat.format}</span>
                    <span className="text-[var(--text-3)]">· {stat.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <Select
            label="Source format"
            hint="Ambiguous dates like 03/04/2025 are flagged under Auto-strict instead of guessing."
            value={String(config.sourceFormat ?? 'auto-strict')}
            onChange={(e) =>
              updateConfig({ sourceFormat: e.target.value as DateFormatPattern })
            }
            options={[
              { value: 'auto-strict', label: 'Auto-strict (flag ambiguous DD/MM vs MM/DD)' },
              { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (ISO 8601)' },
              { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY (US month-first)' },
              { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (day-first)' },
              { value: 'DD-MM-YYYY', label: 'DD-MM-YYYY' },
              { value: 'MM-DD-YYYY', label: 'MM-DD-YYYY' },
              { value: 'MMM DD, YYYY', label: 'MMM DD, YYYY (e.g. Jan 15, 2025)' },
              { value: 'EXCEL_SERIAL', label: 'Excel serial number (1900 epoch)' },
            ]}
          />

          <Select
            label="Target format"
            value={String(config.targetFormat ?? 'YYYY-MM-DD')}
            onChange={(e) => updateConfig({ targetFormat: e.target.value })}
            options={[
              { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (ISO 8601 recommended)' },
              { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
              { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY' },
              { value: 'DD-MM-YYYY', label: 'DD-MM-YYYY' },
              { value: 'MM-DD-YYYY', label: 'MM-DD-YYYY' },
              { value: 'MMM DD, YYYY', label: 'MMM DD, YYYY' },
            ]}
          />
        </div>
      )}

      {operationType === 'rename-column' && (
        <Input
          label="New column header"
          value={String(config.newName ?? '')}
          onChange={(e) => updateConfig({ newName: e.target.value })}
          placeholder="Enter unique column header"
        />
      )}

      {operationType === 'reorder-columns' && (() => {
        const currentOrder = (
          Array.isArray(config.orderedColumnIds)
            ? (config.orderedColumnIds as ColumnId[])
            : dataset.meta.columns.map((c) => c.id)
        ).filter((id) => Boolean(dataset.columnsById[id]));

        const moveItem = (idx: number, delta: -1 | 1) => {
          const targetIdx = idx + delta;
          if (targetIdx < 0 || targetIdx >= currentOrder.length) {
            return;
          }
          const copy = [...currentOrder];
          const [moved] = copy.splice(idx, 1);
          copy.splice(targetIdx, 0, moved!);
          updateConfig({ orderedColumnIds: copy });
        };

        const handleDropOn = (targetId: ColumnId) => {
          if (!dragColId || dragColId === targetId) {
            return;
          }
          const from = currentOrder.indexOf(dragColId);
          const to = currentOrder.indexOf(targetId);
          if (from === -1 || to === -1) {
            return;
          }
          const copy = [...currentOrder];
          const [moved] = copy.splice(from, 1);
          copy.splice(to, 0, moved!);
          updateConfig({ orderedColumnIds: copy });
          setDragColId(null);
        };

        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[var(--ink)]">Column order</span>
              <span className="text-[var(--text-3)]">Drag or use buttons</span>
            </div>
            <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-0.5">
              {currentOrder.map((colId, idx) => {
                const col = dataset.meta.columns.find((c) => c.id === colId);
                if (!col) {
                  return null;
                }
                return (
                  <div
                    key={colId}
                    draggable
                    onDragStart={() => setDragColId(colId)}
                    onDragOver={(e: DragEvent<HTMLDivElement>) => e.preventDefault()}
                    onDrop={() => handleDropOn(colId)}
                    className={[
                      'flex items-center justify-between gap-2 rounded-[var(--radius-control)] border bg-[var(--white)] px-2.5 py-1.5 text-[13px]',
                      dragColId === colId
                        ? 'border-[var(--ink)] opacity-60'
                        : 'border-[var(--line)]',
                    ].join(' ')}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <GripVertical
                        className="h-4 w-4 shrink-0 text-[var(--text-3)] cursor-grab"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                        {idx + 1}.
                      </span>
                      <span className="truncate font-medium text-[var(--ink)]">
                        {col.displayName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move ${col.displayName} up`}
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className="flex min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-[8px] text-[var(--text-2)] hover:bg-[var(--paper-2)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${col.displayName} down`}
                        disabled={idx === currentOrder.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className="flex min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-[8px] text-[var(--text-2)] hover:bg-[var(--paper-2)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {operationType === 'remove-column' && (
        <div className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/25 bg-[var(--cat-only-a-bg)] p-3.5 text-[14px] sm:text-[13px] text-[var(--cat-only-a-ink)]">
          <div className="flex items-center gap-2 font-medium">
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>
              Will exclude {targetColumnIds.length} column{targetColumnIds.length === 1 ? '' : 's'} from derived views and exports.
            </span>
          </div>
          <p className="mt-1 text-[13px] opacity-90">
            Original imported columns remain intact and reversible via Undo.
          </p>
        </div>
      )}

      {operationType === 'derived-column' && (() => {
        const rule = (config.rule ?? {
          kind: 'concatenate',
          sourceColumnIds: dataset.meta.columns.slice(0, 2).map((c) => c.id),
          separator: ' ',
        }) as DerivedRule;

        const firstColId = dataset.meta.columns[0]?.id ?? '';
        const setRule = (nextRule: DerivedRule) => updateConfig({ rule: nextRule });

        const changeRuleKind = (kind: DerivedRule['kind']) => {
          switch (kind) {
            case 'concatenate':
              setRule({
                kind: 'concatenate',
                sourceColumnIds: dataset.meta.columns.slice(0, 2).map((c) => c.id),
                separator: ' ',
              });
              break;
            case 'extract-left':
              setRule({ kind: 'extract-left', sourceColumnId: firstColId, count: 4 });
              break;
            case 'extract-right':
              setRule({ kind: 'extract-right', sourceColumnId: firstColId, count: 4 });
              break;
            case 'split-delimiter':
              setRule({
                kind: 'split-delimiter',
                sourceColumnId: firstColId,
                delimiter: '-',
                partIndex: 0,
              });
              break;
            case 'constant':
              setRule({ kind: 'constant', value: '' });
              break;
            case 'coalesce':
              setRule({
                kind: 'coalesce',
                sourceColumnIds: dataset.meta.columns.slice(0, 2).map((c) => c.id),
                fallback: '',
              });
              break;
          }
        };

        const colOptions = dataset.meta.columns.map((c) => ({
          value: c.id,
          label: c.displayName,
        }));

        return (
          <div className="space-y-3">
            <Input
              label="New column name"
              value={String(config.newColumnName ?? '')}
              onChange={(e) => updateConfig({ newColumnName: e.target.value })}
              placeholder="e.g. account_prefix"
            />
            <Select
              label="Declarative rule (no formula evaluation)"
              value={rule.kind}
              onChange={(e) => changeRuleKind(e.target.value as DerivedRule['kind'])}
              options={[
                { value: 'concatenate', label: 'Concatenate multiple columns' },
                { value: 'extract-left', label: 'Extract left N characters' },
                { value: 'extract-right', label: 'Extract right N characters' },
                { value: 'split-delimiter', label: 'Split by delimiter & pick part' },
                { value: 'coalesce', label: 'First non-empty across columns (coalesce)' },
                { value: 'constant', label: 'Constant value' },
              ]}
            />

            {(rule.kind === 'concatenate' || rule.kind === 'coalesce') && (
              <div className="space-y-2">
                <span className="text-[13px] font-medium text-[var(--ink)]">
                  Source columns (in order)
                </span>
                <div className="flex flex-wrap gap-1.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-2">
                  {dataset.meta.columns.map((col) => {
                    const active = rule.sourceColumnIds.includes(col.id);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? rule.sourceColumnIds.filter((id) => id !== col.id)
                            : [...rule.sourceColumnIds, col.id];
                          setRule({ ...rule, sourceColumnIds: next });
                        }}
                        className={[
                          'min-h-[36px] sm:min-h-[30px] rounded-[var(--radius-pill)] border px-2.5 text-[13px] sm:text-[12px] cursor-pointer',
                          active
                            ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)] font-medium'
                            : 'border-[var(--line)] bg-[var(--white)] text-[var(--text-2)]',
                        ].join(' ')}
                      >
                        {col.displayName}
                      </button>
                    );
                  })}
                </div>
                {rule.kind === 'concatenate' ? (
                  <Input
                    label="Join separator"
                    value={rule.separator}
                    onChange={(e) => setRule({ ...rule, separator: e.target.value })}
                    placeholder="Space, dash, comma..."
                  />
                ) : (
                  <Input
                    label="Fallback value when all are empty"
                    value={rule.fallback}
                    onChange={(e) => setRule({ ...rule, fallback: e.target.value })}
                  />
                )}
              </div>
            )}

            {(rule.kind === 'extract-left' || rule.kind === 'extract-right') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Select
                  label="Source column"
                  value={rule.sourceColumnId}
                  onChange={(e) =>
                    setRule({ ...rule, sourceColumnId: e.target.value as ColumnId })
                  }
                  options={colOptions}
                />
                <Input
                  label="Character count"
                  type="number"
                  min={1}
                  max={256}
                  value={String(rule.count)}
                  onChange={(e) =>
                    setRule({
                      ...rule,
                      count: Math.max(1, Number.parseInt(e.target.value || '1', 10)),
                    })
                  }
                />
              </div>
            )}

            {rule.kind === 'split-delimiter' && (
              <div className="space-y-2.5">
                <Select
                  label="Source column"
                  value={rule.sourceColumnId}
                  onChange={(e) =>
                    setRule({ ...rule, sourceColumnId: e.target.value as ColumnId })
                  }
                  options={colOptions}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Input
                    label="Delimiter"
                    value={rule.delimiter}
                    onChange={(e) => setRule({ ...rule, delimiter: e.target.value })}
                    placeholder="-"
                  />
                  <Input
                    label="Part index (0-based)"
                    type="number"
                    min={0}
                    max={25}
                    value={String(rule.partIndex)}
                    onChange={(e) =>
                      setRule({
                        ...rule,
                        partIndex: Math.max(0, Number.parseInt(e.target.value || '0', 10)),
                      })
                    }
                  />
                </div>
              </div>
            )}

            {rule.kind === 'constant' && (
              <Input
                label="Constant text or code"
                value={rule.value}
                onChange={(e) => setRule({ ...rule, value: e.target.value })}
                placeholder="e.g. Q1-2025"
              />
            )}
          </div>
        );
      })()}

      {operationType === 'confirm-type' && (
        <Select
          label="Confirmed column type"
          hint="Numeric IDs with leading zeros (like 00417) default to Identifier so zeros are never stripped."
          value={String(config.targetType ?? 'string')}
          onChange={(e) => updateConfig({ targetType: e.target.value })}
          options={[
            { value: 'string', label: 'Text (String)' },
            { value: 'number', label: 'Number' },
            { value: 'date', label: 'Date' },
            { value: 'identifier', label: 'Identifier (preserves leading zeros)' },
          ]}
        />
      )}
    </div>
  );
}
