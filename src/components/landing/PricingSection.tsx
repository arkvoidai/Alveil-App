import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import {
  PLAN_COMPARISON,
  PLANS,
  PLANS_FOOTNOTE,
  type PlanId,
} from '../../config/plans';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';

export interface PricingSectionProps {
  onOpenWaitlist: (source: string) => void;
}

type BillingCycle = 'monthly' | 'annual';

const BILLING_OPTIONS: { value: BillingCycle; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual' },
];

export function PricingSection({ onOpenWaitlist }: PricingSectionProps) {
  const [billing, setBilling] = useState<BillingCycle>('monthly');
  const [compareOpen, setCompareOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();

  const handlePlanAction = (planId: PlanId) => {
    if (planId === 'free') {
      navigate('/app');
      return;
    }
    onOpenWaitlist(`pricing-${planId}`);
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
            <h2 className="text-h2 text-[var(--text-on-dark)]">
              Simple, transparent plans.
            </h2>
            <p className="mt-3 max-w-[50ch] text-[16px] text-[var(--text-on-dark-2)]">
              Start free in your browser right now with zero account required.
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
            const isBusiness = plan.id === 'business';
            const priceLabel =
              billing === 'monthly'
                ? plan.monthlyPriceLabel
                : plan.annualPriceLabel;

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
                    {isPro && (
                      <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-[var(--ink)] px-3 py-1 text-[12px] font-medium text-[var(--paper)]">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-full bg-[var(--lime)]"
                        />
                        <span>Early access</span>
                      </span>
                    )}
                    {isBusiness && (
                      <span className="inline-flex items-center rounded-[var(--radius-pill)] border border-[var(--line-dark)] bg-[var(--graphite-2)] px-3 py-1 text-[12px] font-medium text-[var(--text-on-dark-2)]">
                        Coming later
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
                      {priceLabel}
                    </span>
                    <span
                      className={[
                        'text-[13px]',
                        isPro
                          ? 'text-[var(--text-3)]'
                          : 'text-[var(--text-on-dark-3)]',
                      ].join(' ')}
                    >
                      {plan.billingNote}
                    </span>
                  </div>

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
                    trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    chipArrow={isPro}
                    onClick={() => handlePlanAction(plan.id)}
                  >
                    {plan.ctaLabel}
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
            <span>Compare all features</span>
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
                    <table className="w-full min-w-[620px] border-collapse text-left text-[14px]">
                      <thead>
                        <tr className="border-b border-[var(--line-dark)] text-[13px] font-medium text-[var(--text-on-dark-3)]">
                          <th className="py-3 pr-4">Capability</th>
                          <th className="px-4 py-3">Free</th>
                          <th className="px-4 py-3 text-[var(--lime)]">Pro</th>
                          <th className="py-3 pl-4">Business</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line-dark)]">
                        {PLAN_COMPARISON.map((row) => (
                          <tr key={row.feature}>
                            <td className="py-3.5 pr-4 font-medium text-[var(--text-on-dark)]">
                              {row.feature}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--text-on-dark-2)]">
                              {row.free}
                            </td>
                            <td className="px-4 py-3.5 text-[var(--text-on-dark)]">
                              {row.pro}
                            </td>
                            <td className="py-3.5 pl-4 text-[var(--text-on-dark-2)]">
                              {row.business}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
