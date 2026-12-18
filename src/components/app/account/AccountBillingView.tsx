import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  EARLY_ACCESS_LABEL,
  formatPlanTotalPrice,
  getPlanDefinition,
  PLANS,
  type BillingInterval,
  type PaidPlanId,
} from '../../../config/plans';
import { useAccountStore } from '../../../store/accountStore';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  ProgressBar,
  Segmented,
  Switch,
  toast,
} from '../../ui';

export function AccountBillingView({
  initialSection = 'account',
}: {
  initialSection?: 'account' | 'billing';
}) {
  const location = useLocation();
  const navigate = useNavigate();

  const user = useAccountStore((s) => s.user);
  const profile = useAccountStore((s) => s.profile);
  const entitlement = useAccountStore((s) => s.entitlement);
  const usage = useAccountStore((s) => s.usage);
  const usageSyncOptIn = useAccountStore((s) => s.usageSyncOptIn);
  const telemetryOptIn = useAccountStore((s) => s.telemetryOptIn);
  const sessionExpiredNotice = useAccountStore((s) => s.sessionExpiredNotice);
  const trialDaysLeft = useAccountStore((s) => s.trialDaysLeft);

  const dismissSessionExpiredNotice = useAccountStore(
    (s) => s.dismissSessionExpiredNotice,
  );
  const refreshEntitlement = useAccountStore((s) => s.refreshEntitlement);
  const pollAfterCheckout = useAccountStore((s) => s.pollAfterCheckout);
  const startProTrial = useAccountStore((s) => s.startProTrial);
  const beginCheckout = useAccountStore((s) => s.beginCheckout);
  const openBillingPortal = useAccountStore((s) => s.openBillingPortal);
  const setUsageSyncEnabled = useAccountStore((s) => s.setUsageSyncEnabled);
  const setTelemetryEnabled = useAccountStore((s) => s.setTelemetryEnabled);
  const exportAccountData = useAccountStore((s) => s.exportAccountData);
  const deleteAccount = useAccountStore((s) => s.deleteAccount);
  const signOut = useAccountStore((s) => s.signOut);

  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const [section, setSection] = useState<'account' | 'billing'>(initialSection);
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [teamSeats, setTeamSeats] = useState<number>(3);
  const [pollingCheckout, setPollingCheckout] = useState(false);
  const [checkoutConfirmedPlan, setCheckoutConfirmedPlan] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Handle return from Paddle Checkout (?checkout=success)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('checkout') === 'success' && user) {
      setPollingCheckout(true);
      void pollAfterCheckout()
        .then((next) => {
          if (next.plan !== 'free') {
            setCheckoutConfirmedPlan(getPlanDefinition(next.plan).name);
            toast('Subscription active', {
              description: `ALVEIL ${getPlanDefinition(next.plan).name} is now active on your account.`,
              tone: 'success',
            });
          }
          navigate(location.pathname, { replace: true });
        })
        .finally(() => {
          setPollingCheckout(false);
        });
    }
  }, [location.pathname, location.search, navigate, pollAfterCheckout, user]);

  const currentPlan = getPlanDefinition(entitlement.plan);
  const daysLeft = trialDaysLeft();
  const maxRows = entitlement.limits.maxRowsPerOperation ?? 500_000;
  const rowProgressPercent = Math.min(
    100,
    Math.round((usage.rowsProcessed / maxRows) * 100),
  );

  const canStartTrial =
    user !== null &&
    entitlement.plan === 'free' &&
    !profile?.trial_used;

  const handleStartTrial = async () => {
    setActionBusy(true);
    try {
      await startProTrial();
      toast('14-day Pro trial started', {
        description: 'No card required. Signed 7-day entitlement token cached locally.',
        tone: 'success',
      });
    } catch (err) {
      toast('Trial could not start', {
        description: err instanceof Error ? err.message : 'Unable to start Pro trial.',
        tone: 'error',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckout = async (targetPlan: PaidPlanId) => {
    setActionBusy(true);
    try {
      const url = await beginCheckout({
        plan: targetPlan,
        interval,
        quantity: targetPlan === 'team' ? teamSeats : 1,
        returnUrl: `${window.location.origin}/app/billing?checkout=success`,
      });
      window.location.assign(url);
    } catch (err) {
      toast('Checkout unavailable', {
        description: err instanceof Error ? err.message : 'Unable to launch checkout.',
        tone: 'error',
      });
      setActionBusy(false);
    }
  };

  const handleOpenPortal = async () => {
    setActionBusy(true);
    try {
      const url = await openBillingPortal();
      window.location.assign(url);
    } catch (err) {
      toast('Billing portal unavailable', {
        description: err instanceof Error ? err.message : 'Unable to open portal.',
        tone: 'error',
      });
      setActionBusy(false);
    }
  };

  const handleExportAccountData = async () => {
    setActionBusy(true);
    try {
      await exportAccountData();
      toast('Account data exported', {
        description: 'Downloaded profile, billing metadata, workflows, and team memberships (zero spreadsheet rows).',
        tone: 'success',
      });
    } catch (err) {
      toast('Export failed', {
        description: err instanceof Error ? err.message : 'Could not export account data.',
        tone: 'error',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (deleteConfirmText.trim() !== 'DELETE') {
      toast('Type DELETE to confirm permanent account removal', { tone: 'error' });
      return;
    }
    setActionBusy(true);
    try {
      await deleteAccount();
      setDeleteModalOpen(false);
      setDeleteConfirmText('');
      toast('Account permanently deleted', {
        description: 'Profile, workflows, and memberships deleted. Your local tab files remain untouched in RAM.',
        tone: 'info',
      });
    } catch (err) {
      toast('Deletion failed', {
        description: err instanceof Error ? err.message : 'Could not delete account.',
        tone: 'error',
      });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Account & subscription</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Identity, usage, and billing
          </h1>
          <p className="mt-1.5 max-w-[64ch] text-[15px] text-[var(--ink-2)]">
            Servers store only your account identity, saved configs, team roles, subscription state, and optional integer counters. Spreadsheets stay on this device.
          </p>
        </div>

        <Segmented<'account' | 'billing'>
          ariaLabel="Account or Billing view"
          surface="dark"
          value={section}
          onChange={(next) => {
            setSection(next);
            setActiveNav(next);
          }}
          options={[
            { value: 'account', label: 'Account & privacy' },
            { value: 'billing', label: 'Plan & billing' },
          ]}
        />
      </div>

      {/* Banners: Session expiry, Checkout polling/confirm, Past due */}
      {sessionExpiredNotice && (
        <Card radius="md" surface="subtle" padding="md" className="border-[var(--cat-only-a-on-dark)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--cat-only-a-on-dark)]" />
              <div className="text-[13px]">
                <p className="font-medium text-[var(--ink)]">Session signed out or expired</p>
                <p className="text-[var(--ink-2)]">
                  Your spreadsheets and open tables in tab RAM were preserved. Sign back in anytime to re-sync entitlements or team workflows.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={dismissSessionExpiredNotice}>
                Dismiss
              </Button>
              <Link to="/sign-in?next=/app/account">
                <Button variant="primary" size="sm" shape="pill">
                  Sign in again
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      )}

      {pollingCheckout && (
        <Card radius="md" surface="subtle" padding="md" className="space-y-2 border-[var(--lime)]/40">
          <p className="text-[14px] font-medium text-[var(--ink)]">
            Confirming your subscription with Paddle…
          </p>
          <ProgressBar value={65} />
        </Card>
      )}

      {checkoutConfirmedPlan && (
        <Card radius="md" surface="subtle" padding="md" className="border-[var(--lime)]/50">
          <div className="flex items-center gap-3 text-[14px]">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--lime)]" />
            <div>
              <p className="font-medium text-[var(--ink)]">
                Welcome to ALVEIL {checkoutConfirmedPlan}
              </p>
              <p className="text-[13px] text-[var(--ink-2)]">
                Your signed EdDSA entitlement token is active and cached locally for offline work.
              </p>
            </div>
          </div>
        </Card>
      )}

      {entitlement.status === 'past_due' && (
        <Card radius="md" surface="subtle" padding="md" className="border-[var(--cat-differs-on-dark)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-[13px]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cat-differs-on-dark)]" />
              <div>
                <p className="font-medium text-[var(--ink)]">
                  Payment retry needed — your local work is not locked
                </p>
                <p className="text-[var(--ink-2)]">
                  Your last renewal payment failed. All local spreadsheets and projects remain accessible while you update your payment method in the Paddle billing portal.
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              loading={actionBusy}
              onClick={() => void handleOpenPortal()}
            >
              Update payment method
            </Button>
          </div>
        </Card>
      )}

      {/* Signed-out prompt if visitor arrives here directly */}
      {!user && (
        <Card radius="lg" surface="subtle" padding="lg">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-label-subtle">Signed-out workspace</p>
              <h2 className="font-display text-[20px] font-medium text-[var(--ink)]">
                Using ALVEIL without an account
              </h2>
              <p className="max-w-[58ch] text-[14px] text-[var(--ink-2)]">
                You can clean, check, compare, and export spreadsheets signed-out. Sign in with Magic Link or Google to activate a 14-day Pro trial, manage subscriptions, or share team workflows.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <Link to="/pricing">
                <Button variant="secondary" size="md" shape="pill">
                  View pricing
                </Button>
              </Link>
              <Link to="/sign-in?next=/app/account">
                <Button
                  variant="primary"
                  size="md"
                  shape="pill"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Sign in
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      )}

      {section === 'account' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Profile & Entitlement Summary */}
          <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-label-subtle">Profile</p>
                <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)]">
                  {user?.email ?? 'Signed-out local session'}
                </h2>
                <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                  {user
                    ? `Signed-in entitlement · Verified ${entitlement.isOfflineGrace ? 'via 7-day offline grace cache' : 'via EdDSA signature'}`
                    : 'Local Free tier'}
                </p>
              </div>
              <Badge surface="dark" tone={entitlement.plan === 'free' ? 'neutral' : 'accent'} showIcon={false}>
                {currentPlan.name} plan
              </Badge>
            </div>

            {daysLeft !== null && (
              <div className="rounded-[12px] border border-[var(--lime)]/40 bg-[var(--lime-soft)] px-4 py-3 text-[13px] text-[var(--ink)]">
                <strong>Pro trial active:</strong> {daysLeft} {daysLeft === 1 ? 'day' : 'days'} remaining · No card charged unless you upgrade.
              </div>
            )}

            <dl className="grid grid-cols-2 gap-3 text-[13px] border-t border-[var(--line)] pt-4 tabular-nums">
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
                  Row cap per run
                </dt>
                <dd className="mt-1 font-medium text-[var(--ink)]">
                  {entitlement.limits.maxRowsPerOperation?.toLocaleString() ?? 'Unlimited'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
                  Max files per run
                </dt>
                <dd className="mt-1 font-medium text-[var(--ink)]">
                  {entitlement.limits.maxFilesPerRun ?? 'Unlimited'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
                  Billing status
                </dt>
                <dd className="mt-1 font-medium text-[var(--ink)] capitalize">
                  {entitlement.status.replace('_', ' ')}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
                  Next renewal / expiry
                </dt>
                <dd className="mt-1 font-medium text-[var(--ink)]">
                  {entitlement.currentPeriodEnd
                    ? new Date(entitlement.currentPeriodEnd).toLocaleDateString()
                    : '—'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--line)] pt-4">
              {user && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    shape="pill"
                    onClick={() => void refreshEntitlement({ reconcile: true })}
                  >
                    Refresh entitlement token
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    leadingIcon={<LogOut className="h-4 w-4" />}
                    onClick={() => void signOut().then(() => toast('Signed out', { tone: 'info' }))}
                  >
                    Sign out
                  </Button>
                </>
              )}
              {canStartTrial && (
                <Button
                  variant="primary"
                  size="sm"
                  shape="pill"
                  loading={actionBusy}
                  leadingIcon={<Sparkles className="h-3.5 w-3.5" />}
                  onClick={() => void handleStartTrial()}
                >
                  Start 14-day Pro trial (no card)
                </Button>
              )}
            </div>
          </Card>

          {/* Local Usage & Opt-in Telemetry */}
          <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-6 space-y-5">
            <div>
              <p className="text-label-subtle">Integer usage meter ({usage.monthKey})</p>
              <h2 className="mt-1 font-display text-[20px] font-medium text-[var(--ink)]">
                {usage.rowsProcessed.toLocaleString()} rows processed locally this month
              </h2>
              <p className="mt-1 text-[13px] text-[var(--ink-2)] tabular-nums">
                Across {usage.operationsRun.toLocaleString()} local operations · Counts integers only, never filenames or cell contents.
              </p>
            </div>

            <ProgressBar value={rowProgressPercent} />

            <div className="space-y-3 border-t border-[var(--line)] pt-4">
              <div className="flex items-start justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--ink)]">
                    Sync monthly integer counters to account
                  </p>
                  <p className="text-[12px] text-[var(--ink-2)]">
                    Off by default. Sends only month key, total rows processed, and run count (strictly integers).
                  </p>
                </div>
                <Switch
                  checked={usageSyncOptIn}
                  onCheckedChange={setUsageSyncEnabled}
                  aria-label="Sync monthly integer counters to account"
                />
              </div>

              <div className="flex items-start justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--ink)]">
                    Allow minimal product telemetry
                  </p>
                  <p className="text-[12px] text-[var(--ink-2)]">
                    Off by default. Drops any non-allowlisted event, nested object, or string longer than 40 characters before network send.
                  </p>
                </div>
                <Switch
                  checked={telemetryOptIn}
                  onCheckedChange={setTelemetryEnabled}
                  aria-label="Allow minimal product telemetry"
                />
              </div>
            </div>
          </Card>

          {/* GDPR / DPDP Data Rights */}
          <Card radius="lg" surface="subtle" padding="lg" className="lg:col-span-12">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <p className="text-label-subtle">Account data portability & deletion</p>
                <h2 className="font-display text-[18px] font-medium text-[var(--ink)]">
                  Export or permanently erase your account
                </h2>
                <p className="max-w-[66ch] text-[13px] text-[var(--ink-2)]">
                  Exports include only your profile, saved configurations, subscription metadata, and org memberships (zero spreadsheet contents). Account deletion removes your profile, auth user, workflows, and memberships server-side.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Button
                  variant="secondary"
                  size="md"
                  shape="pill"
                  disabled={!user || actionBusy}
                  leadingIcon={<Download className="h-4 w-4" />}
                  onClick={() => void handleExportAccountData()}
                >
                  Export my data
                </Button>
                <Button
                  variant="quiet-danger"
                  size="md"
                  disabled={!user || actionBusy}
                  leadingIcon={<Trash2 className="h-4 w-4" />}
                  onClick={() => setDeleteModalOpen(true)}
                >
                  Delete account
                </Button>
              </div>
            </div>
          </Card>
        </div>
      ) : (
        /* BILLING SECTION */
        <div className="space-y-5">
          {/* Active Subscription Overview */}
          <Card radius="lg" surface="subtle" padding="lg">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-label-subtle">Current billing status</p>
                  <Badge surface="dark" tone="accent" showIcon={false}>
                    {EARLY_ACCESS_LABEL}
                  </Badge>
                </div>
                <h2 className="font-display text-[22px] font-medium text-[var(--ink)]">
                  ALVEIL {currentPlan.name}
                  {entitlement.plan === 'team' && entitlement.limits.teamSeats
                    ? ` · ${entitlement.limits.teamSeats} seats`
                    : ''}
                </h2>
                <p className="text-[13px] text-[var(--ink-2)]">
                  {entitlement.cancelAtPeriodEnd && entitlement.currentPeriodEnd
                    ? `Scheduled to cancel at end of billing period (${new Date(entitlement.currentPeriodEnd).toLocaleDateString()}).`
                    : entitlement.currentPeriodEnd
                      ? `Next renewal: ${new Date(entitlement.currentPeriodEnd).toLocaleDateString()} · Invoices and payment methods are hosted securely by Paddle.`
                      : 'No active paid subscription on this account.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {canStartTrial && (
                  <Button
                    variant="primary"
                    size="md"
                    shape="pill"
                    loading={actionBusy}
                    leadingIcon={<Sparkles className="h-4 w-4" />}
                    onClick={() => void handleStartTrial()}
                  >
                    Start 14-day Pro trial
                  </Button>
                )}
                {user && (
                  <Button
                    variant="secondary"
                    size="md"
                    shape="pill"
                    loading={actionBusy}
                    leadingIcon={<CreditCard className="h-4 w-4" />}
                    trailingIcon={<ExternalLink className="h-3.5 w-3.5" />}
                    onClick={() => void handleOpenPortal()}
                  >
                    Manage billing & invoices
                  </Button>
                )}
              </div>
            </div>
          </Card>

          {/* Plan Selector Cards */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[19px] font-medium text-[var(--ink)]">
              Compare & switch plans
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <Segmented<BillingInterval>
                ariaLabel="Billing interval"
                surface="dark"
                value={interval}
                onChange={setInterval}
                options={[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'annual', label: 'Annual' },
                ]}
              />
              <div className="flex items-center gap-2 text-[13px]">
                <label htmlFor="billing-team-seats" className="text-[var(--ink-2)]">
                  Team seats
                </label>
                <input
                  id="billing-team-seats"
                  type="number"
                  min={2}
                  max={100}
                  value={teamSeats}
                  onChange={(e) =>
                    setTeamSeats(Math.max(2, Math.min(100, Number(e.target.value) || 2)))
                  }
                  className="h-9 w-16 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-2 text-center font-mono text-[var(--ink)] tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {PLANS.map((plan) => {
              const isCurrent = entitlement.plan === plan.id;
              const priced = formatPlanTotalPrice(plan, interval, teamSeats);
              return (
                <Card
                  key={plan.id}
                  radius="lg"
                  surface={isCurrent ? 'primary' : 'subtle'}
                  padding="lg"
                  className={[
                    'flex flex-col justify-between gap-4',
                    isCurrent ? 'border-[var(--lime)]/60' : '',
                  ].join(' ')}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-[19px] font-semibold text-[var(--ink)]">
                        {plan.name}
                      </h3>
                      {isCurrent ? (
                        <Badge surface="dark" tone="match" showIcon={false}>
                          Current plan
                        </Badge>
                      ) : plan.badge ? (
                        <Badge surface="dark" tone="neutral" showIcon={false}>
                          {plan.badge}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="font-display text-[30px] font-semibold text-[var(--ink)]">
                        ${priced.totalUsd}
                      </span>
                      <span className="text-[12px] text-[var(--ink-3)]">{priced.suffix}</span>
                    </div>
                    <p className="text-[12px] text-[var(--ink-2)]">{plan.pricingTierNotice}</p>

                    <ul className="space-y-1.5 border-t border-[var(--line)] pt-3 text-[13px] text-[var(--ink-2)]">
                      {plan.capabilities.map((cap) => (
                        <li key={cap} className="flex items-start gap-2">
                          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    {plan.id === 'free' ? (
                      <Button
                        variant="secondary"
                        size="md"
                        className="w-full"
                        disabled={isCurrent || !user}
                        onClick={() => void handleOpenPortal()}
                      >
                        {isCurrent ? 'Active (Free)' : 'Downgrade via billing portal'}
                      </Button>
                    ) : (
                      <Button
                        variant={plan.id === 'pro' ? 'primary' : 'secondary'}
                        size="md"
                        shape="pill"
                        className="w-full"
                        disabled={!user || actionBusy}
                        onClick={() => void handleCheckout(plan.id as PaidPlanId)}
                      >
                        {isCurrent
                          ? `Update ${plan.name} billing`
                          : `Choose ${plan.name}`}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          <p className="flex items-center gap-2 text-[12px] text-[var(--ink-3)]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
            <span>
              Payments, tax/VAT/GST calculation, receipts, upgrades, downgrades, cancellations, and resumes are handled cleanly via Paddle Merchant of Record. No card data touches ALVEIL.
            </span>
          </p>
        </div>
      )}

      {/* Account Deletion Confirmation Modal */}
      <Modal
        open={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeleteConfirmText('');
        }}
        title="Permanently delete your account?"
        description="This permanently erases your profile, saved config workflows, telemetry rows, and team memberships from the server."
      >
        <div className="space-y-4">
          <div className="rounded-[12px] border border-[var(--cat-differs-on-dark)]/40 bg-[var(--surface-2)] p-3.5 text-[13px] text-[var(--ink-2)]">
            If you have an active paid subscription, cancel or review it in the Paddle billing portal first so no future renewal occurs.
          </div>

          <Input
            label='Type DELETE to confirm'
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="DELETE"
          />

          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <Button
              variant="ghost"
              size="md"
              onClick={() => {
                setDeleteModalOpen(false);
                setDeleteConfirmText('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="quiet-danger"
              size="md"
              loading={actionBusy}
              disabled={deleteConfirmText.trim() !== 'DELETE'}
              leadingIcon={<UserCheck className="h-4 w-4" />}
              onClick={() => void handleConfirmDeleteAccount()}
            >
              Delete account permanently
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
