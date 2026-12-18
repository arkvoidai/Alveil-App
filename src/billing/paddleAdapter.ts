import crypto from 'node:crypto';
import { z } from 'zod';
import type { BillingInterval, PaidPlanId, PlanId } from '../config/plans';
import {
  BillingConfigurationError,
  WebhookSignatureError,
  type BillingEvent,
  type BillingEventKind,
  type BillingHeaders,
  type BillingProvider,
  type BillingUser,
  type NormalizedSubscriptionState,
  type SubscriptionStatus,
  type Url,
} from './types';

export interface PaddlePriceCatalog {
  readonly proMonthly: string;
  readonly proAnnual: string;
  readonly teamMonthly: string;
  readonly teamAnnual: string;
}

export interface PaddleProviderConfig {
  readonly apiKey?: string;
  readonly webhookSecret?: string;
  readonly environment?: 'sandbox' | 'production';
  readonly appUrl?: string;
  readonly prices?: Partial<PaddlePriceCatalog>;
  readonly toleranceSeconds?: number;
  readonly fetchImpl?: typeof fetch;
  readonly nowSeconds?: () => number;
}

const paddleWebhookSchema = z.object({
  event_id: z.string().min(1).max(160),
  event_type: z.string().min(1).max(120),
  occurred_at: z.string().min(1),
  data: z.object({
    id: z.string().min(1),
    customer_id: z.string().nullable().optional(),
    subscription_id: z.string().nullable().optional(),
    status: z.string().optional(),
    custom_data: z
      .record(z.string(), z.unknown())
      .nullable()
      .optional(),
    billing_cycle: z
      .object({
        interval: z.enum(['day', 'week', 'month', 'year']),
        frequency: z.number().int().positive().optional(),
      })
      .nullable()
      .optional(),
    current_billing_period: z
      .object({
        starts_at: z.string().optional(),
        ends_at: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    scheduled_change: z
      .object({
        action: z.string(),
        effective_at: z.string().optional(),
      })
      .nullable()
      .optional(),
    items: z
      .array(
        z.object({
          quantity: z.number().int().positive().max(1000).optional(),
          price: z
            .object({
              id: z.string(),
              billing_cycle: z
                .object({
                  interval: z.enum(['day', 'week', 'month', 'year']),
                })
                .nullable()
                .optional(),
            })
            .optional(),
        }),
      )
      .optional(),
  }),
});

function readHeaderCaseInsensitive(
  headers: BillingHeaders,
  name: string,
): string | null {
  const lower = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      if (Array.isArray(val)) return val[0] ?? null;
      return typeof val === 'string' ? val : null;
    }
  }
  return null;
}

export function verifyPaddleWebhookSignature(params: {
  rawBody: string | Uint8Array;
  signatureHeader: string | null | undefined;
  webhookSecret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): { timestamp: number } {
  const header = params.signatureHeader?.trim();
  if (!header) {
    throw new WebhookSignatureError('Missing Paddle-Signature header.');
  }
  if (!params.webhookSecret) {
    throw new BillingConfigurationError(
      'PADDLE_WEBHOOK_SECRET is not configured on the server.',
    );
  }

  let tsPart: string | null = null;
  let h1Part: string | null = null;
  for (const segment of header.split(';')) {
    const trimmed = segment.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k === 'ts') tsPart = v;
    if (k === 'h1') h1Part = v;
  }

  if (!tsPart || !h1Part || !/^\d+$/.test(tsPart) || !/^[0-9a-fA-F]{64}$/.test(h1Part)) {
    throw new WebhookSignatureError('Malformed Paddle-Signature header.');
  }

  const timestamp = Number.parseInt(tsPart, 10);
  const tolerance = params.toleranceSeconds ?? 300;
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > tolerance) {
    throw new WebhookSignatureError(
      `Webhook timestamp outside ${tolerance}s replay tolerance window.`,
    );
  }

  const rawText =
    typeof params.rawBody === 'string'
      ? params.rawBody
      : Buffer.from(params.rawBody).toString('utf8');
  const signedPayload = `${tsPart}:${rawText}`;
  const expectedHex = crypto
    .createHmac('sha256', params.webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(h1Part, 'hex');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new WebhookSignatureError('Invalid Paddle webhook HMAC signature.');
  }

  return { timestamp };
}

