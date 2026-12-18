import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, ChevronDown, Minus, Plus } from 'lucide-react';
import {
  EARLY_ACCESS_LABEL,
  formatPlanTotalPrice,
  PLAN_COMPARISON,
  PLANS,
  PLANS_FOOTNOTE,
  type BillingInterval,
  type PlanId,
} from '../../config/plans';
import { useAccountStore } from '../../store/accountStore';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { toast } from '../ui/Toast';

export interface PricingSectionProps {
  onOpenWaitlist?: (source: string) => void;
  defaultCompareOpen?: boolean;
}

const BILLING_OPTIONS: { value: BillingInterval; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual (save ~20%)' },
];

export function PricingSection({ defaultCompareOpen = false }: PricingSectionProps) {
  const [billing, setBilling] = useState<BillingInterval>('monthly');
  const [teamSeats, setTeamSeats] = useState<number>(3);
  const [compareOpen, setCompareOpen] = useState(defaultCompareOpen);
  const [busyPlan, setBusyPlan] = useState<PlanId | null>(null);

  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();

  const user = useAccountStore((s) => s.user);
  const profile = useAccountStore((s) => s.profile);
  const startProTrial = useAccountStore((s) => s.startProTrial);
  const beginCheckout = useAccountStore((s) => s.beginCheckout);

  const handlePlanAction = async (planId: PlanId) => {
    if (planId === 'free') {
      navigate('/app');
      return;
    }

    if (!user) {
      navigate('/sign-in?next=/app/billing');
      return;
    }

    setBusyPlan(planId);
    try {
      if (planId === 'pro' && !profile?.trial_used) {
        await startProTrial();
        toast('14-day Pro trial started', {
          description: 'No card required. Pro capabilities unlocked cleanly.',
          tone: 'success',
        });
        navigate('/app');
        return;
      }

      const url = await beginCheckout({
        plan: planId,
        interval: billing,
        quantity: planId === 'team' ? teamSeats : 1,
        returnUrl: `${window.location.origin}/app/billing?checkout=success`,
      });
      window.location.assign(url);
    } catch (err) {
      toast('Could not proceed', {
        description: err instanceof Error ? err.message : 'Open billing inside your account.',
        tone: 'info',
      });
      navigate('/app/billing');
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <section
      id="pricing"
      data-theme="dark"
      data-surface="dark"
      className="px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-[1240px]">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-label-subtle text-[var(--lime)]">
              {EARLY_ACCESS_LABEL}
            </p>
            <h2 className="mt-2 text-h2 text-[var(--text-on-dark)]">
              Simple, transparent plans.
            </h2>
            <p className="mt-3 max-w-[54ch] text-[16px] text-[var(--text-on-dark-2)]">
              Complete a real first job free with zero account required. Upgrade only when you need cryptographic Audit Packs, multi-step templates, or Team shared workflows.
            </p>
          </div>

          <Segmented
            surface="dark"
            ariaLabel="Billing interval"
            options={BILLING_OPTIONS}
            value={billing}
            onChange={setBilling}
          />
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {PLANS.map((plan) => {
            const isPro = plan.id === 'pro';
            const isTeam = plan.id === 'team';
            const priced = formatPlanTotalPrice(plan, billing, teamSeats);

            return (
              <article
                key={plan.id}
                data-surface={isPro ? 'light' : 'dark'}
                className={[
                  'flex min-w-0 flex-col justify-between rounded-[var(--radius-card-lg)] border p-7',
                  isPro
                    ? 'border-[var(--white)] bg-[var(--white)] text-[var(--ink)]'
                    : 'border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)]',
                ].join(' ')}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-h3">{plan.name}</h3>
                    {plan.badge && (
                      <span
                        className={[
                          'inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1 text-[12px] font-medium',
                          isPro
                            ? 'bg-[var(--ink)] text-[var(--paper)]'
                            : 'border border-[var(--line-dark)] bg-[var(--graphite-2)] text-[var(--text-on-dark-2)]',
                        ].join(' ')}
                      >
                        {isPro && (
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-[var(--lime)]"
                          />
                        )}
                        <span>{plan.badge}</span>
                      </span>
                    )}
                  </div>

                  <p
                    className={[
                      'mt-2 text-[14px]',
                      isPro ? 'text-[var(--text-2)]' : 'text-[var(--text-on-dark-2)]',
                    ].join(' ')}
                  >
                    {plan.audience}
                  </p>

                  <div className="mt-6 flex items-baseline gap-2">
                    <span className="font-display text-[40px] font-semibold leading-none tracking-tight tabular-nums">
                      ${isTeam ? priced.unitUsd : priced.totalUsd}
                    </span>
                    <span
                      className={[
                        'text-[13px]',
                        isPro
                          ? 'text-[var(--text-3)]'
                          : 'text-[var(--text-on-dark-3)]',
                      ].join(' ')}
                    >
                      {plan.perSeat ? `per seat / mo` : priced.suffix}
                    </span>
                  </div>
                  <p
                    className={[
                      'mt-1.5 text-[12px] tabular-nums',
                      isPro ? 'text-[var(--text-2)]' : 'text-[var(--lime)]',
                    ].join(' ')}
                  >
                    {isTeam
                      ? `${teamSeats} seats = $${priced.totalUsd}${priced.suffix} · ${EARLY_ACCESS_LABEL}`
                      : plan.pricingTierNotice}
                  </p>

                  {isTeam && (
                    <div className="mt-4 flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-3.5 py-2">
                      <span className="text-[13px] font-medium text-[var(--text-on-dark)]">
                        Team seats
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Decrease team seats"
                          disabled={teamSeats <= plan.minSeats}
                          onClick={() => setTeamSeats((s) => Math.max(plan.minSeats, s - 1))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)] disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-8 text-center font-mono text-[14px] font-medium text-[var(--text-on-dark)] tabular-nums">
                          {teamSeats}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase team seats"
                          disabled={teamSeats >= plan.maxSeats}
                          onClick={() => setTeamSeats((s) => Math.min(plan.maxSeats, s + 1))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)] disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  <p
                    className={[
                      'mt-4 text-[14px] leading-relaxed wrap-anywhere',
                      isPro ? 'text-[var(--text-2)]' : 'text-[var(--text-on-dark-2)]',
                    ].join(' ')}
                  >
                    {plan.summary}
                  </p>

                  <ul className="mt-6 flex flex-col gap-2.5 border-t border-current/15 pt-5 text-[14px]">
                    {plan.capabilities.map((cap) => (
                      <li key={cap} className="flex items-start gap-2.5">
                        <Check
                          aria-hidden="true"
                          className={[
                            'mt-0.5 h-4 w-4 shrink-0',
                            isPro
                              ? 'text-[var(--ink)]'
                              : 'text-[var(--lime)]',
                          ].join(' ')}
                        />
                        <span
                          className={[
                            'min-w-0 wrap-anywhere',
                            isPro
                              ? 'text-[var(--ink)]'
                              : 'text-[var(--text-on-dark-2)]',
                          ].join(' ')}
                        >
                          {cap}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8">
                  <Button
                    variant={isPro ? 'primary' : 'secondary'}
                    surface={isPro ? 'light' : 'dark'}
                    shape="pill"
                    size="lg"
                    className="w-full"
                    loading={busyPlan === plan.id}
                    trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    chipArrow={isPro}
                    onClick={() => void handlePlanAction(plan.id)}
                  >
                    {plan.id === 'pro' && user && profile?.trial_used
                      ? 'Upgrade to Pro'
                      : plan.ctaLabel}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>

        <p className="mt-5 text-[13px] text-[var(--text-on-dark-3)]">
          {PLANS_FOOTNOTE}
        </p>

        {/* Expandable comparison table */}
        <div className="mt-8 rounded-[var(--radius-card-lg)] border border-[var(--line-dark)] bg-[var(--graphite)] px-5 py-2 sm:px-6">
          <button
            type="button"
            aria-expanded={compareOpen}
            aria-controls="pricing-compare-table"
            onClick={() => setCompareOpen((prev) => !prev)}
            className="flex min-h-[52px] w-full items-center justify-between gap-4 text-left text-[15px] font-medium text-[var(--text-on-dark)] hover:text-[var(--lime)] cursor-pointer"
          >
            <span>Compare all features &amp; enforcement boundaries</span>
            <ChevronDown
              aria-hidden="true"
              className={[
                'h-4 w-4 shrink-0 transition-transform duration-200',
                compareOpen ? 'rotate-180 text-[var(--lime)]' : '',
              ].join(' ')}
            />
          </button>

          <AnimatePresence initial={false}>
            {compareOpen && (
              <motion.div
                id="pricing-compare-table"
                initial={
                  reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, height: 'auto' }
                }
                exit={
                  reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }
                }
                transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                className="overflow-hidden"
              >
                <div
                  className="scroll-fade-x scroll-fade-x--mobile-only pb-5 pt-2"
                  style={{ '--fade-edge': 'var(--graphite)' } as React.CSSProperties}
                >
                  <div className="scroll-fade-x-inner">
                    <table className="w-full min-w-[680px] border-collapse text-left text-[14px]">
                      <thead>
                        <tr className="border-b border-[var(--line-dark)] text-[13px] font-medium text-[var(--text-on-dark-3)]">
                          <th className="py-3 pr-4">Capability</th>
                          <th className="px-4 py-3">Boundary</th>
                          <th className="px-4 py-3">Free</th>
                          <th className="px-4 py-3 text-[var(--lime)]">Pro</th>
                          <th className="py-3 pl-4">Team</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line-dark)]">
                        {PLAN_COMPARISON.map((row) => (
                          <tr key={row.feature}>
                            <td className="py-3.5 pr-4 font-medium text-[var(--text-on-dark)]">
                              {row.feature}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-[12px] text-[var(--text-on-dark-3)]">
                              {row.enforcement}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--text-on-dark-2)]">
                              {row.free}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--text-on-dark)]">
                              {row.pro}
                            </td>
                            <td className="py-3.5 pl-4 text-[var(--text-on-dark-2)]">
                              {row.team}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-4 text-[12px] text-[var(--text-on-dark-3)]">
                      Enforcement honesty note: Client-side limits (rows, files, local exports) run locally on your device without uploading spreadsheets and rely on locally verified signed tokens, which determined technical users can inspect or bypass in browser RAM. Team seats, the Shared Workflow Library, signed CLI tokens, and billing state are enforced server-side.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
