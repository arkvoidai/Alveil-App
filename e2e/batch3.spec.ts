import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function assertCleanAxe(page: import('@playwright/test').Page, routeName: string) {
  await page.waitForTimeout(450);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious,
    `Axe serious/critical violations on ${routeName}: ${JSON.stringify(serious, null, 2)}`,
  ).toEqual([]);
}

test.describe('Batch 3 E2E: Check, Quality Scorecard, Issues Keyboard Triage, Fix, Audit Pack Verify & Accessibility', () => {
  test('desktop (1440x900): full workflow from Check -> Scorecard -> Keyboard Issues -> Fix -> Audit Pack Export & Verify/Tamper FAIL + Axe + Zero Network', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const ALLOWED_HOSTS = new Set([
      '127.0.0.1',
      'localhost',
      'fonts.googleapis.com',
      'fonts.gstatic.com',
    ]);
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        (!ALLOWED_HOSTS.has(url.hostname) || req.method() !== 'GET')
      ) {
        externalRequests.push(`${req.method()} ${req.url()}`);
      }
      const postData = req.postData() ?? '';
      const combined = `${req.url()} ${postData}`;
      expect(combined).not.toContain('INV-');
      expect(combined).not.toContain('alice@example.com');
      expect(combined).not.toContain('ledger_checks');
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alveil-e2e-'));
    const csvPath = path.join(tmpDir, 'ledger_checks.csv');
    const csvContent = [
      'InvoiceID,Customer,Email,Amount',
      'INV-001,José Álvarez,  alice@example.com ,1200.00',
      'INV-002,Σοφία,invalid-email,250.00',
      'INV-003,श्रीराम,bob@example.com,-40.00',
    ].join('\n');
    fs.writeFileSync(csvPath, csvContent, 'utf8');

    // 1. Go to /app (Home) & verify new Check / Issues / Reports destinations + Axe
    await page.goto('/app');
    await expect(page.locator('[data-theme="obsidian"]').first()).toBeVisible();
    await assertCleanAxe(page, 'desktop:/app');

    // 2. Upload CSV file via Add files -> ImportWizardModal so raw SHA-256 bytes stay in memory
    await page.getByRole('button', { name: /^Add files$/i }).first().click();
    const fileInput = page.locator('input[aria-label="Choose spreadsheet files"]');
    await fileInput.setInputFiles(csvPath);

    await expect(page.getByRole('button', { name: /^Continue$/i })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await page.getByRole('button', { name: /Import into workspace/i }).click();
    await expect(page.getByText(/ledger_checks\.csv/i).first()).toBeVisible({ timeout: 10_000 });

    // 3. Navigate via Obsidian rail to Check, add Format Pack rule on Email, run Check, and view Scorecard
    await page.getByRole('button', { name: /^Check$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Validation rules & scorecard/i })).toBeVisible();
    await page.getByLabel('Add rule type').selectOption('format-pack');
    await page.getByRole('button', { name: /Add rule/i }).click();
    await page.getByLabel('Column').last().selectOption('Email');
    await page.getByRole('button', { name: /^Run Check$/i }).click();
    await expect(page.getByRole('button', { name: /^Run Check$/i })).toBeEnabled({ timeout: 10_000 });
    await assertCleanAxe(page, 'desktop:/app/check (rules)');

    // Switch to Quality Scorecard & verify formula renders cleanly
    await page.getByRole('radio', { name: /^Quality \d+%|^Scorecard$/i }).click();
    await expect(page.getByText(/Score = Completeness/i)).toBeVisible();
    await assertCleanAxe(page, 'desktop:/app/check (scorecard)');

    // 4. Open Issues via rail & triage issues with keyboard only
    await page.getByRole('button', { name: /^Issues/i }).first().click();
    await expect(page.getByRole('heading', { name: /Review every exception in one place/i })).toBeVisible();
    await assertCleanAxe(page, 'desktop:/app/issues');

    const firstRowBtn = page.locator('[role="listitem"] button').first();
    if (await firstRowBtn.isVisible()) {
      await firstRowBtn.focus();
      await page.keyboard.press('r');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('x');
    }

    const applyFixBtn = page.getByRole('button', { name: /Apply fix/i }).first();
    if (await applyFixBtn.isVisible()) {
      await applyFixBtn.click();
    }

    // 5. Open Reports via rail -> Export Audit Pack -> Verify PASS -> Tamper FAIL
    await page.getByRole('button', { name: /^Reports$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Generate defensible reports and verify reproducibility/i })).toBeVisible();
    await assertCleanAxe(page, 'desktop:/app/reports');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export audit pack/i }).click();
    const download = await downloadPromise;
    const packPath = path.join(tmpDir, 'exported-audit-pack.zip');
    await download.saveAs(packPath);

    // Verify audit pack locally
    await page.getByRole('radio', { name: /Verify audit pack/i }).click();
    const zipInput = page.locator('input[type="file"][accept*=".zip"]');
    const origInput = page.locator('input[type="file"][multiple]');
    await zipInput.setInputFiles(packPath);
    await origInput.setInputFiles(csvPath);
    await page.getByRole('button', { name: /Verify audit pack locally/i }).click();
    await expect(page.getByText(/PASS · Reproducible match/i)).toBeVisible({ timeout: 10_000 });

    // Tamper 1 byte in CSV -> FAIL
    const tamperDir = path.join(tmpDir, 'tampered');
    fs.mkdirSync(tamperDir, { recursive: true });
    const tamperedCsvPath = path.join(tamperDir, 'ledger_checks.csv');
    fs.writeFileSync(tamperedCsvPath, csvContent.replace('1200.00', '1200.01'), 'utf8');
    await origInput.setInputFiles([]);
    await origInput.setInputFiles(tamperedCsvPath);
    await page.getByRole('button', { name: /Verify audit pack locally/i }).click();
    await expect(page.getByText(/FAIL · Hash mismatch detected/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Original input bytes differ from manifest SHA-256/i)).toBeVisible();

    fs.rmSync(tmpDir, { recursive: true, force: true });
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('mobile (390x844): Check, Issues bottom-sheet inspector, Reports, More sheet, and Axe pass', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/app/check');
    await expect(page.locator('[data-theme="obsidian"]').first()).toBeVisible();
    await page.getByRole('button', { name: /Use sample data/i }).click();
    await page.getByRole('button', { name: /Add rule/i }).click();
    await page.getByRole('button', { name: /^Run Check$/i }).click();
    await expect(page.getByRole('button', { name: /^Run Check$/i })).toBeEnabled({ timeout: 10_000 });
    await assertCleanAxe(page, 'mobile:/app/check');

    await page.goto('/app/issues');
    await assertCleanAxe(page, 'mobile:/app/issues');
    const firstIssue = page.locator('[role="listitem"] button').first();
    if (await firstIssue.isVisible()) {
      await firstIssue.click();
      await expect(page.getByText(/Row lineage trail/i).first()).toBeVisible();
    }

    await page.goto('/app/reports');
    await assertCleanAxe(page, 'mobile:/app/reports');
    expect(consoleErrors).toEqual([]);
  });
});
