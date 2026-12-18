import { handleBillingCheckout } from '../../src/server/routes';
import type { ServerRequestLike, ServerResponseLike } from '../../src/server/security';

export default async function handler(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  await handleBillingCheckout(req, res);
}
