import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Lock, Sparkles } from 'lucide-react';
import {
  EARLY_ACCESS_LABEL,
  formatPlanTotalPrice,
  getPlanDefinition,
  type BillingInterval,
} from '../../config/plans';
import { useAccountStore } from '../../store/accountStore';
import { Button, Modal, Segmented, toast } from '../ui';

export function UpgradeSheet() {
  const upgradePrompt = useAccountStore((s) => s.upgradePrompt);
  const closeUpgradePrompt = useAccountStore((s) => s.closeUpgradePrompt);
  const user = useAccountStore((s) => s.user);
  const profile = useAccountStore((s) => s.profile);
  const entitlement = useAccountStore((s) => s.entitlement);
  const startProTrial = useAccountStore((s) => s.startProTrial);
  const beginCheckout = useAccountStore((s) => s.beginCheckout);

  const [interval, setInterval] = useState<BillingInterval>('annual');
  const [teamSeats, setTeamSeats] = useState<number>(3);
  const [busy, setBusy] = useState(false);

  if (!upgradePrompt?.open) {
    return null;
  }

  const targetPlan = getPlanDefinition(upgradePrompt.requiredPlan);
  const priced = formatPlanTotalPrice(targetPlan, interval, teamSeats);
  const canStartTrial =
    targetPlan.id === 'pro' &&
    entitlement.plan === 'free' &&
    !profile?.trial_used;

  const handleStartTrial = async () => {
    setBusy(true);
    try {
      await startProTrial();
      closeUpgradePrompt();
      toast('14-day Pro trial activated', {
        description: 'No card needed. Pro capabilities are unlocked on this account.',
        tone: 'success',
      });
    } catch (err) {
      toast('Could not start trial', {
        description: err instanceof Error ? err.message : 'Sign in first to start a Pro trial.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async () => {
    setBusy(true);
    try {
      const url = await beginCheckout({
        plan: targetPlan.id === 'team' ? 'team' : 'pro',
        interval,
        quantity: targetPlan.perSeat ? teamSeats : 1,
        returnUrl: `${window.location.origin}/app/billing?checkout=success`,
      });
      window.location.assign(url);
    } catch (err) {
      toast('Checkout could not start', {
        description: err instanceof Error ? err.message : 'Sign in to continue to checkout.',
        tone: 'error',
      });
      setBusy(false);
    }
  };

  return (
    <Modal
      open={upgradePrompt.open}
      onClose={closeUpgradePrompt}
      title={upgradePrompt.blockedAction}
      description={upgradePrompt.reason}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[17px] font-semibold text-[var(--ink)]">
                ALVEIL {targetPlan.name}
              </span>
              <span className="inline-flex items-center rounded-[var(--radius-pill)] bg-[var(--lime-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lime)]">
                {EARLY_ACCESS_LABEL}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--ink-2)]">
              {targetPlan.pricingTierNotice}
            </p>
          </div>
          <div className="text-right tabular-nums">
            <span className="font-display text-[24px] font-semibold text-[var(--ink)]">
              ${priced.totalUsd}
            </span>
            <span className="ml-1 text-[12px] text-[var(--ink-3)]">{priced.suffix}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented<BillingInterval>
            ariaLabel="Billing interval"
            surface="dark"
            value={interval}
            onChange={setInterval}
            options={[
              { value: 'monthly', label: 'Monthly' },
              { value: 'annual', label: 'Annual (save ~20%)' },
            ]}
          />

          {targetPlan.perSeat && (
            <div className="flex items-center gap-2 text-[13px]">
              <label htmlFor="upgrade-seats-input" className="text-[var(--ink-2)]">
                Seats
              </label>
              <input
                id="upgrade-seats-input"
                type="number"
                min={targetPlan.minSeats}
                max={targetPlan.maxSeats}
                value={teamSeats}
                onChange={(e) =>
                  setTeamSeats(
                    Math.max(targetPlan.minSeats, Math.min(targetPlan.maxSeats, Number(e.target.value) || targetPlan.minSeats)),
                  )
                }
                className="h-9 w-20 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-2.5 text-center font-mono text-[var(--ink)] tabular-nums outline-none focus:border-[var(--lime)]"
              />
            </div>
          )}
        </div>

        <ul className="space-y-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-[13px] text-[var(--ink-2)]">
          {targetPlan.capabilities.map((cap) => (
            <li key={cap} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
              <span>{cap}</span>
            </li>
          ))}
        </ul>

        <p className="flex items-start gap-2 text-[12px] leading-relaxed text-[var(--ink-3)]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          <span>
            Spreadsheet processing remains 100% browser-local. Local limits are enforced in-tab UX while Team seats, Shared Library, and signed CLI tokens are server-enforced.
          </span>
        </p>

        {!user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
            <p className="text-[12px] text-[var(--ink-2)]">
              Sign in to attach a 14-day Pro trial or subscription to your account.
            </p>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="md" onClick={closeUpgradePrompt}>
                Keep working free
              </Button>
              <Link to="/sign-in?next=/app/billing" onClick={closeUpgradePrompt}>
                <Button
                  variant="primary"
                  size="md"
                  shape="pill"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Sign in to continue
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--line)] pt-3">
            <Button variant="ghost" size="md" onClick={closeUpgradePrompt}>
              Not now
            </Button>
            {canStartTrial && (
              <Button
                variant="secondary"
                size="md"
                shape="pill"
                loading={busy}
                leadingIcon={<Sparkles className="h-4 w-4 text-[var(--lime)]" />}
                onClick={() => void handleStartTrial()}
              >
                Start 14-day Pro trial (no card)
              </Button>
            )}
            <Button
              variant="primary"
              size="md"
              shape="pill"
              loading={busy}
              trailingIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => void handleCheckout()}
            >
              Upgrade to {targetPlan.name}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
