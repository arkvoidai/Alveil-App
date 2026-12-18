import { decodeJwt, importJWK, jwtVerify, type JWK } from 'jose';
import {
  getPlanDefinition,
  normalizePlanId,
  resolvePlanEntitlements,
  type FeatureKey,
  type FeatureMap,
  type LimitKey,
  type LimitMap,
  type PlanId,
} from '../config/plans';
import type { BillingInterval } from '../config/plans';
import type { SubscriptionStatus } from '../billing/types';
import type { CoreEntitlementLimits } from '../core/engine/Operation';
import type { EntitlementTokenPayload } from '../server/entitlementServer';
import { resolveClientEntitlementPublicJwk } from './publicKey';

export const ENTITLEMENT_ISSUER = 'alveil.arkvoid.com';
export const ENTITLEMENT_AUDIENCE = 'alveil-workbench';
export const OFFLINE_GRACE_SECONDS = 7 * 24 * 60 * 60; // 7 days offline grace

export type TokenVerifyStatus =
  | 'valid'
  | 'offline-grace'
  | 'expired'
  | 'invalid-signature'
  | 'malformed';

export interface VerifyEntitlementResult {
  readonly valid: boolean;
  readonly status: TokenVerifyStatus;
  readonly payload: EntitlementTokenPayload | null;
  readonly reason?: string;
}

function isEntitlementPayloadShape(raw: unknown): raw is EntitlementTokenPayload {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.sub === 'string' &&
    typeof r.plan === 'string' &&
    typeof r.iat === 'number' &&
    typeof r.exp === 'number' &&
    typeof r.features === 'object' &&
    r.features !== null &&
    typeof r.limits === 'object' &&
    r.limits !== null
  );
}

/**
 * Cryptographically verifies an EdDSA (Ed25519) entitlement JWT using jose.
 * Rejects tampered payloads, wrong signing keys, and tokens beyond the offline grace window.
 */
export async function verifyEntitlementToken(
  token: string,
  options?: {
    publicJwk?: JWK;
    nowSeconds?: number;
    allowOfflineGrace?: boolean;
    offlineGraceSeconds?: number;
  },
): Promise<VerifyEntitlementResult> {
  if (!token || typeof token !== 'string') {
    return {
      valid: false,
      status: 'malformed',
      payload: null,
      reason: 'Missing entitlement token.',
    };
  }

  const jwk = resolveClientEntitlementPublicJwk(options?.publicJwk);
  const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const graceSec = options?.offlineGraceSeconds ?? OFFLINE_GRACE_SECONDS;

  let key;
  try {
    key = await importJWK(jwk, 'EdDSA');
  } catch {
    return {
      valid: false,
      status: 'invalid-signature',
      payload: null,
      reason: 'Unable to import Ed25519 verification public key.',
    };
  }

  try {
    const verified = await jwtVerify(token, key, {
      algorithms: ['EdDSA'],
      issuer: ENTITLEMENT_ISSUER,
      audience: ENTITLEMENT_AUDIENCE,
      currentDate: new Date(nowSec * 1000),
    });

    if (!isEntitlementPayloadShape(verified.payload)) {
      return {
        valid: false,
        status: 'malformed',
        payload: null,
        reason: 'Entitlement token claims do not match expected schema.',
      };
    }

    return {
      valid: true,
      status: 'valid',
      payload: verified.payload,
    };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    const errCode = (err as { code?: string } | null)?.code;
    const isExpired =
      errCode === 'ERR_JWT_EXPIRED' ||
      errName === 'JWTExpired' ||
      (err instanceof Error && err.message.toLowerCase().includes('exp'));

    if (isExpired && options?.allowOfflineGrace) {
      // Verify signature ignoring exp, then strictly enforce exp + 7-day offline grace bound
      try {
        const verifiedIgnoringExp = await jwtVerify(token, key, {
          algorithms: ['EdDSA'],
          issuer: ENTITLEMENT_ISSUER,
          audience: ENTITLEMENT_AUDIENCE,
          clockTolerance: graceSec,
          currentDate: new Date(nowSec * 1000),
        });
        if (!isEntitlementPayloadShape(verifiedIgnoringExp.payload)) {
          return {
            valid: false,
            status: 'malformed',
            payload: null,
            reason: 'Malformed cached entitlement claims.',
          };
        }
        const exp = verifiedIgnoringExp.payload.exp;
        if (nowSec <= exp + graceSec) {
          return {
            valid: true,
            status: 'offline-grace',
            payload: verifiedIgnoringExp.payload,
          };
        }
      } catch {
        // Fall through to expired / invalid signature check
      }
      return {
        valid: false,
        status: 'expired',
        payload: null,
        reason: 'Cached entitlement exceeded the 7-day offline grace window.',
      };
    }

    if (isExpired) {
      return {
        valid: false,
        status: 'expired',
        payload: null,
        reason: 'Entitlement token has expired.',
      };
    }

    return {
      valid: false,
      status: 'invalid-signature',
      payload: null,
      reason: 'Entitlement signature verification failed.',
    };
  }
}

