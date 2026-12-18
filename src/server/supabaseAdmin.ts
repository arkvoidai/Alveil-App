import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { BillingInterval, PlanId } from '../config/plans';
import type { SubscriptionStatus } from '../billing/types';
import {
  effectivePlanForStatus,
  type BillingStore,
  type StoredSubscriptionRow,
} from './billingWebhookProcessor';

let cachedAdmin: SupabaseClient | null = null;

export function isSupabaseAdminConfigured(): boolean {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  return Boolean(url.trim() && serviceKey.trim());
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!url || !serviceKey) {
    throw new Error(
      'Server Supabase credentials missing (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).',
    );
  }
  if (!cachedAdmin) {
    cachedAdmin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedAdmin;
}

export function createSupabaseBillingStore(admin: SupabaseClient): BillingStore {
  return {
    async hasProcessedEvent(eventId: string): Promise<boolean> {
      const { data } = await admin
        .from('billing_events')
        .select('event_id')
        .eq('event_id', eventId)
        .maybeSingle();
      return Boolean(data);
    },

    async recordEvent(params): Promise<void> {
      await admin.from('billing_events').upsert({
        event_id: params.eventId,
        provider: params.provider,
        event_type: params.eventType,
        occurred_at: params.occurredAt,
        subscription_id: params.subscriptionId,
        payload_hash: params.payloadHash,
        status: params.status,
      });
    },

    async getSubscriptionByProviderId(
      providerSubscriptionId: string,
    ): Promise<StoredSubscriptionRow | null> {
      const { data } = await admin
        .from('subscriptions')
        .select(
          'user_id, provider, provider_subscription_id, plan, billing_interval, status, seat_quantity, current_period_end, cancel_at_period_end, last_event_at',
        )
        .eq('provider_subscription_id', providerSubscriptionId)
        .maybeSingle();

      if (!data) return null;

      const { data: customer } = await admin
        .from('billing_customers')
        .select('provider_customer_id')
        .eq('user_id', data.user_id)
        .maybeSingle();

      return {
        userId: data.user_id as string,
        provider: data.provider as 'paddle' | 'polar',
        providerSubscriptionId: data.provider_subscription_id as string,
        providerCustomerId:
          (customer?.provider_customer_id as string | undefined) ?? null,
        plan: data.plan as PlanId,
        billingInterval: data.billing_interval as BillingInterval,
        status: data.status as SubscriptionStatus,
        seatQuantity: Number(data.seat_quantity ?? 1),
        currentPeriodEnd: (data.current_period_end as string | null) ?? null,
        cancelAtPeriodEnd: Boolean(data.cancel_at_period_end),
        lastEventAt: data.last_event_at as string,
      };
    },

    async findUserIdByCustomerId(providerCustomerId: string): Promise<string | null> {
      const { data } = await admin
        .from('billing_customers')
        .select('user_id')
        .eq('provider_customer_id', providerCustomerId)
        .maybeSingle();
      return (data?.user_id as string | undefined) ?? null;
    },

    async upsertBillingCustomer(params): Promise<void> {
      await admin.from('billing_customers').upsert(
        {
          user_id: params.userId,
          provider: params.provider,
          provider_customer_id: params.providerCustomerId,
          email: params.email ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
    },

    async upsertSubscriptionAndProfile(row: StoredSubscriptionRow): Promise<void> {
      const nowIso = new Date().toISOString();
      await admin.from('subscriptions').upsert(
        {
          user_id: row.userId,
          provider: row.provider,
          provider_subscription_id: row.providerSubscriptionId,
          plan: row.plan,
          billing_interval: row.billingInterval,
          status: row.status,
          seat_quantity: row.seatQuantity,
          current_period_end: row.currentPeriodEnd,
          cancel_at_period_end: row.cancelAtPeriodEnd,
          last_event_at: row.lastEventAt,
          updated_at: nowIso,
        },
        { onConflict: 'provider_subscription_id' },
      );

      const resolvedPlan = effectivePlanForStatus(row.plan, row.status);
      await admin
        .from('profiles')
        .update({
          plan: resolvedPlan,
          updated_at: nowIso,
        })
        .eq('id', row.userId);
    },
  };
}
