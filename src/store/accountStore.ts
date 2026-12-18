import type { Session, User } from '@supabase/supabase-js';
import type { JWK } from 'jose';
import { create } from 'zustand';
import {
  isTelemetryOptedIn,
  setTelemetryOptedIn,
  trackTelemetryEvent,
} from '../analytics/telemetry';
import type {
  BillingInterval,
  FeatureKey,
  LimitKey,
  PaidPlanId,
} from '../config/plans';
import {
  canFeature,
  clearCachedEntitlementToken,
  createSignedOutEntitlementState,
  getLimit,
  getTrialDaysLeft,
  incrementLocalUsageCounter,
  isUsageSyncOptedIn,
  loadCachedEntitlementToken,
  loadLocalUsageCounter,
  saveCachedEntitlementToken,
  setUsageSyncOptedIn,
  stateFromVerifiedPayload,
  toCoreEntitlementLimits,
  verifyEntitlementToken,
  type ClientEntitlementState,
  type MonthlyUsageCounter,
} from '../entitlements/entitlementManager';
import { getSupabaseClient, type ProfileRow } from '../lib/supabase';
import { registerEntitlementBridge } from './entitlementBridge';
import { getPlatformExecutor } from './workbenchStore';

export interface UpgradePromptState {
  open: boolean;
  blockedAction: string;
  reason: string;
  requiredPlan: PaidPlanId;
  featureKey?: FeatureKey;
  limitKey?: LimitKey;
}

interface AccountStoreState {
  initialized: boolean;
  loadingAuth: boolean;
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  entitlement: ClientEntitlementState;
  usage: MonthlyUsageCounter;
  usageSyncOptIn: boolean;
  telemetryOptIn: boolean;
  sessionExpiredNotice: boolean;
  upgradePrompt: UpgradePromptState | null;
  feedbackOpen: boolean;

  can: (feature: FeatureKey) => boolean;
  limit: (key: LimitKey) => number | null;
  trialDaysLeft: () => number | null;

  initialize: () => Promise<void>;
  dismissSessionExpiredNotice: () => void;
  refreshEntitlement: (opts?: { reconcile?: boolean }) => Promise<ClientEntitlementState>;
  startProTrial: () => Promise<void>;
  beginCheckout: (params: {
    plan: PaidPlanId;
    interval: BillingInterval;
    quantity?: number;
    returnUrl?: string;
  }) => Promise<string>;
  openBillingPortal: () => Promise<string>;
  pollAfterCheckout: () => Promise<ClientEntitlementState>;
  recordProcessedRows: (rowsDelta: number) => void;
  setUsageSyncEnabled: (enabled: boolean) => void;
  setTelemetryEnabled: (enabled: boolean) => void;
  openUpgradePrompt: (prompt: Omit<UpgradePromptState, 'open'>) => void;
  closeUpgradePrompt: () => void;
  requireFeature: (params: {
    feature: FeatureKey;
    blockedAction: string;
    reason: string;
    requiredPlan?: PaidPlanId;
  }) => boolean;
  exportAccountData: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  signOut: () => Promise<void>;
  setFeedbackOpen: (open: boolean) => void;
}

let authSubscriptionAttached = false;

function applyEntitlementToExecutor(entitlement: ClientEntitlementState): void {
  try {
    getPlatformExecutor().setEntitlements(toCoreEntitlementLimits(entitlement));
  } catch {
    // Executor may not be initialized in pure unit test contexts
  }
}