function mapPaddleStatus(rawStatus: string | undefined, eventType: string): SubscriptionStatus {
  if (eventType === 'subscription.past_due') return 'past_due';
  if (eventType === 'subscription.paused') return 'paused';
  if (eventType === 'subscription.canceled') return 'canceled';
  if (eventType === 'subscription.activated' || eventType === 'subscription.resumed') {
    return 'active';
  }
  switch (rawStatus) {
    case 'trialing':
      return 'trialing';
    case 'active':
    case 'completed':
      return 'active';
    case 'past_due':
      return 'past_due';
    case 'paused':
      return 'paused';
    case 'canceled':
      return 'canceled';
    default:
      return 'active';
  }
}

function mapPaddleEventKind(eventType: string): BillingEventKind | null {
  switch (eventType) {
    case 'transaction.completed':
      return 'checkout.completed';
    case 'subscription.created':
      return 'subscription.created';
    case 'subscription.activated':
      return 'subscription.activated';
    case 'subscription.updated':
      return 'subscription.updated';
    case 'subscription.past_due':
      return 'subscription.past_due';
    case 'subscription.paused':
      return 'subscription.paused';
    case 'subscription.resumed':
      return 'subscription.resumed';
    case 'subscription.canceled':
      return 'subscription.canceled';
    default:
      return null;
  }
}

export class PaddleBillingProvider implements BillingProvider {
  public readonly id = 'paddle' as const;

  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly environment: 'sandbox' | 'production';
  private readonly appUrl: string;
  private readonly prices: PaddlePriceCatalog;
  private readonly toleranceSeconds: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowSeconds: () => number;

