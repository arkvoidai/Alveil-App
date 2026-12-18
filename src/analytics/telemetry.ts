import {
  sanitizeAnalyticsPayload,
  type AllowedAnalyticsEvent,
  type AllowedPropertyKey,
} from './allowlist';

export * from './allowlist';

const ANALYTICS_OPT_IN_KEY = 'alveil.telemetry-optin.v1';

/**
 * In-app telemetry is strictly opt-in and OFF by default.
 */
export function isTelemetryOptedIn(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(ANALYTICS_OPT_IN_KEY) === 'true';
}

export function setTelemetryOptedIn(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ANALYTICS_OPT_IN_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export async function trackTelemetryEvent(
  eventName: AllowedAnalyticsEvent,
  rawProps?: Partial<Record<AllowedPropertyKey, string | number | boolean>> &
    Record<string, unknown>,
  options?: { forceCheck?: boolean },
): Promise<boolean> {
  if (!options?.forceCheck && !isTelemetryOptedIn()) {
    return false;
  }
  const sanitized = sanitizeAnalyticsPayload(eventName, rawProps);
  if (!sanitized) {
    return false;
  }
  try {
    await fetch('/api/analytics', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
      },
      body: JSON.stringify(sanitized),
      keepalive: true,
    });
    return true;
  } catch {
    return false;
  }
}