export function unsafeDecodeEntitlementPreview(token: string): EntitlementTokenPayload | null {
  try {
    const raw = decodeJwt(token);
    return isEntitlementPayloadShape(raw) ? raw : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// IndexedDB Persistence for Cached Entitlement Token & Pinned Server JWK
// ---------------------------------------------------------------------------

const ENTITLEMENT_DB_NAME = 'alveil-entitlements';
const ENTITLEMENT_STORE = 'tokens';
const CACHE_KEY = 'active-entitlement';

interface CachedEntitlementRecord {
  key: string;
  userId: string;
  token: string;
  publicJwk?: JWK;
  cachedAt: number;
}

function openEntitlementDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(ENTITLEMENT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ENTITLEMENT_STORE)) {
        db.createObjectStore(ENTITLEMENT_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function saveCachedEntitlementToken(params: {
  userId: string;
  token: string;
  publicJwk?: JWK;
}): Promise<void> {
  try {
    const db = await openEntitlementDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ENTITLEMENT_STORE, 'readwrite');
      const store = tx.objectStore(ENTITLEMENT_STORE);
      const record: CachedEntitlementRecord = {
        key: CACHE_KEY,
        userId: params.userId,
        token: params.token,
        publicJwk: params.publicJwk,
        cachedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing or SSR environments
  }
}

export async function loadCachedEntitlementToken(): Promise<CachedEntitlementRecord | null> {
  try {
    const db = await openEntitlementDb();
    const record = await new Promise<CachedEntitlementRecord | null>(
      (resolve, reject) => {
        const tx = db.transaction(ENTITLEMENT_STORE, 'readonly');
        const store = tx.objectStore(ENTITLEMENT_STORE);
        const req = store.get(CACHE_KEY);
        req.onsuccess = () =>
          resolve((req.result as CachedEntitlementRecord | undefined) ?? null);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return record ?? null;
  } catch {
    return null;
  }
}

export async function clearCachedEntitlementToken(): Promise<void> {
  try {
    const db = await openEntitlementDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ENTITLEMENT_STORE, 'readwrite');
      tx.objectStore(ENTITLEMENT_STORE).delete(CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Local Integer-Only Monthly Usage Counter (Never stores filenames or contents)
// ---------------------------------------------------------------------------

const USAGE_STORAGE_KEY = 'alveil.usage.v1';
const USAGE_SYNC_PREF_KEY = 'alveil.usage-sync-optin.v1';

export interface MonthlyUsageCounter {
  readonly monthKey: string;
  readonly rowsProcessed: number;
  readonly operationsRun: number;
}

export function currentMonthKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function loadLocalUsageCounter(now = new Date()): MonthlyUsageCounter {
  const monthKey = currentMonthKey(now);
  if (typeof localStorage === 'undefined') {
    return { monthKey, rowsProcessed: 0, operationsRun: 0 };
  }
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) return { monthKey, rowsProcessed: 0, operationsRun: 0 };
    const parsed = JSON.parse(raw) as Partial<MonthlyUsageCounter>;
    if (parsed.monthKey !== monthKey) {
      return { monthKey, rowsProcessed: 0, operationsRun: 0 };
    }
    return {
      monthKey,
      rowsProcessed: Math.max(0, Math.floor(Number(parsed.rowsProcessed ?? 0))),
      operationsRun: Math.max(0, Math.floor(Number(parsed.operationsRun ?? 0))),
    };
  } catch {
    return { monthKey, rowsProcessed: 0, operationsRun: 0 };
  }
}

export function incrementLocalUsageCounter(
  rowsProcessedDelta: number,
  now = new Date(),
): MonthlyUsageCounter {
  const current = loadLocalUsageCounter(now);
  const next: MonthlyUsageCounter = {
    monthKey: current.monthKey,
    rowsProcessed:
      current.rowsProcessed + Math.max(0, Math.floor(rowsProcessedDelta)),
    operationsRun: current.operationsRun + 1,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  }
  return next;
}

export function isUsageSyncOptedIn(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(USAGE_SYNC_PREF_KEY) === 'true';
}

export function setUsageSyncOptedIn(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(USAGE_SYNC_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Reactive Client Entitlement Snapshot
// ---------------------------------------------------------------------------

export interface ClientEntitlementState {
  readonly userId: string | null;
  readonly plan: PlanId;
  readonly status: SubscriptionStatus | 'none';
  readonly billingInterval: BillingInterval | null;
  readonly seatQuantity: number;
  readonly trialEndsAt: string | null;
  readonly currentPeriodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly features: FeatureMap;
  readonly limits: LimitMap;
  readonly tokenStatus: 'signed-out' | TokenVerifyStatus;
  readonly isOfflineGrace: boolean;
  readonly lastVerifiedAt: number | null;
}

export function createSignedOutEntitlementState(): ClientEntitlementState {
  const free = resolvePlanEntitlements('free');
  return {
    userId: null,
    plan: 'free',
    status: 'none',
    billingInterval: null,
    seatQuantity: 1,
    trialEndsAt: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    features: free.features,
    limits: free.limits,
    tokenStatus: 'signed-out',
    isOfflineGrace: false,
    lastVerifiedAt: null,
  };
}

export function stateFromVerifiedPayload(
  payload: EntitlementTokenPayload,
  status: TokenVerifyStatus,
): ClientEntitlementState {
  const normalizedPlan = normalizePlanId(payload.plan);
  const defaults = resolvePlanEntitlements(normalizedPlan, payload.seatQuantity);
  return {
    userId: payload.sub,
    plan: normalizedPlan,
    status: payload.status ?? 'none',
    billingInterval: payload.billingInterval ?? null,
    seatQuantity: payload.seatQuantity ?? defaults.limits.teamSeats ?? 1,
    trialEndsAt: payload.trialEndsAt ?? null,
    currentPeriodEnd: payload.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: Boolean(payload.cancelAtPeriodEnd),
    features: { ...defaults.features, ...payload.features },
    limits: { ...defaults.limits, ...payload.limits },
    tokenStatus: status,
    isOfflineGrace: status === 'offline-grace',
    lastVerifiedAt: Date.now(),
  };
}

export function canFeature(
  state: ClientEntitlementState,
  feature: FeatureKey,
): boolean {
  return Boolean(state.features[feature]);
}

export function getLimit(
  state: ClientEntitlementState,
  key: LimitKey,
): number | null {
  const val = state.limits[key];
  return typeof val === 'number' ? val : null;
}

export function getTrialDaysLeft(
  state: ClientEntitlementState,
  nowMs = Date.now(),
): number | null {
  if (state.status !== 'trialing' || !state.trialEndsAt) {
    return null;
  }
  const endMs = Date.parse(state.trialEndsAt);
  if (Number.isNaN(endMs) || endMs <= nowMs) {
    return 0;
  }
  return Math.max(1, Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000)));
}

export function toCoreEntitlementLimits(
  state: ClientEntitlementState,
): CoreEntitlementLimits {
  return {
    planId: state.plan,
    maxRowsPerOperation: state.limits.maxRowsPerOperation,
    maxFilesPerRun: state.limits.maxFilesPerRun,
    features: state.features,
  };
}

export function describePlanForUser(planId: PlanId): string {
  return getPlanDefinition(planId).name;
}
