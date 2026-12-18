import { PaddleBillingProvider, type PaddleProviderConfig } from './paddleAdapter';
import type { BillingProvider } from './types';

export * from './types';
export * from './paddleAdapter';

/**
 * Single swappable MoR provider entry point.
 * To switch from Paddle Billing to Polar.sh, swap the adapter instantiated here.
 */
export function getBillingProvider(config?: PaddleProviderConfig): BillingProvider {
  return new PaddleBillingProvider(config);
}
