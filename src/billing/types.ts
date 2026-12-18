import type { BillingInterval, PaidPlanId, PlanId } from '../config/plans';

export type Url = string;

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'paused'
  | 'expired';

export interface BillingUser {
  readonly userId: string;
  readonly email: string;
  readonly providerCustomerId?: string | null;
  readonly displayName?: string | null;
  readonly returnUrl?: string;
}

export type BillingHeaders = Readonly<
  Record<string, string | string[] | undefined>
>;

export type BillingEventKind =
  | 'checkout.completed'
  | 'subscription.created'
  | 'subscription.activated'
  | 'subscription.updated'
  | 'subscription.past_due'
  | 'subscription.paused'
  | 'subscription.resumed'
  | 'subscription.canceled';

export interface BillingEvent {
  readonly eventId: string;
  readonly provider: 'paddle' | 'polar';
  readonly kind: BillingEventKind;
  readonly occurredAt: string;
  readonly providerCustomerId: string | null;
  readonly providerSubscriptionId: string | null;
  readonly userId: string | null;
  readonly customerEmail: string | null;
  readonly plan: PlanId;
  readonly interval: BillingInterval;
  readonly status: SubscriptionStatus;
  readonly seatQuantity: number;
  readonly currentPeriodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
}

export interface NormalizedSubscriptionState {
  readonly provider: 'paddle' | 'polar';
  readonly providerCustomerId: string | null;
  readonly providerSubscriptionId: string;
  readonly userId: string | null;
  readonly plan: PlanId;
  readonly interval: BillingInterval;
  readonly status: SubscriptionStatus;
  readonly seatQuantity: number;
  readonly currentPeriodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly occurredAt: string;
}

export interface BillingProvider {
  readonly id: 'paddle' | 'polar';
  createCheckout(
    user: BillingUser,
    plan: PaidPlanId,
    interval: BillingInterval,
    quantity?: number,
  ): Promise<Url>;
  createPortalSession(user: BillingUser): Promise<Url>;
  handleWebhook(
    rawBody: string | Uint8Array,
    headers: BillingHeaders,
  ): Promise<BillingEvent[]>;
  reconcileSubscription?(
    providerSubscriptionId: string,
  ): Promise<NormalizedSubscriptionState | null>;
}

export class BillingConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BillingConfigurationError';
  }
}

export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookSignatureError';
  }
}
