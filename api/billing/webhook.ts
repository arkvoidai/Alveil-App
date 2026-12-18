import { handleBillingWebhook } from '../../src/server/routes';
import type { ServerRequestLike, ServerResponseLike } from '../../src/server/security';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  await handleBillingWebhook(req, res);
}
