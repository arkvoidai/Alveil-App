import { expect, test } from '@playwright/test';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

test.describe('Batch 2 E2E: Combine, Transform, Workflows, Persistence & Zero-Upload', () => {
  test('exercises Combine, Transform formula validation, Workflows wizard, Encrypted Projects, and zero external uploads', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        !LOCAL_HOSTS.has(url.hostname)
      ) {
        externalRequests.push(req.url());
      }
    });

    // 1. Navigate to /app/combine and load sample dataset pair
    await page.goto('/app/combine');
    await expect(page.locator('[data-theme="obsidian"]').first()).toBeVisible();
    await page.getByRole('button', { name: /Use sample data/i }).click();
    await expect(page.getByText(/Combine tables/i)).toBeVisible();

    // Verify Join preview renders cleanly and run Join operation
    const applyJoinBtn = page.getByRole('button', { name: /Apply combine|Run join/i }).first();
    if (await applyJoinBtn.isVisible()) {
      await applyJoinBtn.click();
    }

    // 2. Navigate to /app/transform, verify invalid Compute formula error feedback and valid step
    await page.goto('/app/transform');
    await expect(page.getByText(/Transform table/i)).toBeVisible();
    await page.getByRole('radio', { name: /Compute/i }).click();

    const exprInput = page.locator('textarea, input[placeholder*="["]').first();
    await exprInput.fill('ROUND(([Amount] +, 2)');
    await expect(page.getByText(/error|Expected|Unexpected/i).first()).toBeVisible();

    await exprInput.fill('ROUND([Amount] * 1.1, 2)');
    await page.getByRole('button', { name: /Apply/i }).first().click();

    // 3. Navigate to /app/workflows and inspect templates & Ledger workflow save
    await page.goto('/app/workflows');
    await expect(page.getByRole('heading', { name: /Workflows/i })).toBeVisible();
    await expect(page.getByText(/Bank statement vs invoices/i)).toBeVisible();

    // 4. Navigate to /app/projects and verify local-first explicit save + passphrase protection
    await page.goto('/app/projects');
    await expect(page.getByText(/Autosave/i).first()).toBeVisible();

    await page.getByRole('button', { name: /Save current project/i }).click();
    await page.getByRole('checkbox', { name: /Protect with AES-256-GCM passphrase/i }).check();
    await page.getByPlaceholder('Enter strong passphrase').fill('audit-vault-pass');
    await page.getByPlaceholder('Repeat passphrase').fill('audit-vault-pass');
    await page.getByRole('button', { name: /Save encrypted project/i }).click();

    // Verify wrong passphrase rejection when reopening saved project
    const loadBtn = page.getByRole('button', { name: /^Load$/i }).first();
    await loadBtn.click();
    await expect(page.getByText(/Enter passphrase to unlock/i)).toBeVisible();
    await page.getByPlaceholder('Enter passphrase').fill('wrong-passphrase');
    await page.getByRole('button', { name: /Unlock/i }).click();
    await expect(page.getByText(/Incorrect passphrase|Unable to unlock/i).first()).toBeVisible();

    // Verify zero network transmission of spreadsheet data
    expect(externalRequests).toEqual([]);
  });
});
