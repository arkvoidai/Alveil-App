import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const SYSTEM_HEADLESS_SHELL =
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    launchOptions: fs.existsSync(SYSTEM_HEADLESS_SHELL)
      ? { executablePath: SYSTEM_HEADLESS_SHELL }
      : undefined,
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --host 127.0.0.1',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