export const useAccountStore = create<AccountStoreState>((set, get) => ({
  initialized: false,
  loadingAuth: true,
  session: null,
  user: null,
  profile: null,
  entitlement: createSignedOutEntitlementState(),
  usage: loadLocalUsageCounter(),
  usageSyncOptIn: isUsageSyncOptedIn(),
  telemetryOptIn: isTelemetryOptedIn(),
  sessionExpiredNotice: false,
  upgradePrompt: null,
  feedbackOpen: false,

  can: (feature) => canFeature(get().entitlement, feature),
  limit: (key) => getLimit(get().entitlement, key),
  trialDaysLeft: () => getTrialDaysLeft(get().entitlement),

  dismissSessionExpiredNotice: () => set({ sessionExpiredNotice: false }),

  initialize: async () => {
    // Hydrate cached signed EdDSA token first for offline support
    const cached = await loadCachedEntitlementToken();
    if (cached) {
      const offline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
      const verified = await verifyEntitlementToken(cached.token, {
        publicJwk: cached.publicJwk,
        allowOfflineGrace: offline || true,
      });
      if (verified.valid && verified.payload) {
        const entState = stateFromVerifiedPayload(verified.payload, verified.status);
        set({ entitlement: entState });
        applyEntitlementToExecutor(entState);
      }
    }

    const client = getSupabaseClient();
    if (!client) {
      set({ initialized: true, loadingAuth: false });
      applyEntitlementToExecutor(get().entitlement);
      return;
    }

    const loadProfile = async (userId: string) => {
      const { data } = await client
        .from('profiles')
        .select('id, display_name, plan, trial_started_at, trial_ends_at, trial_used, created_at')
        .eq('id', userId)
        .maybeSingle();
      if (data) {
        set({ profile: data as ProfileRow });
      }
    };

    const { data } = await client.auth.getSession();
    const initialSession = data.session ?? null;
    set({
      session: initialSession,
      user: initialSession?.user ?? null,
      loadingAuth: false,
      initialized: true,
    });

    if (initialSession?.user) {
      void loadProfile(initialSession.user.id);
      void get().refreshEntitlement();
    } else {
      applyEntitlementToExecutor(get().entitlement);
    }

    if (!authSubscriptionAttached) {
      authSubscriptionAttached = true;
      client.auth.onAuthStateChange((event, nextSession) => {
        const hadUser = Boolean(get().user);
        const nextUser = nextSession?.user ?? null;

        set({
          session: nextSession,
          user: nextUser,
        });

        if (event === 'SIGNED_OUT' && hadUser) {
          // Session expired or user signed out: NEVER wipe local workbench RAM tables!
          set({
            profile: null,
            entitlement: createSignedOutEntitlementState(),
            sessionExpiredNotice: true,
          });
          applyEntitlementToExecutor(get().entitlement);
          void clearCachedEntitlementToken();
          return;
        }

        if (nextUser) {
          set({ sessionExpiredNotice: false });
          void loadProfile(nextUser.id);
          void get().refreshEntitlement();
        }
      });
    }
  },

  refreshEntitlement: async (opts) => {
    const { session } = get();
    if (!session?.access_token) {
      const cached = await loadCachedEntitlementToken();
      if (cached) {
        const verified = await verifyEntitlementToken(cached.token, {
          publicJwk: cached.publicJwk,
          allowOfflineGrace: true,
        });
        if (verified.valid && verified.payload) {
          const offlineState = stateFromVerifiedPayload(verified.payload, verified.status);
          set({ entitlement: offlineState });
          applyEntitlementToExecutor(offlineState);
          return offlineState;
        }
      }
      const signedOut = createSignedOutEntitlementState();
      set({ entitlement: signedOut });
      applyEntitlementToExecutor(signedOut);
      return signedOut;
    }

    try {
      const query = opts?.reconcile ? '?reconcile=1' : '';
      const res = await fetch(`/api/entitlement${query}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        token: string;
        publicJwk?: JWK;
      };

      const verified = await verifyEntitlementToken(json.token, {
        publicJwk: json.publicJwk,
      });
      if (!verified.valid || !verified.payload) {
        throw new Error(verified.reason ?? 'Invalid server entitlement signature');
      }

      await saveCachedEntitlementToken({
        userId: verified.payload.sub,
        token: json.token,
        publicJwk: json.publicJwk,
      });

      const nextState = stateFromVerifiedPayload(verified.payload, verified.status);
      set({ entitlement: nextState });
      applyEntitlementToExecutor(nextState);
      return nextState;
    } catch {
      // Offline / network failure -> fall back cleanly to 7-day offline grace if cached token exists
      const cached = await loadCachedEntitlementToken();
      if (cached) {
        const verified = await verifyEntitlementToken(cached.token, {
          publicJwk: cached.publicJwk,
          allowOfflineGrace: true,
        });
        if (verified.valid && verified.payload) {
          const graceState = stateFromVerifiedPayload(
            verified.payload,
            'offline-grace',
          );
          set({ entitlement: graceState });
          applyEntitlementToExecutor(graceState);
          return graceState;
        }
      }
      return get().entitlement;
    }
  },

  startProTrial: async () => {
    const { session } = get();
    if (!session?.access_token) {
      throw new Error('Sign in first to activate your 14-day Pro trial without a card.');
    }
    const res = await fetch('/api/entitlement', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ action: 'start-trial' }),
    });
    const json = (await res.json()) as {
      token?: string;
      publicJwk?: JWK;
      error?: string;
    };
    if (!res.ok || !json.token) {
      throw new Error(json.error ?? 'Could not activate Pro trial.');
    }
    const verified = await verifyEntitlementToken(json.token, {
      publicJwk: json.publicJwk,
    });
    if (!verified.valid || !verified.payload) {
      throw new Error('Signed trial token failed verification.');
    }
    await saveCachedEntitlementToken({
      userId: verified.payload.sub,
      token: json.token,
      publicJwk: json.publicJwk,
    });
    const nextState = stateFromVerifiedPayload(verified.payload, verified.status);
    set({ entitlement: nextState });
    applyEntitlementToExecutor(nextState);
  },

  beginCheckout: async ({ plan, interval, quantity, returnUrl }) => {
    const { session } = get();
    if (!session?.access_token) {
      throw new Error('Sign in before starting checkout so your plan attaches to your account.');
    }
    void trackTelemetryEvent('checkout_started', { plan, interval });
    const res = await fetch('/api/billing/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ plan, interval, quantity, returnUrl }),
    });
    const json = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      throw new Error(json.error ?? 'Unable to create checkout session.');
    }
    return json.url;
  },

  openBillingPortal: async () => {
    const { session } = get();
    if (!session?.access_token) {
      throw new Error('Sign in to open the billing portal.');
    }
    const res = await fetch('/api/billing/portal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({}),
    });
    const json = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      throw new Error(json.error ?? 'Unable to open customer billing portal.');
    }
    return json.url;
  },

  pollAfterCheckout: async () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const next = await get().refreshEntitlement({ reconcile: true });
      if (next.plan !== 'free' && (next.status === 'active' || next.status === 'trialing')) {
        return next;
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    return get().refreshEntitlement({ reconcile: true });
  },

  recordProcessedRows: (rowsDelta) => {
    const nextUsage = incrementLocalUsageCounter(rowsDelta);
    set({ usage: nextUsage });
    const { session, usageSyncOptIn } = get();
    if (usageSyncOptIn && session?.access_token) {
      void fetch('/api/entitlement', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ALVEIL-Client',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: 'sync-usage',
          monthKey: nextUsage.monthKey,
          rowsProcessed: nextUsage.rowsProcessed,
          operationsRun: nextUsage.operationsRun,
        }),
      }).catch(() => undefined);
    }
  },

  setUsageSyncEnabled: (enabled) => {
    setUsageSyncOptedIn(enabled);
    set({ usageSyncOptIn: enabled });
  },

  setTelemetryEnabled: (enabled) => {
    setTelemetryOptedIn(enabled);
    set({ telemetryOptIn: enabled });
  },

  openUpgradePrompt: (prompt) => {
    void trackTelemetryEvent('upgrade_viewed', {
      plan: prompt.requiredPlan,
      feature: prompt.featureKey,
    });
    set({
      upgradePrompt: {
        ...prompt,
        open: true,
      },
    });
  },

  closeUpgradePrompt: () => set({ upgradePrompt: null }),

  requireFeature: ({ feature, blockedAction, reason, requiredPlan }) => {
    const allowed = canFeature(get().entitlement, feature);
    if (allowed) {
      return true;
    }
    get().openUpgradePrompt({
      blockedAction,
      reason,
      requiredPlan: requiredPlan ?? (feature === 'sharedLibrary' ? 'team' : 'pro'),
      featureKey: feature,
    });
    return false;
  },

  exportAccountData: async () => {
    const { session } = get();
    if (!session?.access_token) {
      throw new Error('Sign in to export your account and configuration data.');
    }
    const res = await fetch('/api/account/export', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error ?? 'Failed to export account data.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `alveil-account-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  deleteAccount: async () => {
    const { session } = get();
    if (!session?.access_token) {
      throw new Error('Sign in to delete your account.');
    }
    const res = await fetch('/api/account/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ confirm: 'DELETE' }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? 'Account deletion failed.');
    }
    await clearCachedEntitlementToken();
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut().catch(() => undefined);
    }
    set({
      session: null,
      user: null,
      profile: null,
      entitlement: createSignedOutEntitlementState(),
      sessionExpiredNotice: false,
    });
    applyEntitlementToExecutor(get().entitlement);
  },

  signOut: async () => {
    await clearCachedEntitlementToken();
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    set({
      session: null,
      user: null,
      profile: null,
      entitlement: createSignedOutEntitlementState(),
      sessionExpiredNotice: false,
    });
    applyEntitlementToExecutor(get().entitlement);
  },

  setFeedbackOpen: (open) => set({ feedbackOpen: open }),
}));

registerEntitlementBridge({
  canFeature: (feature) => useAccountStore.getState().can(feature),
  getLimit: (key) => useAccountStore.getState().limit(key),
  recordProcessedRows: (rowsDelta) => useAccountStore.getState().recordProcessedRows(rowsDelta),
  openUpgradePrompt: (req) => useAccountStore.getState().openUpgradePrompt(req),
  trackTelemetry: (event, props) => {
    void trackTelemetryEvent(event, props);
  },
});
