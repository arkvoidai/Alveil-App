import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calculator,
  Filter,
  HelpCircle,
  Plus,
  SearchCheck,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { OperationPlan, OperationPreview } from '../../../core/engine/Operation';
import {
  ExpressionParseError,
  parseFormulaExpression,
} from '../../../core/ops/expressionParser';
import type {
  FilterConditionNode,
  FilterGroupNode,
  FilterOperator,
} from '../../../core/ops/transformFilterOp';
import type { TransformSortConfig } from '../../../core/ops/transformSortOp';
import type {
  AggregationOpKind,
  TransformAggregateConfig,
} from '../../../core/ops/transformAggregateOp';
import type { TransformLookupConfig } from '../../../core/ops/transformLookupOp';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import type { DatasetId } from '../../../engine/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Segmented,
  Select,
  Switch,
  toast,
} from '../../ui';
import { PreviewTableCard } from '../PreviewTableCard';

type TransformMode = 'filter' | 'sort' | 'aggregate' | 'lookup' | 'compute';
type FilterCombinator = FilterGroupNode['combinator'];
type SortKeySpec = TransformSortConfig['keys'][number];
type AggregationSpec = TransformAggregateConfig['aggregations'][number];
type LookupDuplicatePolicy = TransformLookupConfig['duplicatePolicy'];

function createLeaf(columnId: string): FilterConditionNode {
  return {
    kind: 'condition',
    columnId,
    operator: 'contains',
    value: '',
    caseSensitive: false,
  };
}

function createGroup(columnId: string, combinator: FilterCombinator = 'AND'): FilterGroupNode {
  return {
    kind: 'group',
    combinator,
    children: [createLeaf(columnId)],
  };
}

