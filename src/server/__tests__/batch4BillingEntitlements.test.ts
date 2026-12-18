import { describe, it, expect } from 'vitest';
import { signEntitlementJwt } from '../entitlementServer';
import { verifyEntitlementToken } from '../../entitlements/entitlementManager';
import { sanitizeAnalyticsPayload, ALLOWED_ANALYTICS_EVENTS } from '../../analytics/allowlist';
import { PaddleBillingProvider } from '../../billing/paddleAdapter';

describe('ALVEIL Batch 4: Billing, Entitlements & Telemetry', () => {
  it('signs and verifies EdDSA (Ed25519) entitlement tokens correctly', async () => {
    const signed = await signEntitlementJwt({
      userId: 'user_test_123',
      plan: 'pro',
      status: 'active',
      billingInterval: 'monthly',
      seatQuantity: 1,
    });

    const verified = await verifyEntitlementToken(signed.token, {
      publicJwk: signed.publicJwk,
      allowOfflineGrace: true,
    });

    expect(verified.valid).toBe(true);
    expect(verified.status).toBe('valid');
    expect(verified.payload?.sub).toBe('user_test_123');
    expect(verified.payload?.plan).toBe('pro');
  });

  it('rejects tampered or malformed entitlement tokens', async () => {
    const signed = await signEntitlementJwt({
      userId: 'user_test_456',
      plan: 'free',
      status: 'none',
      billingInterval: null,
      seatQuantity: 1,
    });

    const tampered = signed.token.slice(0, -10) + 'ABCDEFGHIJ';
    const verified = await verifyEntitlementToken(tampered, {
      publicJwk: signed.publicJwk,
    });

    expect(verified.valid).toBe(false);
  });

  it('sanitizes telemetry payloads strictly according to allowlist', () => {
    expect(ALLOWED_ANALYTICS_EVENTS).toContain('file_added');

    const sanitized = sanitizeAnalyticsPayload('file_added', {
      format: 'csv',
      unknownProp: 'drop me',
      longString: 'a'.repeat(50),
      nested: { foo: 'bar' },
    });

    expect(sanitized?.event).toBe('file_added');
    expect(sanitized?.props).toHaveProperty('format', 'csv');
    expect(sanitized?.props).not.toHaveProperty('unknownProp');
    expect(sanitized?.props).not.toHaveProperty('longString');
    expect(sanitized?.props).not.toHaveProperty('nested');
  });

  it('PaddleBillingProvider initializes correctly', () => {
    const provider = new PaddleBillingProvider();
    expect(provider).toBeDefined();
  });
});
