import type { FeatureKey, LimitKey, PaidPlanId } from '../config/plans';
import type { AllowedAnalyticsEvent, SanitizedAnalyticsProps } from '../analytics/allowlist';

export interface UpgradeRequest {
  blockedAction: string;
  reason: string;
  requiredPlan: PaidPlanId;
  featureKey?: FeatureKey;
  limitKey?: LimitKey;
}

export interface EntitlementBridgeHandlers {
  canFeature: (feature: FeatureKey) => boolean;
  getLimit: (key: LimitKey) => number | null;
  recordProcessedRows: (rowsDelta: number) => void;
  openUpgradePrompt: (req: UpgradeRequest) => void;
  trackTelemetry: (event: AllowedAnalyticsEvent, props?: SanitizedAnalyticsProps) => void;
}

const defaultHandlers: EntitlementBridgeHandlers = {
  canFeature: () => false,
  getLimit: (key) => {
    switch (key) {
      case 'maxRowsPerOperation':
        return 25_000;
      case 'maxFilesPerRun':
        return 2;
      case 'savedWorkflows':
        return 2;
      case 'projects':
        return 2;
      case 'teamSeats':
        return 1;
    }
  },
  recordProcessedRows: () => undefined,
  openUpgradePrompt: () => undefined,
  trackTelemetry: () => undefined,
};

let activeHandlers: EntitlementBridgeHandlers = defaultHandlers;

export function registerEntitlementBridge(handlers: EntitlementBridgeHandlers): void {
  activeHandlers = handlers;
}

export function canBridgeFeature(feature: FeatureKey): boolean {
  return activeHandlers.canFeature(feature);
}

export function getBridgeLimit(key: LimitKey): number | null {
  return activeHandlers.getLimit(key);
}

export function recordBridgeProcessedRows(rowsDelta: number): void {
  if (rowsDelta > 0) {
    activeHandlers.recordProcessedRows(rowsDelta);
  }
}

export function openBridgeUpgradePrompt(req: UpgradeRequest): void {
  activeHandlers.openUpgradePrompt(req);
}

export function notifyBridgeLimitError(err: unknown): boolean {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'ENTITLEMENT_LIMIT_EXCEEDED'
  ) {
    const plat = err as any;
    const details = plat.details ?? {};
    const limitKind = details['limitKey'];
    const resolvedKey: LimitKey =
      limitKind === 'maxFilesPerRun' ? 'maxFilesPerRun' : 'maxRowsPerOperation';
    activeHandlers.openUpgradePrompt({
      blockedAction: plat.title || 'Operation exceeds current plan limit',
      reason: plat.whatHappened || 'Upgrade to process larger tables and files locally.',
      requiredPlan: 'pro',
      limitKey: resolvedKey,
    });
    return true;
  }
  return false;
}

export function trackBridgeTelemetry(
  event: AllowedAnalyticsEvent,
  props?: SanitizedAnalyticsProps,
): void {
  activeHandlers.trackTelemetry(event, props);
}
