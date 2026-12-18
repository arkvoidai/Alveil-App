import {
  exportJWK,
  generateKeyPair,
  importJWK,
  importPKCS8,
  SignJWT,
  type CryptoKey,
  type JWK,
} from 'jose';
import {
  PRO_TRIAL_DAYS,
  resolvePlanEntitlements,
  type FeatureMap,
  type LimitMap,
  type PlanId,
} from '../config/plans';
import type { BillingInterval } from '../config/plans';
import type { SubscriptionStatus } from '../billing/types';
import { getSupabaseAdmin } from './supabaseAdmin';

export const ENTITLEMENT_ISSUER = 'alveil.arkvoid.com';
export const ENTITLEMENT_AUDIENCE = 'alveil-workbench';
export const ENTITLEMENT_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface EntitlementTokenPayload {
  readonly sub: string;
  readonly plan: PlanId;
  readonly status: SubscriptionStatus | 'none';
  readonly billingInterval: BillingInterval | null;
  readonly seatQuantity: number;
  readonly trialEndsAt: string | null;
  readonly currentPeriodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly features: FeatureMap;
  readonly limits: LimitMap;
  readonly iat: number;
  readonly exp: number;
}

let cachedPrivateKeyPromise: Promise<{
  privateKey: CryptoKey;
  publicJwk: JWK;
}> | null = null;

async function resolveSigningKey(): Promise<{
  privateKey: CryptoKey;
  publicJwk: JWK;
}> {
  const configured = process.env.ENTITLEMENT_PRIVATE_KEY?.trim();
  if (configured) {
    if (configured.startsWith('{')) {
      const jwk = JSON.parse(configured) as JWK;
      const privateKey = (await importJWK(jwk, 'EdDSA')) as CryptoKey;
      const { d: _priv, ...pub } = jwk;
      void _priv;
      return { privateKey, publicJwk: pub };
    }
    const privateKey = (await importPKCS8(configured, 'EdDSA')) as CryptoKey;
    const jwk = await exportJWK(privateKey);
    const { d: _priv, ...pub } = jwk;
    void _priv;
    return { privateKey, publicJwk: pub };
  }

  if (!cachedPrivateKeyPromise) {
    cachedPrivateKeyPromise = (async () => {
      const pair = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
      const pubJwk = await exportJWK(pair.publicKey);
      return {
        privateKey: pair.privateKey,
        publicJwk: pubJwk,
      };
    })();
  }
  return cachedPrivateKeyPromise;
}

export async function signEntitlementJwt(params: {
  userId: string;
  plan: PlanId;
  status: SubscriptionStatus | 'none';
  billingInterval?: BillingInterval | null;
  seatQuantity?: number;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  ttlSeconds?: number;
  privateKeyOverride?: CryptoKey;
}): Promise<{ token: string; payload: EntitlementTokenPayload; publicJwk: JWK }> {
  const keyBundle = params.privateKeyOverride
    ? {
        privateKey: params.privateKeyOverride,
        publicJwk: (await exportJWK(params.privateKeyOverride)) as JWK,
      }
    : await resolveSigningKey();

  const resolved = resolvePlanEntitlements(params.plan, params.seatQuantity);
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? ENTITLEMENT_TTL_SECONDS;
  const expSec = nowSec + ttl;

  const claims = {
    plan: resolved.plan,
    status: params.status,
    billingInterval: params.billingInterval ?? null,
    seatQuantity: resolved.limits.teamSeats ?? 1,
    trialEndsAt: params.trialEndsAt ?? null,
    currentPeriodEnd: params.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: params.cancelAtPeriodEnd ?? false,
    features: resolved.features,
    limits: resolved.limits,
  };

  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuer(ENTITLEMENT_ISSUER)
    .setAudience(ENTITLEMENT_AUDIENCE)
    .setSubject(params.userId)
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(keyBundle.privateKey);

  return {
    token,
    payload: {
      sub: params.userId,
      ...claims,
      iat: nowSec,
      exp: expSec,
    },
    publicJwk: keyBundle.publicJwk,
  };
}

