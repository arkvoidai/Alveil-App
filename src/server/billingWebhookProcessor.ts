import crypto from 'node:crypto';
import type { BillingInterval, PlanId } from '../config/plans';
import type {
  BillingEvent,
  BillingHeaders,
  BillingProvider,
  NormalizedSubscriptionState,
  SubscriptionStatus,
} from '../billing/types';

export interface StoredSubscriptionRow {
  userId: string;
  provider: 'paddle' | 'polar';
  providerSubscriptionId: string;
  providerCustomerId: string | null;
  plan: PlanId;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  seatQuantity: number;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  lastEventAt: string;
}

export interface BillingStore {
  hasProcessedEvent(eventId: string): Promise<boolean>;
  recordEvent(params: {
    eventId: string;
    provider: 'paddle' | 'polar';
    eventType: string;
    occurredAt: string;
    subscriptionId: string | null;
    payloadHash: string;
    status: 'processed' | 'ignored_stale' | 'failed';
  }): Promise<void>;
  getSubscriptionByProviderId(
    providerSubscriptionId: string,
  ): Promise<StoredSubscriptionRow | null>;
  findUserIdByCustomerId(providerCustomerId: string): Promise<string | null>;
  upsertBillingCustomer(params: {
    userId: string;
    provider: 'paddle' | 'polar';
    providerCustomerId: string;
    email?: string | null;
  }): Promise<void>;
  upsertSubscriptionAndProfile(row: StoredSubscriptionRow): Promise<void>;
}

export interface WebhookProcessOutcome {
  readonly eventId: string;
  readonly outcome: 'processed' | 'ignored_duplicate' | 'ignored_stale' | 'skipped_no_sub';
  readonly subscription?: StoredSubscriptionRow;
}

function sha256Hex(rawBody: string | Uint8Array): string {
  return crypto.createHash('sha256').update(rawBody).digest('hex');
}

export function effectivePlanForStatus(
  plan: PlanId,
  status: SubscriptionStatus,
): PlanId {
  if (status === 'active' || status === 'trialing' || status === 'past_due') {
    return plan;
  }
  return 'free';
}

export async function applyNormalizedSubscription(
  state: NormalizedSubscriptionState,
  store: BillingStore,
): Promise<{ outcome: 'processed' | 'ignored_stale' | 'skipped_no_user'; row?: StoredSubscriptionRow }> {
  const existing = await store.getSubscriptionByProviderId(
    state.providerSubscriptionId,
  );

  if (existing) {
    const incomingMs = Date.parse(state.occurredAt);
    const existingMs = Date.parse(existing.lastEventAt);
    if (!Number.isNaN(incomingMs) && !Number.isNaN(existingMs) && incomingMs < existingMs) {
      return { outcome: 'ignored_stale', row: existing };
    }
  }

  let resolvedUserId = state.userId ?? existing?.userId ?? null;
  if (!resolvedUserId && state.providerCustomerId) {
    resolvedUserId = await store.findUserIdByCustomerId(state.providerCustomerId);
  }
  if (!resolvedUserId) {
    return { outcome: 'skipped_no_user' };
  }

  if (state.providerCustomerId) {
    await store.upsertBillingCustomer({
      userId: resolvedUserId,
      provider: state.provider,
      providerCustomerId: state.providerCustomerId,
    });
  }

  const nextRow: StoredSubscriptionRow = {
    userId: resolvedUserId,
    provider: state.provider,
    providerSubscriptionId: state.providerSubscriptionId,
    providerCustomerId:
      state.providerCustomerId ?? existing?.providerCustomerId ?? null,
    plan: state.plan,
    billingInterval: state.interval,
    status: state.status,
    seatQuantity: state.seatQuantity,
    currentPeriodEnd: state.currentPeriodEnd,
    cancelAtPeriodEnd: state.cancelAtPeriodEnd,
    lastEventAt: state.occurredAt,
  };

  await store.upsertSubscriptionAndProfile(nextRow);
  return { outcome: 'processed', row: nextRow };
}