  constructor(config: PaddleProviderConfig = {}) {
    this.apiKey = config.apiKey ?? process.env.PADDLE_API_KEY ?? '';
    this.webhookSecret =
      config.webhookSecret ?? process.env.PADDLE_WEBHOOK_SECRET ?? '';
    this.environment =
      config.environment ??
      (process.env.PADDLE_ENV === 'production' ? 'production' : 'sandbox');
    this.appUrl = (
      config.appUrl ??
      process.env.APP_URL ??
      'http://localhost:3000'
    ).replace(/\/$/, '');
    this.prices = {
      proMonthly:
        config.prices?.proMonthly ??
        process.env.PADDLE_PRICE_PRO_MONTHLY ??
        '',
      proAnnual:
        config.prices?.proAnnual ?? process.env.PADDLE_PRICE_PRO_ANNUAL ?? '',
      teamMonthly:
        config.prices?.teamMonthly ??
        process.env.PADDLE_PRICE_TEAM_MONTHLY ??
        '',
      teamAnnual:
        config.prices?.teamAnnual ??
        process.env.PADDLE_PRICE_TEAM_ANNUAL ??
        '',
    };
    this.toleranceSeconds = config.toleranceSeconds ?? 300;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.nowSeconds = config.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  private get baseUrl(): string {
    return this.environment === 'production'
      ? 'https://api.paddle.com'
      : 'https://sandbox-api.paddle.com';
  }

  private resolvePriceId(plan: PaidPlanId, interval: BillingInterval): string {
    const key =
      plan === 'pro'
        ? interval === 'monthly'
          ? this.prices.proMonthly
          : this.prices.proAnnual
        : interval === 'monthly'
          ? this.prices.teamMonthly
          : this.prices.teamAnnual;
    if (!key) {
      throw new BillingConfigurationError(
        `Paddle price ID missing for ${plan} (${interval}). Configure PADDLE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}.`,
      );
    }
    return key;
  }

  private resolvePlanFromPriceOrCustomData(
    priceId: string | undefined,
    customData: Record<string, unknown> | null | undefined,
  ): { plan: PlanId; interval: BillingInterval } {
    if (priceId) {
      if (priceId === this.prices.proMonthly) {
        return { plan: 'pro', interval: 'monthly' };
      }
      if (priceId === this.prices.proAnnual) {
        return { plan: 'pro', interval: 'annual' };
      }
      if (priceId === this.prices.teamMonthly) {
        return { plan: 'team', interval: 'monthly' };
      }
      if (priceId === this.prices.teamAnnual) {
        return { plan: 'team', interval: 'annual' };
      }
    }
    const rawPlan = customData?.plan;
    const rawInterval = customData?.interval;
    const plan: PlanId =
      rawPlan === 'team' ? 'team' : rawPlan === 'pro' ? 'pro' : 'free';
    const interval: BillingInterval =
      rawInterval === 'annual' ? 'annual' : 'monthly';
    return { plan, interval };
  }

  public buildCheckoutRequestPayload(
    user: BillingUser,
    plan: PaidPlanId,
    interval: BillingInterval,
    quantity = 1,
  ): Record<string, unknown> {
    const priceId = this.resolvePriceId(plan, interval);
    const boundedQty =
      plan === 'team' ? Math.max(2, Math.min(100, Math.floor(quantity))) : 1;
    const returnUrl =
      user.returnUrl ?? `${this.appUrl}/app/billing?checkout=success`;

    return {
      items: [{ price_id: priceId, quantity: boundedQty }],
      ...(user.providerCustomerId ? { customer_id: user.providerCustomerId } : {}),
      custom_data: {
        alveil_user_id: user.userId,
        plan,
        interval,
      },
      checkout: {
        url: returnUrl,
      },
    };
  }

  public async createCheckout(
    user: BillingUser,
    plan: PaidPlanId,
    interval: BillingInterval,
    quantity = 1,
  ): Promise<Url> {
    if (!this.apiKey) {
      throw new BillingConfigurationError(
        'PADDLE_API_KEY is missing. Configure Paddle sandbox or live credentials in Vercel environment variables.',
      );
    }

    const body = this.buildCheckoutRequestPayload(user, plan, interval, quantity);
    const res = await this.fetchImpl(`${this.baseUrl}/transactions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const json = (await res.json()) as {
      data?: { id?: string; checkout?: { url?: string | null } };
      error?: { detail?: string };
    };
    if (!res.ok || !json.data?.checkout?.url) {
      throw new Error(
        json.error?.detail ??
          `Paddle transaction creation failed (HTTP ${res.status}).`,
      );
    }
    return json.data.checkout.url;
  }

  public async createPortalSession(user: BillingUser): Promise<Url> {
    if (!this.apiKey) {
      throw new BillingConfigurationError(
        'PADDLE_API_KEY is missing. Cannot open Customer Portal.',
      );
    }
    if (!user.providerCustomerId) {
      throw new BillingConfigurationError(
        'No Paddle customer record found for this account yet.',
      );
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/customers/${encodeURIComponent(user.providerCustomerId)}/portal-sessions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );

    const json = (await res.json()) as {
      data?: { urls?: { general?: { overview?: string } } };
      error?: { detail?: string };
    };
    const overviewUrl = json.data?.urls?.general?.overview;
    if (!res.ok || !overviewUrl) {
      throw new Error(
        json.error?.detail ??
          `Paddle customer portal creation failed (HTTP ${res.status}).`,
      );
    }
    return overviewUrl;
  }

  public async handleWebhook(
    rawBody: string | Uint8Array,
    headers: BillingHeaders,
  ): Promise<BillingEvent[]> {
    const signatureHeader = readHeaderCaseInsensitive(headers, 'paddle-signature');
    verifyPaddleWebhookSignature({
      rawBody,
      signatureHeader,
      webhookSecret: this.webhookSecret,
      toleranceSeconds: this.toleranceSeconds,
      nowSeconds: this.nowSeconds(),
    });

    const rawText =
      typeof rawBody === 'string'
        ? rawBody
        : Buffer.from(rawBody).toString('utf8');
    const parsedJson: unknown = JSON.parse(rawText);
    const parsed = paddleWebhookSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new Error(`Invalid Paddle webhook payload: ${parsed.error.message}`);
    }

    const payload = parsed.data;
    const kind = mapPaddleEventKind(payload.event_type);
    if (!kind) {
      return [];
    }

    const firstItem = payload.data.items?.[0];
    const priceId = firstItem?.price?.id;
    const { plan, interval: mappedInterval } =
      this.resolvePlanFromPriceOrCustomData(priceId, payload.data.custom_data);
    const cycleInterval =
      payload.data.billing_cycle?.interval ??
      firstItem?.price?.billing_cycle?.interval;
    const interval: BillingInterval =
      cycleInterval === 'year'
        ? 'annual'
        : cycleInterval === 'month'
          ? 'monthly'
          : mappedInterval;

    // Seat quantity comes strictly from verified Paddle line item quantity
    const seatQuantity = Math.max(1, Math.min(100, firstItem?.quantity ?? 1));
    const userIdRaw = payload.data.custom_data?.alveil_user_id;
    const userId = typeof userIdRaw === 'string' && userIdRaw ? userIdRaw : null;
    const subId =
      payload.event_type.startsWith('subscription.')
        ? payload.data.id
        : (payload.data.subscription_id ?? null);

    const status = mapPaddleStatus(payload.data.status, payload.event_type);
    const cancelAtPeriodEnd =
      payload.data.scheduled_change?.action === 'cancel' ||
      status === 'canceled';

    return [
      {
        eventId: payload.event_id,
        provider: 'paddle',
        kind,
        occurredAt: payload.occurred_at,
        providerCustomerId: payload.data.customer_id ?? null,
        providerSubscriptionId: subId,
        userId,
        customerEmail: null,
        plan,
        interval,
        status,
        seatQuantity,
        currentPeriodEnd:
          payload.data.current_billing_period?.ends_at ?? null,
        cancelAtPeriodEnd,
      },
    ];
  }

  public async reconcileSubscription(
    providerSubscriptionId: string,
  ): Promise<NormalizedSubscriptionState | null> {
    if (!this.apiKey) {
      throw new BillingConfigurationError(
        'PADDLE_API_KEY is missing. Cannot reconcile subscription.',
      );
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
      },
    );
    if (res.status === 404) {
      return null;
    }
    const json = (await res.json()) as {
      data?: z.infer<typeof paddleWebhookSchema>['data'] & {
        updated_at?: string;
      };
      error?: { detail?: string };
    };
    if (!res.ok || !json.data) {
      throw new Error(
        json.error?.detail ?? `Paddle subscription lookup failed (HTTP ${res.status}).`,
      );
    }

    const sub = json.data;
    const firstItem = sub.items?.[0];
    const { plan, interval: mappedInterval } =
      this.resolvePlanFromPriceOrCustomData(
        firstItem?.price?.id,
        sub.custom_data,
      );
    const cycleInterval =
      sub.billing_cycle?.interval ?? firstItem?.price?.billing_cycle?.interval;
    const interval: BillingInterval =
      cycleInterval === 'year'
        ? 'annual'
        : cycleInterval === 'month'
          ? 'monthly'
          : mappedInterval;
    const status = mapPaddleStatus(sub.status, 'subscription.updated');
    const userIdRaw = sub.custom_data?.alveil_user_id;

    return {
      provider: 'paddle',
      providerCustomerId: sub.customer_id ?? null,
      providerSubscriptionId: sub.id,
      userId: typeof userIdRaw === 'string' && userIdRaw ? userIdRaw : null,
      plan,
      interval,
      status,
      seatQuantity: Math.max(1, Math.min(100, firstItem?.quantity ?? 1)),
      currentPeriodEnd: sub.current_billing_period?.ends_at ?? null,
      cancelAtPeriodEnd:
        sub.scheduled_change?.action === 'cancel' || status === 'canceled',
      occurredAt: sub.updated_at ?? new Date().toISOString(),
    };
  }
}
