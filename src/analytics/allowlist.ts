export const ALLOWED_ANALYTICS_EVENTS = [
  'file_added',
  'operation_run',
  'workflow_saved',
  'report_exported',
  'upgrade_viewed',
  'checkout_started',
] as const;

export type AllowedAnalyticsEvent = (typeof ALLOWED_ANALYTICS_EVENTS)[number];

export const ALLOWED_PROPERTY_KEYS = [
  'operationId',
  'format',
  'plan',
  'interval',
  'reportKind',
  'source',
  'status',
  'countBucket',
  'durationBucket',
  'feature',
] as const;

export type AllowedPropertyKey = (typeof ALLOWED_PROPERTY_KEYS)[number];

export const MAX_ANALYTICS_STRING_LENGTH = 40;

const EVENT_SET = new Set<string>(ALLOWED_ANALYTICS_EVENTS);
const PROP_KEY_SET = new Set<string>(ALLOWED_PROPERTY_KEYS);

export type SanitizedAnalyticsProps = Partial<
  Record<AllowedPropertyKey, string | number | boolean>
>;

export interface SanitizedAnalyticsEvent {
  readonly event: AllowedAnalyticsEvent;
  readonly props: SanitizedAnalyticsProps;
}

/**
 * Strictly enforces ALVEIL privacy allowlists:
 * - Unknown event names are dropped (returns null)
 * - Unknown property keys are dropped
 * - Nested objects/arrays are dropped
 * - Strings longer than 40 characters are dropped
 */
export function sanitizeAnalyticsPayload(
  eventName: string,
  rawProps?: Record<string, unknown>,
): SanitizedAnalyticsEvent | null {
  if (typeof eventName !== 'string' || !EVENT_SET.has(eventName)) {
    return null;
  }

  const sanitized: SanitizedAnalyticsProps = {};
  if (rawProps && typeof rawProps === 'object' && !Array.isArray(rawProps)) {
    for (const [key, value] of Object.entries(rawProps)) {
      if (!PROP_KEY_SET.has(key)) {
        continue;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length === 0 || trimmed.length > MAX_ANALYTICS_STRING_LENGTH) {
          continue;
        }
        sanitized[key as AllowedPropertyKey] = trimmed;
      } else if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
          continue;
        }
        sanitized[key as AllowedPropertyKey] = value;
      } else if (typeof value === 'boolean') {
        sanitized[key as AllowedPropertyKey] = value;
      }
      // Objects, arrays, null, undefined are dropped
    }
  }

  return {
    event: eventName as AllowedAnalyticsEvent,
    props: sanitized,
  };
}
