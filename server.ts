import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleAccountDelete,
  handleAccountExport,
  handleAnalytics,
  handleBillingCheckout,
  handleBillingPortal,
  handleBillingWebhook,
  handleEntitlement,
  handleFeedback,
  handleTeamAccept,
  handleTeamInvite,
} from './src/server/routes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function createServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body MUST be preserved strictly for Paddle webhook signature verification
  app.all(
    '/api/billing/webhook',
    express.raw({ type: '*/*', limit: '512kb' }),
    (req, res) => {
      void handleBillingWebhook(req, res);
    },
  );

  // JSON endpoints
  app.all('/api/billing/checkout', (req, res) => {
    void handleBillingCheckout(req, res);
  });
  app.all('/api/billing/portal', (req, res) => {
    void handleBillingPortal(req, res);
  });
  app.all('/api/entitlement', (req, res) => {
    void handleEntitlement(req, res);
  });
  app.all('/api/account/export', (req, res) => {
    void handleAccountExport(req, res);
  });
  app.all('/api/account/delete', (req, res) => {
    void handleAccountDelete(req, res);
  });
  app.all('/api/team/invite', (req, res) => {
    void handleTeamInvite(req, res);
  });
  app.all('/api/team/accept', (req, res) => {
    void handleTeamAccept(req, res);
  });
  app.all('/api/analytics', (req, res) => {
    void handleAnalytics(req, res);
  });
  app.all('/api/feedback', (req, res) => {
    void handleFeedback(req, res);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const htmlPath = path.join(distDir, 'index.html');
      if (fs.existsSync(htmlPath)) {
        res.sendFile(htmlPath);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT ?? 3000);
  createServer()
    .then((app) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`ALVEIL server listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
