import { PLANS, type PlanId } from '../../../config/plans';

export interface SegmentedCapsuleMeterProps {
  currentPlanId: PlanId;
  activeRows: number;
  activeFiles: number;
  savedRecipesCount: number;
  savedWorkflowsCount?: number;
  savedProjectsCount?: number;
  segments?: number;
}

const SOFT_ROW_TIER_REFERENCE: Record<PlanId, number> = {
  free: 25_000,
  pro: 250_000,
  team: 500_000,
};

export function SegmentedCapsuleMeter({
  currentPlanId,
  activeRows,
  activeFiles,
  savedRecipesCount,
  savedWorkflowsCount = 0,
  savedProjectsCount = 0,
  segments = 16,
}: SegmentedCapsuleMeterProps) {
  const plan = PLANS.find((p) => p.id === currentPlanId) ?? PLANS[0]!;
  const tierBudget = SOFT_ROW_TIER_REFERENCE[plan.id];
  const ratio = tierBudget > 0 ? Math.min(1, activeRows / tierBudget) : 0;
  const filledCount =
    activeRows === 0 ? 0 : Math.max(1, Math.round(ratio * segments));

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[14px] font-medium text-[var(--ink)]">
            {plan.name} profile · {plan.localRowCapLabel}
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--ink-2)] tabular-nums">
            {activeFiles} {activeFiles === 1 ? 'file' : 'files'} ({activeRows.toLocaleString()} rows in RAM) ·{' '}
            {savedWorkflowsCount} {savedWorkflowsCount === 1 ? 'workflow' : 'workflows'} ·{' '}
            {savedProjectsCount} saved {savedProjectsCount === 1 ? 'project' : 'projects'} ·{' '}
            {savedRecipesCount} {savedRecipesCount === 1 ? 'recipe' : 'recipes'}
          </p>
        </div>
        <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums">
          {plan.savedWorkflowsCapLabel}
        </span>
      </div>

      <div
        role="img"
        aria-label={`In-memory rows: ${activeRows.toLocaleString()} across ${activeFiles} files, ${savedWorkflowsCount} saved workflows, and ${savedProjectsCount} local projects on ${plan.name} tier`}
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: segments }).map((_, index) => {
          const active = index < filledCount;
          return (
            <span
              key={index}
              className={[
                'h-3.5 rounded-[var(--radius-pill)] border transition-colors',
                active
                  ? 'border-[var(--lime)] bg-[var(--lime)]'
                  : 'border-[var(--line)] bg-[var(--surface-2)]',
              ].join(' ')}
            />
          );
        })}
      </div>
    </div>
  );
}
