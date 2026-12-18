import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { OperationPlanWarning, OperationPreview } from '../../core/engine/Operation';
import { Badge, Card, EmptyState } from '../ui';

export interface PreviewTableCardProps {
  title?: string;
  preview: OperationPreview | null;
  loading?: boolean;
  error?: string | null;
  warnings?: readonly OperationPlanWarning[];
  emptyMessage?: string;
}

export function PreviewTableCard({
  title = '50-row live preview',
  preview,
  loading = false,
  error = null,
  warnings = [],
  emptyMessage = 'Configure options above and preview before applying.',
}: PreviewTableCardProps) {
  const version = preview?.previewDataset;
  const allWarnings = [
    ...warnings,
    ...(preview?.warnings ?? []),
  ].filter(
    (w, idx, arr) =>
      arr.findIndex((other) => other.code === w.code && other.message === w.message) === idx,
  );

  return (
    <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-label-subtle">{title}</p>
          {version ? (
            <p className="mt-0.5 text-[13px] text-[var(--ink-2)] tabular-nums">
              Showing {Math.min(50, version.rowCount).toLocaleString()} of{' '}
              {(preview?.totalOutputRows ?? version.rowCount).toLocaleString()} estimated output rows ·{' '}
              {version.schema.length} columns
            </p>
          ) : (
            <p className="mt-0.5 text-[13px] text-[var(--ink-2)]">{emptyMessage}</p>
          )}
        </div>
        {loading && (
          <Badge tone="neutral" showIcon={false}>
            Computing preview…
          </Badge>
        )}
      </div>

      {allWarnings.length > 0 && (
        <div className="space-y-2">
          {allWarnings.map((w) => {
            const isWarn = w.severity === 'warning' || w.severity === 'danger';
            return (
              <div
                key={`${w.code}-${w.message}`}
                className={[
                  'flex items-start gap-2.5 rounded-[var(--radius-control)] border px-3.5 py-2.5 text-[13px]',
                  w.severity === 'danger'
                    ? 'border-[var(--cat-only-a-ink)]/40 bg-[var(--cat-only-a-bg)] text-[var(--cat-only-a-ink)]'
                    : isWarn
                      ? 'border-[var(--cat-differs-ink)]/40 bg-[var(--cat-differs-bg)] text-[var(--cat-differs-ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)]',
                ].join(' ')}
              >
                {isWarn ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 leading-snug">{w.message}</span>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/45 bg-[var(--cat-only-a-bg)] px-3.5 py-3 text-[13px] text-[var(--cat-only-a-ink)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 leading-snug">{error}</span>
        </div>
      )}

      {!error && version && version.rowCount > 0 ? (
        <div className="w-full overflow-x-auto rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface-2)]">
                <th className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-medium text-[var(--ink-3)] tabular-nums">
                  #
                </th>
                {version.schema.map((col) => (
                  <th
                    key={col.id}
                    className="whitespace-nowrap px-3 py-2 font-medium text-[var(--ink)]"
                  >
                    <span>{col.displayName}</span>
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--ink-3)]">
                      {col.inferredType}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: Math.min(50, version.rowCount) }).map((_, rIdx) => (
                <tr
                  key={rIdx}
                  className="border-b border-[var(--line)] last:border-b-0 hover:bg-[var(--row-hover)]"
                >
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] text-[var(--ink-3)] tabular-nums">
                    {rIdx + 1}
                  </td>
                  {version.schema.map((col) => {
                    const val = version.getCell(col.id, rIdx);
                    const empty = val === null || val === undefined || val === '';
                    return (
                      <td
                        key={col.id}
                        className={[
                          'max-w-[260px] truncate whitespace-nowrap px-3 py-2 tabular-nums',
                          empty ? 'italic text-[var(--ink-3)]' : 'text-[var(--ink)]',
                        ].join(' ')}
                        title={empty ? 'Blank' : String(val)}
                      >
                        {empty ? '—' : String(val)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !error && version && version.rowCount === 0 ? (
        <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-dashed border-[var(--line)] bg-[var(--surface)] px-4 py-5 text-[13px] text-[var(--ink-2)]">
          <CheckCircle2 className="h-4 w-4 text-[var(--ink-3)] shrink-0" aria-hidden="true" />
          <span>Configuration matches 0 output rows with the current sample.</span>
        </div>
      ) : !error && !loading ? (
        <EmptyState
          title="Preview ready"
          description={emptyMessage}
        />
      ) : null}
    </Card>
  );
}
