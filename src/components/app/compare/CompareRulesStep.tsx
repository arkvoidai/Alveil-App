import { useMemo } from 'react';
import { Banknote, Info } from 'lucide-react';
import type { DateFormatPattern } from '../../../engine/cleaning/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import type {
  ComparisonColumnRule,
  ComparisonRuleMode,
  KeyPartConfig,
  MappedColumnPair,
} from '../../../engine/reconciliation/types';
import { Badge, Card, Input, Select, Switch, Tooltip } from '../../ui';
import { createDefaultComparisonRule, findColumnById } from './utils';

export interface CompareRulesStepProps {
  leftDataset: ColumnarDataset;
  rightDataset: ColumnarDataset;
  mappings: MappedColumnPair[];
  keyParts: KeyPartConfig[];
  comparisons: ComparisonColumnRule[];
  advancedMode: boolean;
  onChangeComparisons: (next: ComparisonColumnRule[]) => void;
}

const RULE_OPTIONS: Array<{ value: ComparisonRuleMode; label: string }> = [
  { value: 'exact', label: 'Exact match' },
  { value: 'ignore-capitals', label: 'Ignore capitals' },
  { value: 'ignore-spaces', label: 'Ignore extra spaces' },
  { value: 'number-tolerance', label: 'Number with tolerance' },
  { value: 'date-format', label: 'Date with explicit format' },
];

