import { AlertTriangle, Hash, Layers, Sparkles, X } from 'lucide-react';
import type { Column, ColumnType } from '../../engine/types';
import type { ColumnarDataset, ColumnProfile } from '../../engine/import/types';
import { Badge, ProgressBar, Sheet, Skeleton } from '../ui';

const TYPE_LABELS: Record<ColumnType, string> = {
  identifier: 'ID',
  string: 'Text',
  number: 'Number',
  integer: 'Integer',
  currency: 'Currency',
  date: 'Date',
  boolean: 'Boolean',
  email: 'Email',
  unknown: 'Empty',
};

export interface ColumnProfileContentProps {
  dataset: ColumnarDataset;
  column: Column;
  profile: ColumnProfile | undefined;
  loading: boolean;
  onClose?: () => void;
}

export function ColumnProfileContent({
  dataset,
  column,
  profile,
  loading,
  onClose,
}: ColumnProfileContentProps) {
  const maxTopCount = profile?.topValues[0]?.count ?? 1;

  return (
    <div className="space-y-5 text-[14px]">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-label-subtle">
              Column {column.position + 1} profile
            </span>
            <span className="rounded-[6px] border border-[var(--line)] bg-[var(--paper-2)] px-2 py-0.5 font-mono text-[12px] font-medium text-[var(--ink)]">
              {TYPE_LABELS[profile?.inferredType ?? column.inferredType]}
            </span>
          </div>
          <h3 className="mt-1 truncate font-display text-[18px] font-semibold text-[var(--ink)]">
            {column.displayName}
          </h3>
          {column.originalName !== column.displayName && (
            <p className="mt-0.5 truncate text-[13px] text-[var(--text-2)]">
              Original header: {column.originalName || '(blank)'}
            </p>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            aria-label="Close column profile"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] hover:bg-[var(--paper-2)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {loading || !profile ? (
        <div className="space-y-3">
          <Skeleton className="h-4 w-3/4" rounded="pill" />
          <div className="grid grid-cols-2 gap-2.5">
            <Skeleton className="h-16 w-full" rounded="control" />
            <Skeleton className="h-16 w-full" rounded="control" />
            <Skeleton className="h-16 w-full" rounded="control" />
            <Skeleton className="h-16 w-full" rounded="control" />
          </div>
          <Skeleton className="h-32 w-full" rounded="control" />
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[var(--text-2)]">
                Inferred type: <strong className="text-[var(--ink)]">{profile.inferredType}</strong>
              </span>
              <span className="font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                {Math.round(profile.confidence * 100)}% match
              </span>
            </div>
            <ProgressBar value={Math.round(profile.confidence * 100)} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Total rows
              </p>
              <p className="mt-1 font-display text-[19px] font-semibold text-[var(--ink)] tabular-nums">
                {profile.totalRows.toLocaleString()}
              </p>
            </div>
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Empty cells
              </p>
              <p className="mt-1 font-display text-[19px] font-semibold text-[var(--ink)] tabular-nums">
                {profile.nullCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Distinct
              </p>
              <p className="mt-1 font-display text-[19px] font-semibold text-[var(--ink)] tabular-nums">
                {profile.distinctCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Duplicates
              </p>
              <p className="mt-1 font-display text-[19px] font-semibold text-[var(--ink)] tabular-nums">
                {profile.duplicateCount.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Signals */}
          {(profile.hasLeadingZeros ||
            profile.mixedTypes ||
            profile.formulaCount > 0 ||
            profile.possibleDateFormats.length > 0) && (
            <div className="space-y-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Detected signals
              </p>

              {profile.hasLeadingZeros && (
                <div className="flex items-start gap-2 text-[13px] text-[var(--ink)]">
                  <Hash className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink)]" />
                  <span>
                    Leading-zero identifiers detected and preserved as text (not stripped to integers).
                  </span>
                </div>
              )}

              {profile.mixedTypes && (
                <div className="space-y-1.5 text-[13px]">
                  <div className="flex items-start gap-2 text-[var(--cat-differs-ink)]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="font-medium">Mixed value types present in column</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pl-5">
                    {Object.entries(profile.detectedTypesBreakdown).map(([kind, cnt]) => (
                      <Badge key={kind} tone="neutral" showIcon={false}>
                        {kind}: {cnt}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {profile.possibleDateFormats.length > 0 && (
                <div className="flex items-start gap-2 text-[13px] text-[var(--ink)]">
                  <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink)]" />
                  <span>
                    Date formats seen: {profile.possibleDateFormats.join(', ')}
                  </span>
                </div>
              )}

              {profile.formulaCount > 0 && (
                <div className="flex items-start gap-2 text-[13px] text-[var(--ink)]">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink)]" />
                  <span>
                    {profile.formulaCount.toLocaleString()} formula cell(s) preserved (cached values shown, never executed).
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Min / Max range */}
          {(profile.minValue !== null || profile.maxValue !== null) && (
            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] p-3">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Min and max values
              </p>
              <div className="grid grid-cols-2 gap-2 text-[13px]">
                <div className="min-w-0">
                  <span className="text-[var(--text-3)]">Min: </span>
                  <span className="block truncate font-mono text-[var(--ink)]" title={profile.minValue ?? ''}>
                    {profile.minValue ?? '—'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[var(--text-3)]">Max: </span>
                  <span className="block truncate font-mono text-[var(--ink)]" title={profile.maxValue ?? ''}>
                    {profile.maxValue ?? '—'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Top 5 values */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium text-[var(--text-3)]">
                Top 5 values
              </p>
              <span className="font-mono text-[12px] text-[var(--text-3)]">
                {dataset.meta.format.toUpperCase()}
              </span>
            </div>

            {profile.topValues.length === 0 ? (
              <p className="text-[13px] text-[var(--text-3)]">
                No non-empty values in this column.
              </p>
            ) : (
              <div className="space-y-2">
                {profile.topValues.map((item) => {
                  const pct = Math.max(4, Math.round((item.count / maxTopCount) * 100));
                  return (
                    <div key={item.value} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="truncate font-medium text-[var(--ink)]" title={item.value}>
                          {item.value}
                        </span>
                        <span className="shrink-0 font-mono text-[12px] text-[var(--text-3)] tabular-nums">
                          {item.count.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper-2)]">
                        <div
                          className="h-full rounded-full bg-[var(--ink)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function ColumnProfileMobileSheet({
  open,
  onClose,
  dataset,
  column,
  profile,
  loading,
}: ColumnProfileContentProps & { open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={column.displayName}
      description={`Column ${column.position + 1} profile`}
    >
      <ColumnProfileContent
        dataset={dataset}
        column={column}
        profile={profile}
        loading={loading}
      />
    </Sheet>
  );
}