function FilterGroupEditor({
  group,
  columns,
  depth = 0,
  onChange,
  onRemove,
}: {
  group: FilterGroupNode;
  columns: readonly string[];
  depth?: number;
  onChange: (next: FilterGroupNode) => void;
  onRemove?: () => void;
}) {
  const defaultCol = columns[0] ?? '';

  return (
    <div
      className={[
        'space-y-3 rounded-[var(--radius-control)] border p-3.5',
        depth === 0
          ? 'border-[var(--line-strong)] bg-[var(--surface-2)]'
          : 'border-[var(--line)] bg-[var(--surface)] ml-0 sm:ml-4',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-medium text-[var(--ink-2)]">
            Match
          </span>
          <Segmented<FilterCombinator>
            ariaLabel={`Rule group combinator level ${depth + 1}`}
            surface="dark"
            value={group.combinator}
            onChange={(comb) => onChange({ ...group, combinator: comb })}
            options={[
              { value: 'AND', label: 'All rules (AND)' },
              { value: 'OR', label: 'Any rule (OR)' },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            shape="pill"
            leadingIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() =>
              onChange({
                ...group,
                children: [...group.children, createLeaf(defaultCol)],
              })
            }
          >
            Rule
          </Button>
          {depth < 2 && (
            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              leadingIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() =>
                onChange({
                  ...group,
                  children: [...group.children, createGroup(defaultCol, 'OR')],
                })
              }
            >
              Nested group
            </Button>
          )}
          {onRemove && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Remove nested group"
              onClick={onRemove}
            >
              <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {group.children.map((child, idx) =>
          child.kind === 'group' ? (
            <FilterGroupEditor
              key={idx}
              group={child}
              columns={columns}
              depth={depth + 1}
              onChange={(updatedChild) =>
                onChange({
                  ...group,
                  children: group.children.map((c, i) => (i === idx ? updatedChild : c)),
                })
              }
              onRemove={() =>
                onChange({
                  ...group,
                  children: group.children.filter((_, i) => i !== idx),
                })
              }
            />
          ) : (
            <div
              key={idx}
              className="grid items-end gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-2.5 sm:grid-cols-[1.1fr_1fr_1.1fr_auto]"
            >
              <Select
                label={idx === 0 ? 'Column' : undefined}
                aria-label="Rule column"
                value={child.columnId}
                onChange={(e) => {
                  const nextCol = e.target.value;
                  onChange({
                    ...group,
                    children: group.children.map((c, i) =>
                      i === idx && c.kind === 'condition' ? { ...c, columnId: nextCol } : c,
                    ),
                  });
                }}
                options={columns.map((c) => ({ value: c, label: c }))}
              />
              <Select
                label={idx === 0 ? 'Condition' : undefined}
                aria-label="Rule condition"
                value={child.operator}
                onChange={(e) => {
                  const op = e.target.value as FilterOperator;
                  onChange({
                    ...group,
                    children: group.children.map((c, i) =>
                      i === idx && c.kind === 'condition' ? { ...c, operator: op } : c,
                    ),
                  });
                }}
                options={[
                  { value: 'contains', label: 'contains' },
                  { value: 'not-contains', label: 'does not contain' },
                  { value: 'equals', label: 'equals' },
                  { value: 'not-equals', label: 'does not equal' },
                  { value: 'starts-with', label: 'starts with' },
                  { value: 'ends-with', label: 'ends with' },
                  { value: 'gt', label: 'greater than (>)' },
                  { value: 'gte', label: 'greater or equal (≥)' },
                  { value: 'lt', label: 'less than (<)' },
                  { value: 'lte', label: 'less or equal (≤)' },
                  { value: 'is-blank', label: 'is blank' },
                  { value: 'not-blank', label: 'is not blank' },
                  { value: 'regex', label: 'matches regex' },
                ]}
              />
              {child.operator !== 'is-blank' && child.operator !== 'not-blank' ? (
                <Input
                  label={idx === 0 ? 'Value' : undefined}
                  aria-label="Rule value"
                  value={child.value ?? ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    onChange({
                      ...group,
                      children: group.children.map((c, i) =>
                        i === idx && c.kind === 'condition' ? { ...c, value: v } : c,
                      ),
                    });
                  }}
                  placeholder="Enter match value..."
                />
              ) : (
                <div className="hidden sm:block" />
              )}

              <Button
                variant="ghost"
                size="sm"
                aria-label="Remove filter rule"
                disabled={group.children.length <= 1 && depth === 0}
                onClick={() =>
                  onChange({
                    ...group,
                    children: group.children.filter((_, i) => i !== idx),
                  })
                }
              >
                <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
              </Button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

const FORMULA_REFERENCE = [
  { sig: 'IF(cond, trueVal, falseVal)', desc: 'Conditional branch' },
  { sig: 'ROUND(number, digits)', desc: 'Exact decimal rounding' },
  { sig: 'ABS(number)', desc: 'Absolute magnitude' },
  { sig: 'COALESCE(a, b, ...)', desc: 'First non-blank value' },
  { sig: 'ISBLANK(value)', desc: 'True when cell is empty' },
  { sig: 'UPPER(text) / LOWER(text) / TRIM(text)', desc: 'Normalize text' },
  { sig: 'CONCAT(a, b, ...)', desc: 'Join text pieces' },
  { sig: 'DAYS_BETWEEN(dateA, dateB)', desc: 'Signed integer days delta' },
  { sig: 'FORMAT_DATE(date, "YYYY-MM-DD")', desc: 'Format ISO/EU/US date' },
];

export function TransformWorkspaceView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const activeDatasetId = useWorkbenchStore((s) => s.activeDatasetId);
  const versionHistoryByDatasetId = useWorkbenchStore((s) => s.versionHistoryByDatasetId);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const executeCoreOperation = useWorkbenchStore((s) => s.executeCoreOperation);
  const previewCoreOperation = useWorkbenchStore((s) => s.previewCoreOperation);
  const planCoreOperation = useWorkbenchStore((s) => s.planCoreOperation);
  const undoDatasetOperation = useWorkbenchStore((s) => s.undoDatasetOperation);

  const loadedList = useMemo(
    () =>
      datasetOrder
        .map((id) => datasets[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [datasetOrder, datasets],
  );

  const [mode, setMode] = useState<TransformMode>('filter');
  const [targetId, setTargetId] = useState<DatasetId | ''>('');
  const [createCopy, setCreateCopy] = useState(false);

  // Filter state
  const [filterRoot, setFilterRoot] = useState<FilterGroupNode>(createGroup(''));
  const [filterAction, setFilterAction] = useState<'keep' | 'drop'>('keep');

  // Sort state
  const [sortKeys, setSortKeys] = useState<SortKeySpec[]>([
    { columnId: '', direction: 'asc', mode: 'auto', nullsPosition: 'last' },
  ]);
  const [nullsPosition, setNullsPosition] = useState<'last' | 'first'>('last');

  // Aggregate state
  const [groupByCols, setGroupByCols] = useState<string[]>([]);
  const [aggs, setAggs] = useState<AggregationSpec[]>([
    { columnId: '', op: 'count', outputName: 'row_count' },
  ]);

  // Lookup state
  const [lookupId, setLookupId] = useState<DatasetId | ''>('');
  const [lookupSourceKey, setLookupSourceKey] = useState('');
  const [lookupRefKey, setLookupRefKey] = useState('');
  const [lookupReturnCols, setLookupReturnCols] = useState<string[]>([]);
  const [lookupDupPolicy, setLookupDupPolicy] =
    useState<LookupDuplicatePolicy>('flag-all');
  const [lookupPrefix, setLookupPrefix] = useState('');

  // Compute formula state
  const [formulaOutputCol, setFormulaOutputCol] = useState('Computed');
  const [formulaText, setFormulaText] = useState('');
  const [showFormulaHelp, setShowFormulaHelp] = useState(false);

  // Preview / Apply state
  const [preview, setPreview] = useState<OperationPreview | null>(null);
  const [plan, setPlan] = useState<OperationPlan | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (activeDatasetId && datasets[activeDatasetId]) {
      setTargetId(activeDatasetId);
    } else if (loadedList.length > 0 && (!targetId || !datasets[targetId])) {
      setTargetId(loadedList[0]!.meta.id);
    }
    if (loadedList.length > 1 && (!lookupId || !datasets[lookupId])) {
      const other = loadedList.find((d) => d.meta.id !== (targetId || loadedList[0]!.meta.id));
      setLookupId(other?.meta.id ?? loadedList[0]!.meta.id);
    } else if (loadedList.length === 1 && !lookupId) {
      setLookupId(loadedList[0]!.meta.id);
    }
  }, [activeDatasetId, datasets, loadedList, lookupId, targetId]);

  const targetDs = targetId ? datasets[targetId] : undefined;
  const lookupDs = lookupId ? datasets[lookupId] : undefined;
  const targetColNames = useMemo(
    () => (targetDs?.meta.columns ?? []).map((c) => c.displayName),
    [targetDs],
  );
  const lookupColNames = useMemo(
    () => (lookupDs?.meta.columns ?? []).map((c) => c.displayName),
    [lookupDs],
  );

  // Keep default selected columns valid when switching datasets
  useEffect(() => {
    if (targetColNames.length === 0) return;
    const first = targetColNames[0]!;

    setFilterRoot((prev) => {
      const firstChild = prev.children[0];
      if (firstChild && firstChild.kind === 'condition' && targetColNames.includes(firstChild.columnId)) {
        return prev;
      }
      return createGroup(first);
    });

    setSortKeys((prev) =>
      prev.map((k) => (targetColNames.includes(k.columnId) ? k : { ...k, columnId: first })),
    );

    setAggs((prev) =>
      prev.map((a) =>
        a.columnId && targetColNames.includes(a.columnId) ? a : { ...a, columnId: first },
      ),
    );

    if (!lookupSourceKey || !targetColNames.includes(lookupSourceKey)) {
      setLookupSourceKey(first);
    }

    if (!formulaText) {
      const numCol = targetDs?.meta.columns.find(
        (c) =>
          c.inferredType === 'number' ||
          c.inferredType === 'currency' ||
          c.inferredType === 'integer',
      );
      if (numCol) {
        setFormulaText(`ROUND([${numCol.displayName}] * 1.1, 2)`);
      } else {
        setFormulaText(`UPPER(TRIM([${first}]))`);
      }
    }
  }, [formulaText, lookupSourceKey, targetColNames, targetDs]);

  useEffect(() => {
    if (lookupColNames.length === 0) return;
    if (!lookupRefKey || !lookupColNames.includes(lookupRefKey)) {
      setLookupRefKey(lookupColNames[0]!);
    }
    setLookupReturnCols((prev) => {
      const kept = prev.filter((c) => lookupColNames.includes(c));
      if (kept.length > 0) return kept;
      return lookupColNames.slice(1, 3).length > 0
        ? lookupColNames.slice(1, 3)
        : [lookupColNames[0]!];
    });
  }, [lookupColNames, lookupRefKey]);

  const formulaCompileCheck = useMemo(() => {
    if (mode !== 'compute' || !formulaText.trim()) {
      return null;
    }
    try {
      const knownColumnsLower = new Set(targetColNames.map((c) => c.toLowerCase()));
      parseFormulaExpression(
        formulaText,
        knownColumnsLower.size > 0 ? { knownColumnsLower } : undefined,
      );
      return { valid: true as const, error: null };
    } catch (err) {
      if (err instanceof ExpressionParseError) {
        return { valid: false as const, error: err };
      }
      return {
        valid: false as const,
        error: new ExpressionParseError({
          code: 'UNEXPECTED_TOKEN',
          message: err instanceof Error ? err.message : 'Invalid formula syntax',
          position: 0,
          length: 1,
        }),
      };
    }
  }, [formulaText, mode, targetColNames]);

  const buildCurrentOperationSpec = (): {
    operationId: string;
    inputsBySlot: Record<string, DatasetId>;
    config: Record<string, unknown>;
  } | null => {
    if (!targetId) return null;

    switch (mode) {
      case 'filter':
        return {
          operationId: 'transform.filter',
          inputsBySlot: { dataset: targetId },
          config: {
            root:
              filterAction === 'drop'
                ? { ...filterRoot, negate: true }
                : { ...filterRoot, negate: false },
          },
        };
      case 'sort':
        return {
          operationId: 'transform.sort',
          inputsBySlot: { dataset: targetId },
          config: {
            keys: sortKeys
              .filter((k) => k.columnId)
              .map((k) => ({ ...k, nullsPosition })),
          },
        };
      case 'aggregate':
        return {
          operationId: 'transform.aggregate',
          inputsBySlot: { dataset: targetId },
          config: {
            groupByColumnIds: groupByCols,
            aggregations: aggs.filter((a) => a.outputName.trim().length > 0),
          },
        };
      case 'lookup':
        if (!lookupId || !lookupSourceKey || !lookupRefKey || lookupReturnCols.length === 0) {
          return null;
        }
        return {
          operationId: 'transform.lookup',
          inputsBySlot: { primary: targetId, lookup: lookupId },
          config: {
            keyPairs: [
              {
                primaryColumnId: lookupSourceKey,
                lookupColumnId: lookupRefKey,
              },
            ],
            returnColumnIds: lookupReturnCols,
            duplicatePolicy: lookupDupPolicy,
            columnPrefix: lookupPrefix,
          },
        };
      case 'compute':
        if (!formulaOutputCol.trim() || !formulaText.trim()) return null;
        return {
          operationId: 'transform.compute',
          inputsBySlot: { dataset: targetId },
          config: {
            targetColumnName: formulaOutputCol.trim(),
            expression: formulaText,
            replaceIfExists: targetColNames.includes(formulaOutputCol.trim()),
          },
        };
    }
  };

  const handlePreview = async () => {
    const spec = buildCurrentOperationSpec();
    if (!spec) {
      setPreviewError('Complete the operation fields before running preview.');
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const [planRes, prevRes] = await Promise.all([
        planCoreOperation({
          operationId: spec.operationId,
          inputsBySlot: spec.inputsBySlot,
          config: spec.config,
        }),
        previewCoreOperation({
          operationId: spec.operationId,
          inputsBySlot: spec.inputsBySlot,
          config: spec.config,
          maxRows: 50,
        }),
      ]);
      setPlan(planRes);
      setPreview(prevRes);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleApply = async () => {
    const spec = buildCurrentOperationSpec();
    if (!spec || !targetId) {
      toast('Complete configuration fields first', { tone: 'error' });
      return;
    }
    if (mode === 'compute' && formulaCompileCheck && !formulaCompileCheck.valid) {
      toast('Fix the formula syntax error before applying', { tone: 'error' });
      return;
    }
    setApplying(true);
    try {
      const res = await executeCoreOperation({
        operationId: spec.operationId,
        inputsBySlot: spec.inputsBySlot,
        config: spec.config,
        replaceTargetDatasetId: createCopy || mode === 'aggregate' ? undefined : targetId,
        outputFilename:
          createCopy || mode === 'aggregate'
            ? `${targetDs?.meta.sourceFilename ?? 'Table'} (${mode})`
            : undefined,
      });

      toast('Transform applied cleanly', {
        description: `${res.dataset.rowCount.toLocaleString()} rows committed to Ledger.`,
        tone: 'success',
      });
    } catch (err) {
      toast('Transform failed', {
        description: err instanceof Error ? err.message : 'Verify column configuration.',
        tone: 'error',
      });
    } finally {
      setApplying(false);
    }
  };

  const canUndoTarget =
    targetId && (versionHistoryByDatasetId[targetId]?.length ?? 0) > 0;

  if (loadedList.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--line)] pb-5">
          <p className="text-label-subtle">Transform</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Filter, sort, summarize, lookup & compute
          </h1>
          <p className="mt-1.5 max-w-[60ch] text-[15px] text-[var(--ink-2)]">
            Reshape tables safely inside this browser tab with exact decimal math and full row lineage.
          </p>
        </div>
        <EmptyState
          title="No tables loaded yet"
          description="Add a CSV/Excel spreadsheet or load the sample data pair to begin transforming columns."
          action={
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary" size="md" onClick={() => setActiveNav('import')}>
                Add files
              </Button>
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
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Transform table</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            {mode === 'filter'
              ? 'Filter Rows with Nested Logic'
              : mode === 'sort'
                ? 'Multi-Column Stable Sort'
                : mode === 'aggregate'
                  ? 'Group & Summarize with Exact Decimals'
                  : mode === 'lookup'
                    ? 'Safe Cross-Table Lookup'
                    : 'Computed Column Formula'}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            {mode === 'lookup'
              ? 'Fetch columns from a second table while flagging duplicate keys so silent mis-joins never happen.'
              : mode === 'compute'
                ? 'Safe Pratt expression evaluator (zero eval). Supports dates, text helpers, and exact decimal arithmetic.'
                : 'Preview up to 50 output rows before committing a versioned snapshot to the Ledger.'}
          </p>
        </div>

        <Segmented<TransformMode>
          ariaLabel="Transform operation"
          surface="dark"
          value={mode}
          onChange={(v) => {
            setMode(v);
            setPreview(null);
            setPlan(null);
            setPreviewError(null);
          }}
          options={[
            { value: 'filter', label: 'Filter' },
            { value: 'sort', label: 'Sort' },
            { value: 'aggregate', label: 'Summarize' },
            { value: 'lookup', label: 'Lookup' },
            { value: 'compute', label: 'Compute' },
          ]}
        />
      </div>

      {/* Dataset Picker & Mode Bar */}
      <Card radius="md" surface="subtle" padding="md">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1 max-w-[380px]">
            <Select
              label="Target table"
              value={targetId}
              onChange={(e) => {
                setTargetId(e.target.value as DatasetId);
                setPreview(null);
              }}
              options={loadedList.map((d) => ({
                value: d.meta.id,
                label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
              }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {canUndoTarget && (
              <Button
                variant="secondary"
                size="sm"
                shape="pill"
                leadingIcon={<Undo2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  if (targetId && undoDatasetOperation(targetId)) {
                    setPreview(null);
                    toast('Reverted to previous table version', { tone: 'info' });
                  }
                }}
              >
                Undo last transform
              </Button>
            )}
            {mode !== 'aggregate' && (
              <Switch
                surface="dark"
                checked={createCopy}
                onCheckedChange={setCreateCopy}
                label="Save as new table copy"
              />
            )}
          </div>
        </div>
      </Card>

      {/* Mode Specific Config Panel */}
      {mode === 'filter' && (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-[var(--lime)]" aria-hidden="true" />
              <p className="text-label-subtle">Filter rule builder</p>
            </div>
            <Segmented<'keep' | 'drop'>
              ariaLabel="Filter action"
              surface="dark"
              value={filterAction}
              onChange={setFilterAction}
              options={[
                { value: 'keep', label: 'Keep matching rows' },
                { value: 'drop', label: 'Exclude matching rows' },
              ]}
            />
          </div>
          <FilterGroupEditor
            group={filterRoot}
            columns={targetColNames}
            onChange={setFilterRoot}
          />
        </Card>
      )}

      {mode === 'sort' && (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-label-subtle">Sort precedence order</p>
            <div className="flex items-center gap-2">
              <Select
                aria-label="Blank cells placement"
                value={nullsPosition}
                onChange={(e) => setNullsPosition(e.target.value as 'first' | 'last')}
                options={[
                  { value: 'last', label: 'Blanks last' },
                  { value: 'first', label: 'Blanks first' },
                ]}
              />
              <Button
                variant="secondary"
                size="sm"
                shape="pill"
                leadingIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setSortKeys((prev) => [
                    ...prev,
                    {
                      columnId: targetColNames[0] ?? '',
                      direction: 'asc',
                      mode: 'auto',
                      nullsPosition,
                    },
                  ])
                }
              >
                Add sort level
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {sortKeys.map((sk, idx) => (
              <div
                key={idx}
                className="grid items-end gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]"
              >
                <Select
                  label={`Level ${idx + 1} column`}
                  value={sk.columnId}
                  onChange={(e) => {
                    const col = e.target.value;
                    setSortKeys((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, columnId: col } : item)),
                    );
                  }}
                  options={targetColNames.map((c) => ({ value: c, label: c }))}
                />
                <Select
                  label="Direction"
                  value={sk.direction}
                  onChange={(e) => {
                    const dir = e.target.value as 'asc' | 'desc';
                    setSortKeys((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, direction: dir } : item)),
                    );
                  }}
                  options={[
                    { value: 'asc', label: 'Ascending (A → Z / 0 → 9)' },
                    { value: 'desc', label: 'Descending (Z → A / 9 → 0)' },
                  ]}
                />
                <Select
                  label="Value type"
                  value={sk.mode ?? 'auto'}
                  onChange={(e) => {
                    const dt = e.target.value as SortKeySpec['mode'];
                    setSortKeys((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, mode: dt } : item)),
                    );
                  }}
                  options={[
                    { value: 'auto', label: 'Auto detect' },
                    { value: 'numeric', label: 'Numeric / currency' },
                    { value: 'date', label: 'Date / time' },
                    { value: 'text', label: 'Plain text' },
                  ]}
                />
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === 0}
                    aria-label="Move sort key up"
                    onClick={() =>
                      setSortKeys((prev) => {
                        const copy = [...prev];
                        [copy[idx - 1], copy[idx]] = [copy[idx]!, copy[idx - 1]!];
                        return copy;
                      })
                    }
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === sortKeys.length - 1}
                    aria-label="Move sort key down"
                    onClick={() =>
                      setSortKeys((prev) => {
                        const copy = [...prev];
                        [copy[idx], copy[idx + 1]] = [copy[idx + 1]!, copy[idx]!];
                        return copy;
                      })
                    }
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  {sortKeys.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Remove sort level"
                      onClick={() =>
                        setSortKeys((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {mode === 'aggregate' && (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
          <div>
            <p className="text-label-subtle">1 · Group by columns (optional)</p>
            <p className="mt-0.5 text-[13px] text-[var(--ink-2)]">
              Leave empty to summarize the entire table into a single grand-total row.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {targetColNames.map((col) => {
                const selected = groupByCols.includes(col);
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      setGroupByCols((prev) =>
                        prev.includes(col)
                          ? prev.filter((c) => c !== col)
                          : [...prev, col],
                      )
                    }
                    className={[
                      'min-h-[38px] rounded-[var(--radius-pill)] border px-3.5 text-[13px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-[var(--lime)] bg-[var(--lime-soft)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]',
                    ].join(' ')}
                  >
                    {col}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--line)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-label-subtle">2 · Summary calculations (Exact Decimal)</p>
              <Button
                variant="secondary"
                size="sm"
                shape="pill"
                leadingIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setAggs((prev) => [
                    ...prev,
                    {
                      columnId: targetColNames[0] ?? '',
                      op: 'sum',
                      outputName: `sum_${targetColNames[0] ?? 'col'}`,
                    },
                  ])
                }
              >
                Add calculation
              </Button>
            </div>

            <div className="space-y-2.5">
              {aggs.map((agg, idx) => (
                <div
                  key={idx}
                  className="grid items-end gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3 sm:grid-cols-[1fr_1.1fr_1.1fr_auto]"
                >
                  <Select
                    label="Calculation"
                    value={agg.op}
                    onChange={(e) => {
                      const fn = e.target.value as AggregationOpKind;
                      setAggs((prev) =>
                        prev.map((a, i) =>
                          i === idx
                            ? {
                                ...a,
                                op: fn,
                                outputName:
                                  fn === 'count' ? 'row_count' : `${fn}_${a.columnId || 'col'}`,
                              }
                            : a,
                        ),
                      );
                    }}
                    options={[
                      { value: 'sum', label: 'Sum (Exact Decimal)' },
                      { value: 'avg', label: 'Average (Exact Decimal)' },
                      { value: 'count', label: 'Row count' },
                      { value: 'distinct_count', label: 'Distinct value count' },
                      { value: 'min', label: 'Minimum' },
                      { value: 'max', label: 'Maximum' },
                    ]}
                  />
                  <Select
                    label="Source column"
                    disabled={agg.op === 'count'}
                    value={agg.columnId ?? ''}
                    onChange={(e) => {
                      const col = e.target.value;
                      setAggs((prev) =>
                        prev.map((a, i) =>
                          i === idx
                            ? { ...a, columnId: col, outputName: `${a.op}_${col}` }
                            : a,
                        ),
                      );
                    }}
                    options={targetColNames.map((c) => ({ value: c, label: c }))}
                  />
                  <Input
                    label="Output column name"
                    value={agg.outputName}
                    onChange={(e) => {
                      const out = e.target.value;
                      setAggs((prev) =>
                        prev.map((a, i) => (i === idx ? { ...a, outputName: out } : a)),
                      );
                    }}
                  />
                  {aggs.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Remove calculation"
                      onClick={() =>
                        setAggs((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {mode === 'lookup' && (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-5">
          <div className="flex items-center gap-2">
            <SearchCheck className="h-4 w-4 text-[var(--lime)]" aria-hidden="true" />
            <p className="text-label-subtle">Safe cross-table lookup</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              label="Reference table to search"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value as DatasetId)}
              options={loadedList.map((d) => ({
                value: d.meta.id,
                label: `${d.meta.sourceFilename} (${d.rowCount.toLocaleString()} rows)`,
              }))}
            />
            <Select
              label="Match key in target table"
              value={lookupSourceKey}
              onChange={(e) => setLookupSourceKey(e.target.value)}
              options={targetColNames.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Match key in reference table"
              value={lookupRefKey}
              onChange={(e) => setLookupRefKey(e.target.value)}
              options={lookupColNames.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Duplicate key safety policy"
              value={lookupDupPolicy}
              onChange={(e) =>
                setLookupDupPolicy(e.target.value as LookupDuplicatePolicy)
              }
              options={[
                { value: 'flag-all', label: 'Expand and flag duplicates (_lookup_status)' },
                { value: 'keep-first-and-flag', label: 'Keep first match and flag ambiguous keys' },
                { value: 'error-on-duplicate', label: 'Block lookup if reference key repeats' },
              ]}
            />
            <Input
              label="Optional prefix on returned columns"
              value={lookupPrefix}
              onChange={(e) => setLookupPrefix(e.target.value)}
              placeholder="e.g. Bank"
            />
          </div>

          <div>
            <p className="text-label-subtle">Columns to pull from reference table</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {lookupColNames.map((col) => {
                const selected = lookupReturnCols.includes(col);
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      setLookupReturnCols((prev) =>
                        prev.includes(col)
                          ? prev.filter((c) => c !== col)
                          : [...prev, col],
                      )
                    }
                    className={[
                      'min-h-[38px] rounded-[var(--radius-pill)] border px-3.5 text-[13px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-[var(--lime)] bg-[var(--lime-soft)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]',
                    ].join(' ')}
                  >
                    {col}
                  </button>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {mode === 'compute' && (
        <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[var(--lime)]" aria-hidden="true" />
              <p className="text-label-subtle">Formula expression</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<HelpCircle className="h-3.5 w-3.5" />}
              onClick={() => setShowFormulaHelp((v) => !v)}
            >
              {showFormulaHelp ? 'Hide functions' : 'Function reference'}
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-[240px_1fr]">
            <Input
              label="Output column name"
              value={formulaOutputCol}
              onChange={(e) => setFormulaOutputCol(e.target.value)}
              placeholder="e.g. TaxAmount"
            />
            <div className="space-y-1.5">
              <label htmlFor="compute-formula-input" className="text-[13px] font-medium text-[var(--ink)]">
                Formula
              </label>
              <input
                id="compute-formula-input"
                type="text"
                value={formulaText}
                onChange={(e) => setFormulaText(e.target.value)}
                placeholder='e.g. ROUND([Amount] * 0.15, 2) or IF(ISBLANK([Notes]), "None", [Notes])'
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 font-mono text-[14px] text-[var(--ink)] outline-none focus:border-[var(--lime)]"
              />
            </div>
          </div>

          {/* Exact Position Highlight on ParseError */}
          {formulaCompileCheck && !formulaCompileCheck.valid && formulaCompileCheck.error && (
            <div className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/45 bg-[var(--cat-only-a-bg)] px-4 py-3 text-[13px] text-[var(--cat-only-a-ink)]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium">{formulaCompileCheck.error.message}</p>
                  <p className="mt-1 font-mono text-[12px] whitespace-pre-wrap">
                    {formulaText}
                    {'\n'}
                    {' '.repeat(Math.max(0, formulaCompileCheck.error.position))}
                    {'^'.repeat(Math.max(1, formulaCompileCheck.error.length))}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div>
            <p className="text-[12px] text-[var(--ink-3)]">
              Click a column to insert into your formula:
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {targetColNames.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setFormulaText((prev) => `${prev}[${col}]`)}
                  className="rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 font-mono text-[12px] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  [{col}]
                </button>
              ))}
            </div>
          </div>

          {showFormulaHelp && (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-[13px] font-medium text-[var(--ink)]">
                Supported formula functions (safe local evaluator)
              </p>
              <dl className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[12px]">
                {FORMULA_REFERENCE.map((fn) => (
                  <div key={fn.sig} className="rounded-[10px] border border-[var(--line)] p-2">
                    <dt className="font-mono text-[var(--lime)]">{fn.sig}</dt>
                    <dd className="mt-0.5 text-[var(--ink-2)]">{fn.desc}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </Card>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {plan && (
            <Badge tone="neutral" showIcon={false}>
              Estimated rows: {plan.estimatedOutputRows.toLocaleString()}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            shape="pill"
            disabled={previewLoading}
            onClick={() => void handlePreview()}
          >
            Preview 50 rows
          </Button>
          <Button
            variant="primary"
            size="md"
            shape="pill"
            trailingIcon={<ArrowRight className="h-4 w-4" />}
            chipArrow
            disabled={applying}
            onClick={() => void handleApply()}
          >
            {applying ? 'Applying…' : 'Apply transform'}
          </Button>
        </div>
      </div>

      <PreviewTableCard
        preview={preview}
        loading={previewLoading}
        error={previewError}
        warnings={plan?.warnings ?? []}
        emptyMessage="Preview up to 50 transformed rows before committing to the Ledger."
      />
    </div>
  );
}