const DATE_FORMATS: Array<{ value: DateFormatPattern; label: string }> = [
  { value: 'auto-strict', label: 'Strict auto (ISO or US slash)' },
  { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD' },
  { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
  { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY' },
  { value: 'DD-MM-YYYY', label: 'DD-MM-YYYY' },
  { value: 'MM-DD-YYYY', label: 'MM-DD-YYYY' },
  { value: 'MMM DD, YYYY', label: 'MMM DD, YYYY' },
  { value: 'EXCEL_SERIAL', label: 'Excel serial number' },
];

export function CompareRulesStep({
  leftDataset,
  rightDataset,
  mappings,
  keyParts,
  comparisons,
  advancedMode,
  onChangeComparisons,
}: CompareRulesStepProps) {
  const keyMappingIds = useMemo(
    () => new Set(keyParts.map((k) => k.mappingId)),
    [keyParts],
  );

  const nonKeyMappings = useMemo(
    () => mappings.filter((m) => !keyMappingIds.has(m.id)),
    [mappings, keyMappingIds],
  );

  const comparisonByMappingId = useMemo(() => {
    const map = new Map<string, ComparisonColumnRule>();
    for (const c of comparisons) {
      map.set(c.mappingId, c);
    }
    return map;
  }, [comparisons]);

  const toggleMapping = (pair: MappedColumnPair, enabled: boolean) => {
    if (!enabled) {
      onChangeComparisons(comparisons.filter((c) => c.mappingId !== pair.id));
      return;
    }
    const leftCol = findColumnById(leftDataset, pair.leftColumnId);
    const rightCol = findColumnById(rightDataset, pair.rightColumnId);
    if (!leftCol || !rightCol) {
      return;
    }
    const nextRule = createDefaultComparisonRule(pair, leftCol, rightCol);
    onChangeComparisons([...comparisons, nextRule]);
  };

  const updateRule = (
    mappingId: string,
    patch: Partial<ComparisonColumnRule>,
  ) => {
    onChangeComparisons(
      comparisons.map((c) =>
        c.mappingId === mappingId ? { ...c, ...patch } : c,
      ),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[20px] font-medium tracking-tight text-[var(--ink)]">
              Choose what to compare
            </h2>
            <Tooltip content="For records that share the same ID, check whether values in these columns agree or differ. Money columns never assume currency conversion.">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--paper-2)] text-[var(--text-2)]">
                <Info className="h-4 w-4" aria-hidden="true" />
              </span>
            </Tooltip>
          </div>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Pick which linked columns should be checked once an ID matches, and set any rounding allowance. Leave all off to check ID presence only.
          </p>
        </div>

        <Badge tone="neutral" showIcon={false}>
          {comparisons.length} {comparisons.length === 1 ? 'column' : 'columns'} checked
        </Badge>
      </div>

      {nonKeyMappings.length === 0 ? (
        <Card radius="md" elevation={1} surface="subtle" padding="lg">
          <p className="text-[15px] font-medium text-[var(--ink)]">
            No extra linked columns to compare
          </p>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Link additional columns (like Amount, Date, or Vendor) in Match columns if you want Alveil to report value differences. Otherwise, the comparison checks matching IDs and missing records.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {nonKeyMappings.map((pair) => {
            const leftCol = findColumnById(leftDataset, pair.leftColumnId);
            const rightCol = findColumnById(rightDataset, pair.rightColumnId);
            if (!leftCol || !rightCol) {
              return null;
            }
            const activeRule = comparisonByMappingId.get(pair.id);
            const enabled = Boolean(activeRule);
            const hasMoneyNotice = activeRule?.looksLikeMoney;

            return (
              <Card key={pair.id} radius="md" elevation={1} padding="md">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Switch
                      checked={enabled}
                      onCheckedChange={(val) => toggleMapping(pair, val)}
                      label={`${pair.leftColumnName} ↔ ${pair.rightColumnName}`}
                      description={
                        enabled
                          ? 'Included in field-by-field comparison'
                          : 'Skipped during comparison'
                      }
                    />
                  </div>

                  {enabled && activeRule && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="min-w-[210px]">
                        <Select
                          aria-label={`Comparison rule for ${pair.leftColumnName}`}
                          value={activeRule.rule}
                          onChange={(e) =>
                            updateRule(pair.id, {
                              rule: e.target.value as ComparisonRuleMode,
                            })
                          }
                          options={RULE_OPTIONS}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {enabled && activeRule && activeRule.rule === 'number-tolerance' && (
                  <div className="mt-4 space-y-3 border-t border-[var(--line)] pt-4">
                    <div className="grid auto-rows-auto gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Select
                        label={advancedMode ? 'Tolerance type' : 'Allowance type'}
                        value={activeRule.toleranceKind}
                        onChange={(e) =>
                          updateRule(pair.id, {
                            toleranceKind: e.target.value as 'absolute' | 'relative',
                          })
                        }
                        options={[
                          { value: 'absolute', label: 'Absolute amount (e.g. 0.01)' },
                          { value: 'relative', label: 'Relative ratio (e.g. 0.01 = 1%)' },
                        ]}
                      />

                      <Input
                        label={
                          activeRule.toleranceKind === 'absolute'
                            ? 'Allowed difference'
                            : 'Allowed ratio (0.01 = 1%)'
                        }
                        type="number"
                        step="any"
                        min="0"
                        value={String(activeRule.toleranceValue)}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          updateRule(pair.id, {
                            toleranceValue:
                              Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
                          });
                        }}
                      />

                      <Select
                        label="Thousands separator"
                        value={activeRule.thousandsSeparator}
                        onChange={(e) =>
                          updateRule(pair.id, {
                            thousandsSeparator: e.target.value as ',' | '.' | ' ' | 'none',
                          })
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
                        value={activeRule.decimalSeparator}
                        onChange={(e) =>
                          updateRule(pair.id, {
                            decimalSeparator: e.target.value as '.' | ',',
                          })
                        }
                        options={[
                          { value: '.', label: 'Dot (.)' },
                          { value: ',', label: 'Comma (,)' },
                        ]}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <Switch
                        checked={activeRule.stripCurrency}
                        onCheckedChange={(val) =>
                          updateRule(pair.id, { stripCurrency: val })
                        }
                        label="Ignore currency symbol when reading numbers"
                        description="Reads $1,250.00 as 1250.00 without converting currencies"
                      />

                      {hasMoneyNotice && (
                        <div className="inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line-strong)] bg-[var(--paper-2)] px-3 py-2 text-[13px] text-[var(--ink)]">
                          <Banknote className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
                          <span>
                            Contains money values — currency/units are not converted
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {enabled && activeRule && activeRule.rule === 'date-format' && (
                  <div className="mt-4 border-t border-[var(--line)] pt-4 sm:max-w-[320px]">
                    <Select
                      label="Expected date format"
                      value={activeRule.dateSourceFormat}
                      onChange={(e) =>
                        updateRule(pair.id, {
                          dateSourceFormat: e.target.value as DateFormatPattern,
                        })
                      }
                      options={DATE_FORMATS}
                    />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
