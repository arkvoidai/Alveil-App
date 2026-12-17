import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Info,
  Plus,
  Trash2,
} from 'lucide-react';
import type { DateFormatPattern } from '../../../engine/cleaning/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import {
  cellToDisplayString,
  normalizeKeyPartValue,
} from '../../../engine/reconciliation/normalize';
import type {
  KeyPartConfig,
  KeyPartNormalisation,
  MappedColumnPair,
} from '../../../engine/reconciliation/types';
import { Badge, Button, Card, Select, Switch, Tooltip } from '../../ui';
import { createKeyPartFromPair } from './utils';

export interface IdConfigStepProps {
  leftDataset: ColumnarDataset;
  rightDataset: ColumnarDataset;
  mappings: MappedColumnPair[];
  keyParts: KeyPartConfig[];
  advancedMode: boolean;
  onChangeKeyParts: (next: KeyPartConfig[]) => void;
}

const DATE_FORMAT_OPTIONS: Array<{ value: DateFormatPattern; label: string }> = [
  { value: 'auto-strict', label: 'Strict auto (ISO or US slash)' },
  { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD' },
  { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
  { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY' },
  { value: 'DD-MM-YYYY', label: 'DD-MM-YYYY' },
  { value: 'MM-DD-YYYY', label: 'MM-DD-YYYY' },
  { value: 'MMM DD, YYYY', label: 'MMM DD, YYYY' },
  { value: 'EXCEL_SERIAL', label: 'Excel serial number' },
];

export function IdConfigStep({
  leftDataset,
  rightDataset,
  mappings,
  keyParts,
  advancedMode,
  onChangeKeyParts,
}: IdConfigStepProps) {
  const availableToAdd = useMemo(
    () =>
      mappings.filter(
        (m) => !keyParts.some((k) => k.mappingId === m.id),
      ),
    [mappings, keyParts],
  );

  const updateKeyPartNorm = (
    partId: string,
    updater: (prev: KeyPartNormalisation) => KeyPartNormalisation,
  ) => {
    onChangeKeyParts(
      keyParts.map((part) =>
        part.id === partId
          ? { ...part, normalisation: updater(part.normalisation) }
          : part,
      ),
    );
  };

  const movePart = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= keyParts.length) {
      return;
    }
    const next = [...keyParts];
    const [moved] = next.splice(index, 1);
    if (moved) {
      next.splice(target, 0, moved);
      onChangeKeyParts(next);
    }
  };

  // Live preview of first 8 rows from File A & File B
  const previewRowsA = useMemo(() => {
    const count = Math.min(8, leftDataset.rowCount);
    const out: Array<{
      rowNum: number;
      rawParts: string[];
      normParts: string[];
      issue?: 'MISSING_KEY' | 'INVALID_KEY';
    }> = [];
    for (let r = 0; r < count; r += 1) {
      const rawParts: string[] = [];
      const normParts: string[] = [];
      let issue: 'MISSING_KEY' | 'INVALID_KEY' | undefined;
      for (const kp of keyParts) {
        const storage = leftDataset.columnsById[kp.leftColumnId];
        const raw = storage?.raw[r] ?? null;
        const disp = cellToDisplayString(raw, storage?.displayText?.[r]);
        rawParts.push(disp || '(blank)');
        const res = normalizeKeyPartValue(raw, kp.normalisation);
        if (!res.ok) {
          issue = res.reason;
          normParts.push(res.reason === 'MISSING_KEY' ? '(missing)' : `(invalid: ${res.value})`);
        } else {
          normParts.push(res.value);
        }
      }
      out.push({ rowNum: r + 1, rawParts, normParts, issue });
    }
    return out;
  }, [keyParts, leftDataset]);

  const previewRowsB = useMemo(() => {
    const count = Math.min(8, rightDataset.rowCount);
    const out: Array<{
      rowNum: number;
      rawParts: string[];
      normParts: string[];
      issue?: 'MISSING_KEY' | 'INVALID_KEY';
    }> = [];
    for (let r = 0; r < count; r += 1) {
      const rawParts: string[] = [];
      const normParts: string[] = [];
      let issue: 'MISSING_KEY' | 'INVALID_KEY' | undefined;
      for (const kp of keyParts) {
        const storage = rightDataset.columnsById[kp.rightColumnId];
        const raw = storage?.raw[r] ?? null;
        const disp = cellToDisplayString(raw, storage?.displayText?.[r]);
        rawParts.push(disp || '(blank)');
        const res = normalizeKeyPartValue(raw, kp.normalisation);
        if (!res.ok) {
          issue = res.reason;
          normParts.push(res.reason === 'MISSING_KEY' ? '(missing)' : `(invalid: ${res.value})`);
        } else {
          normParts.push(res.value);
        }
      }
      out.push({ rowNum: r + 1, rawParts, normParts, issue });
    }
    return out;
  }, [keyParts, rightDataset]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[20px] font-medium tracking-tight text-[var(--ink)]">
              Choose the ID
            </h2>
            <Tooltip content="Records are matched strictly by the exact or normalised ID values you configure below. Alveil never guesses fuzzy matches and never matches by row position.">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                <Info className="h-4 w-4" aria-hidden="true" />
              </span>
            </Tooltip>
          </div>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            {advancedMode
              ? 'Select one or more mapped columns as the deterministic composite key. All key normalisation rules start OFF by default.'
              : 'Pick one or more linked columns that identify each record (such as an invoice number). Clean-up helpers start off until you turn them on.'}
          </p>
        </div>

        {availableToAdd.length > 0 && (
          <div className="shrink-0">
            <Select
              aria-label="Add another column to the ID"
              value=""
              onChange={(e) => {
                const pair = availableToAdd.find((m) => m.id === e.target.value);
                if (pair) {
                  onChangeKeyParts([...keyParts, createKeyPartFromPair(pair)]);
                }
              }}
              options={[
                { value: '', label: '+ Add column to ID...' },
                ...availableToAdd.map((m) => ({
                  value: m.id,
                  label: `${m.leftColumnName} ↔ ${m.rightColumnName}`,
                })),
              ]}
            />
          </div>
        )}
      </div>

      {keyParts.length === 0 ? (
        <Card radius="md" elevation={1} surface="subtle" padding="lg">
          <p className="text-[15px] font-medium text-[var(--ink)]">
            No ID column selected yet
          </p>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            {mappings.length === 0
              ? 'Link at least one pair of columns in Match columns first.'
              : 'Pick a linked column below to use as the record ID.'}
          </p>
          {mappings.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {mappings.slice(0, 4).map((m) => (
                <Button
                  key={m.id}
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => onChangeKeyParts([createKeyPartFromPair(m)])}
                >
                  Use {m.leftColumnName} ↔ {m.rightColumnName}
                </Button>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          {keyParts.map((part, idx) => (
            <Card key={part.id} radius="md" elevation={1} padding="md">
              <div className="flex flex-col gap-3 border-b border-[var(--line)] pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="accent" showIcon={false}>
                      ID part {idx + 1}
                    </Badge>
                    <h3 className="text-[16px] font-medium text-[var(--ink)] wrap-anywhere">
                      {part.leftColumnName} ↔ {part.rightColumnName}
                    </h3>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === 0}
                    aria-label={`Move ID part ${idx + 1} up`}
                    onClick={() => movePart(idx, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === keyParts.length - 1}
                    aria-label={`Move ID part ${idx + 1} down`}
                    onClick={() => movePart(idx, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${part.leftColumnName} from ID`}
                    onClick={() =>
                      onChangeKeyParts(keyParts.filter((k) => k.id !== part.id))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid auto-rows-auto gap-4 md:grid-cols-2 lg:grid-cols-3">
                <Switch
                  checked={part.normalisation.trimSpaces}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      trimSpaces: val,
                    }))
                  }
                  label="Trim spaces"
                  description="Remove leading and trailing whitespace"
                />

                <Switch
                  checked={part.normalisation.collapseSpaces}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      collapseSpaces: val,
                    }))
                  }
                  label="Collapse repeated spaces"
                  description="Treat multiple spaces inside text as one"
                />

                <Switch
                  checked={part.normalisation.ignoreCapitals}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      ignoreCapitals: val,
                    }))
                  }
                  label="Ignore capitals"
                  description="Match INV-100 and inv-100 as equal"
                />

                <Switch
                  checked={part.normalisation.removeLeadingZeros}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      removeLeadingZeros: val,
                    }))
                  }
                  label="Remove leading zeros"
                  description="Turns 00417 into 417 when matching"
                />

                <Switch
                  checked={part.normalisation.standardizeNumbers.enabled}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      standardizeNumbers: {
                        ...n.standardizeNumbers,
                        enabled: val,
                      },
                    }))
                  }
                  label="Standardise numbers"
                  description="Parse formatted numbers cleanly"
                />

                <Switch
                  checked={part.normalisation.standardizeDates.enabled}
                  onCheckedChange={(val) =>
                    updateKeyPartNorm(part.id, (n) => ({
                      ...n,
                      standardizeDates: {
                        ...n.standardizeDates,
                        enabled: val,
                      },
                    }))
                  }
                  label="Standardise dates"
                  description="Compare calendar dates in YYYY-MM-DD"
                />
              </div>

              {part.normalisation.removeLeadingZeros && (
                <div className="mt-4 flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--cat-differs-ink)]/25 bg-[var(--cat-differs-bg)] px-3.5 py-2.5 text-[13px] text-[var(--cat-differs-ink)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Leading zeros are being removed during matching (e.g. “00417” becomes “417”). If “00417” and “417” are distinct IDs in your business, turn this off.
                  </span>
                </div>
              )}

              {(part.normalisation.standardizeNumbers.enabled ||
                part.normalisation.standardizeDates.enabled) && (
                <div className="mt-4 grid auto-rows-auto gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
                  {part.normalisation.standardizeNumbers.enabled && (
                    <>
                      <Select
                        label="Thousands separator"
                        value={part.normalisation.standardizeNumbers.thousandsSeparator}
                        onChange={(e) =>
                          updateKeyPartNorm(part.id, (n) => ({
                            ...n,
                            standardizeNumbers: {
                              ...n.standardizeNumbers,
                              thousandsSeparator: e.target.value as ',' | '.' | ' ' | 'none',
                            },
                          }))
                        }
                        options={[
                          { value: ',', label: 'Comma (1,234.56)' },
                          { value: '.', label: 'Period (1.234,56)' },
                          { value: ' ', label: 'Space (1 234.56)' },
                          { value: 'none', label: 'None' },
                        ]}
                      />
                      <Select
                        label="Decimal separator"
                        value={part.normalisation.standardizeNumbers.decimalSeparator}
                        onChange={(e) =>
                          updateKeyPartNorm(part.id, (n) => ({
                            ...n,
                            standardizeNumbers: {
                              ...n.standardizeNumbers,
                              decimalSeparator: e.target.value as '.' | ',',
                            },
                          }))
                        }
                        options={[
                          { value: '.', label: 'Dot (.)' },
                          { value: ',', label: 'Comma (,)' },
                        ]}
                      />
                    </>
                  )}
                  {part.normalisation.standardizeDates.enabled && (
                    <Select
                      label="Date input format"
                      value={part.normalisation.standardizeDates.sourceFormat}
                      onChange={(e) =>
                        updateKeyPartNorm(part.id, (n) => ({
                          ...n,
                          standardizeDates: {
                            ...n.standardizeDates,
                            sourceFormat: e.target.value as DateFormatPattern,
                          },
                        }))
                      }
                      options={DATE_FORMAT_OPTIONS}
                    />
                  )}
                </div>
              )}
            </Card>
          ))}

          {/* Live Preview of First 8 Normalised IDs */}
          <Card radius="md" elevation={1} surface="subtle" padding="md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-medium text-[var(--ink)]">
                  Live ID preview (first 8 rows)
                </h3>
                <p className="text-[13px] text-[var(--text-2)]">
                  Verify how raw IDs look after your selected clean-up toggles before running.
                </p>
              </div>
              <Badge tone="neutral" showIcon={false}>
                {keyParts.length} {keyParts.length === 1 ? 'column' : 'columns'} in ID
              </Badge>
            </div>

            <div className="mt-4 grid auto-rows-auto gap-4 lg:grid-cols-2">
              <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
                <div className="scroll-fade-x-inner">
                  <table className="w-full min-w-[340px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">File A raw</th>
                        <th className="px-3 py-2 font-medium">Normalised ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRowsA.map((r) => (
                        <tr key={r.rowNum} className="border-b border-[var(--line)] last:border-b-0">
                          <td className="px-3 py-2 font-mono text-[var(--text-3)] tabular-nums">
                            {r.rowNum}
                          </td>
                          <td className="px-3 py-2 font-mono text-[var(--text-2)]">
                            {r.rawParts.join(' · ')}
                          </td>
                          <td className="px-3 py-2 font-mono font-medium">
                            {r.issue ? (
                              <span className="text-[var(--cat-only-a-ink)]">
                                {r.normParts.join(' · ')}
                              </span>
                            ) : (
                              <span className="text-[var(--ink)]">
                                {r.normParts.join(' · ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="scroll-fade-x rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)]">
                <div className="scroll-fade-x-inner">
                  <table className="w-full min-w-[340px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">File B raw</th>
                        <th className="px-3 py-2 font-medium">Normalised ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRowsB.map((r) => (
                        <tr key={r.rowNum} className="border-b border-[var(--line)] last:border-b-0">
                          <td className="px-3 py-2 font-mono text-[var(--text-3)] tabular-nums">
                            {r.rowNum}
                          </td>
                          <td className="px-3 py-2 font-mono text-[var(--text-2)]">
                            {r.rawParts.join(' · ')}
                          </td>
                          <td className="px-3 py-2 font-mono font-medium">
                            {r.issue ? (
                              <span className="text-[var(--cat-only-a-ink)]">
                                {r.normParts.join(' · ')}
                              </span>
                            ) : (
                              <span className="text-[var(--ink)]">
                                {r.normParts.join(' · ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