export async function resolveAuthoritativeEntitlementForUser(
  userId: string,
): Promise<{
  plan: PlanId;
  status: SubscriptionStatus | 'none';
  billingInterval: BillingInterval | null;
  seatQuantity: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}> {
  const admin = getSupabaseAdmin();

  const [{ data: sub }, { data: profile }] = await Promise.all([
    admin
      .from('subscriptions')
      .select(
        'plan, billing_interval, status, seat_quantity, current_period_end, cancel_at_period_end',
      )
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('profiles')
      .select('plan, trial_ends_at, trial_used')
      .eq('id', userId)
      .maybeSingle(),
  ]);

  if (sub) {
    const status = sub.status as SubscriptionStatus;
    const rawPlan = (sub.plan as PlanId) ?? 'free';
    const active =
      status === 'active' || status === 'trialing' || status === 'past_due';
    return {
      plan: active ? rawPlan : 'free',
      status,
      billingInterval: (sub.billing_interval as BillingInterval) ?? null,
      seatQuantity: Number(sub.seat_quantity ?? 1),
      trialEndsAt: (profile?.trial_ends_at as string | null) ?? null,
      currentPeriodEnd: (sub.current_period_end as string | null) ?? null,
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    };
  }

  // Check active 14-day Pro trial without card
  const trialEndsAt = (profile?.trial_ends_at as string | null) ?? null;
  if (trialEndsAt) {
    const endsMs = Date.parse(trialEndsAt);
    if (!Number.isNaN(endsMs) && endsMs > Date.now()) {
      return {
        plan: 'pro',
        status: 'trialing',
        billingInterval: null,
        seatQuantity: 1,
        trialEndsAt,
        currentPeriodEnd: trialEndsAt,
        cancelAtPeriodEnd: false,
      };
    }
    // Expired trial reverts profile cleanly to free
    if (profile?.plan === 'pro') {
      await admin
        .from('profiles')
        .update({ plan: 'free', updated_at: new Date().toISOString() })
        .eq('id', userId);
    }
  }

  return {
    plan: ((profile?.plan as PlanId | undefined) ?? 'free') === 'team' ? 'team' : 'free',
    status: 'none',
    billingInterval: null,
    seatQuantity: 1,
    trialEndsAt,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
  };
}

export async function startNoCardProTrial(userId: string): Promise<{
  trialEndsAt: string;
}> {
  const admin = getSupabaseAdmin();
  const { data: profile, error } = await admin
    .from('profiles')
    .select('plan, trial_used, trial_ends_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to check account trial eligibility: ${error.message}`);
  }
  if (profile?.trial_used) {
    throw new Error('The 14-day Pro trial has already been used for this account.');
  }

  const now = new Date();
  const ends = new Date(now.getTime() + PRO_TRIAL_DAYS * 24 * 60 * 60 * 1000);
  const { error: updateErr } = await admin
    .from('profiles')
    .update({
      plan: 'pro',
      trial_started_at: now.toISOString(),
      trial_ends_at: ends.toISOString(),
      trial_used: true,
      updated_at: now.toISOString(),
    })
    .eq('id', userId);

  if (updateErr) {
    throw new Error(`Unable to start Pro trial: ${updateErr.message}`);
  }
  return { trialEndsAt: ends.toISOString() };
}

export async function syncIntegerUsageCounter(params: {
  userId: string;
  monthKey: string;
  rowsProcessed: number;
  operationsRun: number;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  await admin.from('usage_counters').upsert(
    {
      user_id: params.userId,
      month_key: params.monthKey,
      rows_processed: Math.max(0, Math.floor(params.rowsProcessed)),
      operations_run: Math.max(0, Math.floor(params.operationsRun)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,month_key' },
  );
}
