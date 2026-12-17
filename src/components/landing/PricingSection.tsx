import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import {
  PLAN_COMPARISON,
  PLANS,
  PLANS_FOOTNOTE,
} from '../../config/plans';
import { DURATION, EASE_OUT, usePrefersReducedMotion } from '../../design/motion';
import { Reveal } from '../motion/Reveal';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Segmented, type SegmentedOption } from '../ui/Segmented';

type BillingCadence = 'monthly' | 'annual';

const BILLING_OPTIONS: SegmentedOption<BillingCadence>[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual' },
];

export interface PricingSectionProps {
  onOpenWaitlist: (source: string) => void;
}

export function PricingSection({ onOpenWaitlist }: PricingSectionProps) {
  const [cadence, setCadence] = useState<BillingCadence>('monthly');
  const [compareOpen, setCompareOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section
      id="pricing"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="text-label-subtle">Pricing</p>
              <h2 className="mt-3 max-w-[18ch] text-h2 text-[var(--ink)]">
                Start free in your browser.
              </h2>
            </div>
            <Segmented
              ariaLabel="Billing cadence"
              options={BILLING_OPTIONS}
              value={cadence}
              onChange={setCadence}
            />
          </div>
        </Reveal>

        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {PLANS.map((plan, idx) => {
            const isPro = plan.id === 'pro';
            const price =
              cadence === 'monthly'
                ? plan.monthlyPriceLabel
                : plan.annualPriceLabel;

            return (
              <Reveal key={plan.id} delayMs={idx * 60} className="min-w-0">
                <Card
                  radius="lg"
                  surface={isPro ? 'dark' : 'primary'}
                  elevation={isPro ? 2 : 1}
                  padding="lg"
                  className="flex h-full flex-col justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3
                        className={[
                          'text-h3',
                          isPro ? 'text-[var(--text-on-dark)]' : 'text-[var(--ink)]',
                        ].join(' ')}
                      >
                        {plan.name}
                      </h3>
                      {plan.badge && (
                        <Badge
                          tone={isPro ? 'accent' : 'neutral'}
                          surface={isPro ? 'dark' : 'light'}
                          showIcon={false}
                        >
                          {plan.badge}
                        </Badge>
                      )}
                    </div>
                    <p
                      className={[
                        'mt-1 text-[14px]',
                        isPro ? 'text-[var(--text-on-dark-2)]' : 'text-[var(--text-2)]',
                      ].join(' ')}
                    >
                      {plan.audience}
                    </p>

                    <div className="mt-6 flex items-baseline gap-2">
                      <span
                        className={[
                          'font-display text-[40px] font-semibold leading-none tracking-tight tabular-nums',
                          isPro ? 'text-[var(--text-on-dark)]' : 'text-[var(--ink)]',
                        ].join(' ')}
                      >
                        {price}
                      </span>
                      <span
                        className={[
                          'text-[14px]',
                          isPro ? 'text-[var(--text-on-dark-2)]' : 'text-[var(--text-3)]',
                        ].join(' ')}
                      >
                        {plan.billingNote}
                      </span>
                    </div>

                    <p
                      className={[
                        'mt-4 text-[14px] leading-relaxed',
                        isPro ? 'text-[var(--text-on-dark-2)]' : 'text-[var(--text-2)]',
                      ].join(' ')}
                    >
                      {plan.summary}
                    </p>

                    <ul
                      className={[
                        'mt-6 space-y-2.5 border-t pt-5',
                        isPro ? 'border-[var(--line-dark)]' : 'border-[var(--line)]',
                      ].join(' ')}
                    >
                      {plan.capabilities.map((cap) => (
                        <li
                          key={cap}
                          className={[
                            'flex items-start gap-2.5 text-[14px]',
                            isPro ? 'text-[var(--text-on-dark)]' : 'text-[var(--ink)]',
                          ].join(' ')}
                        >
                          <Check
                            className={[
                              'mt-0.5 h-4 w-4 shrink-0',
                              isPro ? 'text-[var(--lime)]' : 'text-[var(--ink)]',
                            ].join(' ')}
                            aria-hidden="true"
                          />
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8">
                    {plan.id === 'free' ? (
                      <Link to="/app" className="block">
                        <Button
                          variant="secondary"
                          size="lg"
                          shape="pill"
                          className="w-full"
                        >
                          {plan.ctaLabel}
                        </Button>
                      </Link>
                    ) : (
                      <Button
                        variant={isPro ? 'primary' : 'secondary'}
                        surface={isPro ? 'dark' : 'light'}
                        size="lg"
                        shape="pill"
                        className="w-full"
                        onClick={() => onOpenWaitlist(`pricing-${plan.id}`)}
                      >
                        {plan.ctaLabel}
                      </Button>
                    )}
                  </div>
                </Card>
              </Reveal>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[14px] text-[var(--text-3)]">
            {PLANS_FOOTNOTE}
          </p>
          <button
            type="button"
            aria-expanded={compareOpen}
            onClick={() => setCompareOpen((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center gap-2 text-[14px] font-medium text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)] cursor-pointer"
          >
            <span>
              {compareOpen ? 'Hide plan comparison' : 'Compare plan limits'}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 transition-transform duration-200 ${
                compareOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        <AnimatePresence initial={false}>
          {compareOpen && (
            <motion.div
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: DURATION.base, ease: EASE_OUT }}
              className="overflow-hidden"
            >
              <Card radius="lg" elevation={1} padding="md" className="mt-6">
                <div className="scroll-fade-x">
                  <div className="scroll-fade-x-inner">
                    <table className="w-full min-w-[600px] border-collapse text-left text-[14px]">
                      <thead>
                        <tr className="border-b border-[var(--line)] text-[14px] text-[var(--text-3)]">
                          <th className="py-3 pr-4 font-medium">Capability</th>
                          <th className="py-3 px-4 font-medium">Free</th>
                          <th className="py-3 px-4 font-medium">Pro</th>
                          <th className="py-3 pl-4 font-medium">Business</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]">
                        {PLAN_COMPARISON.map((row) => (
                          <tr key={row.feature}>
                            <td className="py-3 pr-4 font-medium text-[var(--ink)]">
                              {row.feature}
                            </td>
                            <td className="py-3 px-4 text-[var(--text-2)]">
                              {row.free}
                            </td>
                            <td className="py-3 px-4 text-[var(--ink)]">
                              {row.pro}
                            </td>
                            <td className="py-3 pl-4 text-[var(--text-2)]">
                              {row.business}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