export async function processBillingWebhook(params: {
  provider: BillingProvider;
  rawBody: string | Uint8Array;
  headers: BillingHeaders;
  store: BillingStore;
}): Promise<WebhookProcessOutcome[]> {
  const events: BillingEvent[] = await params.provider.handleWebhook(
    params.rawBody,
    params.headers,
  );
  const payloadHash = sha256Hex(params.rawBody);
  const outcomes: WebhookProcessOutcome[] = [];

  for (const ev of events) {
    const alreadySeen = await params.store.hasProcessedEvent(ev.eventId);
    if (alreadySeen) {
      outcomes.push({ eventId: ev.eventId, outcome: 'ignored_duplicate' });
      continue;
    }

    if (!ev.providerSubscriptionId) {
      if (ev.userId && ev.providerCustomerId) {
        await params.store.upsertBillingCustomer({
          userId: ev.userId,
          provider: ev.provider,
          providerCustomerId: ev.providerCustomerId,
          email: ev.customerEmail,
        });
      }
      await params.store.recordEvent({
        eventId: ev.eventId,
        provider: ev.provider,
        eventType: ev.kind,
        occurredAt: ev.occurredAt,
        subscriptionId: null,
        payloadHash,
        status: 'processed',
      });
      outcomes.push({ eventId: ev.eventId, outcome: 'skipped_no_sub' });
      continue;
    }

    const applied = await applyNormalizedSubscription(
      {
        provider: ev.provider,
        providerCustomerId: ev.providerCustomerId,
        providerSubscriptionId: ev.providerSubscriptionId,
        userId: ev.userId,
        plan: ev.plan,
        interval: ev.interval,
        status: ev.status,
        seatQuantity: ev.seatQuantity,
        currentPeriodEnd: ev.currentPeriodEnd,
        cancelAtPeriodEnd: ev.cancelAtPeriodEnd,
        occurredAt: ev.occurredAt,
      },
      params.store,
    );

    await params.store.recordEvent({
      eventId: ev.eventId,
      provider: ev.provider,
      eventType: ev.kind,
      occurredAt: ev.occurredAt,
      subscriptionId: ev.providerSubscriptionId,
      payloadHash,
      status: applied.outcome === 'ignored_stale' ? 'ignored_stale' : 'processed',
    });

    outcomes.push({
      eventId: ev.eventId,
      outcome:
        applied.outcome === 'ignored_stale'
          ? 'ignored_stale'
          : applied.outcome === 'skipped_no_user'
            ? 'skipped_no_sub'
            : 'processed',
      subscription: applied.row,
    });
  }

  return outcomes;
}

export async function reconcileSubscriptionFromProvider(params: {
  provider: BillingProvider;
  providerSubscriptionId: string;
  store: BillingStore;
}): Promise<StoredSubscriptionRow | null> {
  if (!params.provider.reconcileSubscription) {
    return null;
  }
  const latest = await params.provider.reconcileSubscription(
    params.providerSubscriptionId,
  );
  if (!latest) {
    return null;
  }
  const applied = await applyNormalizedSubscription(latest, params.store);
  return applied.row ?? null;
}

/**
 * Pure in-memory BillingStore reference implementation used in tests and local harnesses.
 */
export function createInMemoryBillingStore(): BillingStore & {
  events: Map<string, { status: string; occurredAt: string }>;
  subscriptions: Map<string, StoredSubscriptionRow>;
  profilesPlan: Map<string, PlanId>;
  customers: Map<string, string>;
} {
  const events = new Map<string, { status: string; occurredAt: string }>();
  const subscriptions = new Map<string, StoredSubscriptionRow>();
  const profilesPlan = new Map<string, PlanId>();
  const customers = new Map<string, string>();

  return {
    events,
    subscriptions,
    profilesPlan,
    customers,
    async hasProcessedEvent(eventId) {
      return events.has(eventId);
    },
    async recordEvent(p) {
      events.set(p.eventId, { status: p.status, occurredAt: p.occurredAt });
    },
    async getSubscriptionByProviderId(subId) {
      return subscriptions.get(subId) ?? null;
    },
    async findUserIdByCustomerId(customerId) {
      return customers.get(customerId) ?? null;
    },
    async upsertBillingCustomer(p) {
      customers.set(p.providerCustomerId, p.userId);
    },
    async upsertSubscriptionAndProfile(row) {
      subscriptions.set(row.providerSubscriptionId, row);
      profilesPlan.set(row.userId, effectivePlanForStatus(row.plan, row.status));
    },
  };
}
