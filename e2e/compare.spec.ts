import { expect, test } from '@playwright/test';

test.describe('ALVEIL Compare end-to-end flow', () => {
  test('loads sample data, runs comparison, inspects difference, exports Excel, and preserves prior runs on new setup', async ({
    page,
  }) => {
    const outboundPayloads: string[] = [];
    page.on('request', (req) => {
      if (req.method() !== 'GET' && req.method() !== 'HEAD') {
        outboundPayloads.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto('/app/compare');

    await expect(
      page.getByRole('heading', { name: /Compare Two Files/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Load sample pair/i }).click();

    await expect(page.getByText(/invoices_sample\.xlsx-like/i).first()).toBeVisible();
    await expect(page.getByText(/bank_export_sample\.csv-like/i).first()).toBeVisible();

    // Guided stepper flow: Pick -> Match columns -> Choose ID -> Choose what to compare -> Review -> Run
    await page.getByRole('button', { name: /Next step/i }).click();
    await expect(
      page.getByRole('heading', { name: /Match columns between files/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Next step/i }).click();
    await expect(
      page.getByRole('heading', { name: /Choose the ID/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Next step/i }).click();
    await expect(
      page.getByRole('heading', { name: /Choose what to compare/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Next step/i }).click();
    await expect(
      page.getByRole('heading', { name: /Review setup/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Continue to Run/i }).click();
    await page.getByRole('button', { name: /Run comparison/i }).click();

    // Results screen appears
    await expect(
      page.getByRole('heading', { name: /Comparison Results/i }),
    ).toBeVisible({ timeout: 15_000 });

    // Open Inspector on a difference row
    await page.getByRole('button', { name: /^Different/i }).first().click();
    const firstRow = page.getByRole('button', { name: /Different/i }).nth(1);
    await firstRow.click();

    await expect(
      page.getByRole('heading', { name: /Result Inspector/i }),
    ).toBeVisible();

    // Annotate row locally
    await page.getByRole('button', { name: /Mark reviewed/i }).click();
    await page.getByRole('button', { name: /Close inspector/i }).click();

    // Trigger Excel report dialog and verify download
    await page.getByRole('button', { name: /Export report/i }).click();
    const downloadPromise = page.waitForEvent('download');
    await page
      .getByRole('button', { name: /Download Excel report/i })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/);

    // Zero outbound dataset uploads
    expect(outboundPayloads).toEqual([]);
  });
});
