# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: compare.spec.ts >> ALVEIL Compare end-to-end flow >> loads sample data, runs comparison, inspects difference, exports Excel, and preserves prior runs on new setup
- Location: e2e/compare.spec.ts:4:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator:  getByText(/invoices_sample\.xlsx-like/i).first()
Expected: visible
Received: hidden
Timeout:  5000ms

Call log:
  - Expect "toBeVisible" getByText(/invoices_sample\.xlsx-like/i).first() with timeout 5000ms
  - waiting for getByText(/invoices_sample\.xlsx-like/i).first()
    13 × locator resolved to <option value="sample-invoices">invoices_sample.xlsx-like (Q4 Invoices) · 300 rows</option>
       - unexpected value "hidden"

```

```yaml
- link "Skip to workspace content":
  - /url: "#workbench-content"
- complementary "Workbench navigation":
  - link "ALVEIL":
    - /url: /
  - button "Collapse sidebar"
  - navigation:
    - button "Home"
    - button "Add files"
    - button "Explorer"
    - button "Clean"
    - button "Check"
    - button "Issues"
    - button "Transform"
    - button "Combine"
    - button "Compare"
    - button "Workflows"
    - button "Reports"
    - button "Projects"
    - button "Results"
    - button "Export"
    - button "Saved steps"
    - button "Settings"
    - button "Help"
  - button "Private by default 2 files in tab RAM":
    - text: Private by default
    - paragraph: 2 files in tab RAM
- banner:
  - button "Untitled Workspace"
  - button "In-memory only"
  - radiogroup "Workspace guidance mode":
    - radio "Guided" [checked]
    - radio "Advanced"
  - button "Search"
  - button "Free plan"
  - button "New operation"
  - button "Clear workspace memory"
  - navigation "Quick workbench tabs":
    - button "Home"
    - button "Add files"
    - button "Explorer"
    - button "Clean"
    - button "Check"
    - button "Issues"
    - button "Transform"
    - button "Combine"
    - button "Compare"
    - button "Workflows"
    - button "Reports"
    - button "Projects"
    - button "Results"
    - button "Export"
    - button "Saved steps"
  - text: Add files Review Clean Compare Export
- main:
  - heading "Compare Two Files" [level=1]
  - paragraph: Deterministic local reconciliation. Every record is accounted for.
  - button "Pick files"
  - button "Match columns"
  - button "Choose the ID"
  - button "Choose what to compare"
  - button "Review"
  - button "Run"
  - heading "Pick files to compare" [level=2]
  - paragraph: When you have cleaned a file in Clean, Compare automatically uses your cleaned version and keeps original row numbers intact.
  - text: File A (left side)
  - combobox "File A (left side)":
    - option "invoices_sample.xlsx-like (Q4 Invoices) · 300 rows" [selected]
    - option "bank_export_sample.csv-like · 295 rows"
  - paragraph: File A
  - text: Original
  - paragraph: invoices_sample.xlsx-like
  - paragraph: "Sheet: Q4 Invoices · 300 rows · 9 columns"
  - table:
    - rowgroup:
      - row "Invoice ID Account Code Vendor Name Issue Date":
        - columnheader "Invoice ID"
        - columnheader "Account Code"
        - columnheader "Vendor Name"
        - columnheader "Issue Date"
    - rowgroup:
      - row "00101 0011 Bramble Freight Partners 02/08/2025":
        - cell "00101"
        - cell "0011"
        - cell "Bramble Freight Partners"
        - cell "02/08/2025"
      - row "00102 0012 Cairn Packaging Group 2025-03-15":
        - cell "00102"
        - cell "0012"
        - cell "Cairn Packaging Group"
        - cell "2025-03-15"
      - row "00103 0013 Redwood Analytics Corp 2025-04-22":
        - cell "00103"
        - cell "0013"
        - cell "Redwood Analytics Corp"
        - cell "2025-04-22"
      - row "00104 0014 Alder Logistics LLC 2025-05-01":
        - cell "00104"
        - cell "0014"
        - cell "Alder Logistics LLC"
        - cell "2025-05-01"
      - row "00105 0015 Solstice Energy Ltd 2025-06-08":
        - cell "00105"
        - cell "0015"
        - cell "Solstice Energy Ltd"
        - cell "2025-06-08"
  - text: File B (right side)
  - combobox "File B (right side)":
    - option "invoices_sample.xlsx-like (Q4 Invoices) · 300 rows"
    - option "bank_export_sample.csv-like · 295 rows" [selected]
  - paragraph: File B
  - text: Original
  - paragraph: bank_export_sample.csv-like
  - paragraph: 295 rows · 6 columns
  - table:
    - rowgroup:
      - row "Reference Number Acct Counterparty Settlement Date":
        - columnheader "Reference Number"
        - columnheader "Acct"
        - columnheader "Counterparty"
        - columnheader "Settlement Date"
    - rowgroup:
      - row "00102 0012 Cairn Packaging Group 2025-03-15":
        - cell "00102"
        - cell "0012"
        - cell "Cairn Packaging Group"
        - cell "2025-03-15"
      - row "00136 0046 Cairn Packaging Group 2025-01-01":
        - cell "00136"
        - cell "0046"
        - cell "Cairn Packaging Group"
        - cell "2025-01-01"
      - row "INV-1206 0038 Vanguard Office Systems 2025-03-15":
        - cell "INV-1206"
        - cell "0038"
        - cell "Vanguard Office Systems"
        - cell "2025-03-15"
      - row "00101 0011 bramble freight partners 02/08/2025":
        - cell "00101"
        - cell "0011"
        - cell "bramble freight partners"
        - cell "02/08/2025"
      - row "INV-1211 0043 Northwind Supply Co. 2025-08-22":
        - cell "INV-1211"
        - cell "0043"
        - cell "Northwind Supply Co."
        - cell "2025-08-22"
  - button "Previous step" [disabled]
  - button "Next step"
- region "Notifications"
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | 
  3  | test.describe('ALVEIL Compare end-to-end flow', () => {
  4  |   test('loads sample data, runs comparison, inspects difference, exports Excel, and preserves prior runs on new setup', async ({
  5  |     page,
  6  |   }) => {
  7  |     const outboundPayloads: string[] = [];
  8  |     page.on('request', (req) => {
  9  |       if (req.method() !== 'GET' && req.method() !== 'HEAD') {
  10 |         outboundPayloads.push(`${req.method()} ${req.url()}`);
  11 |       }
  12 |     });
  13 | 
  14 |     await page.goto('/app/compare');
  15 | 
  16 |     await expect(
  17 |       page.getByRole('heading', { name: /Compare Two Files/i }),
  18 |     ).toBeVisible();
  19 | 
  20 |     await page.getByRole('button', { name: /Load sample pair/i }).click();
  21 | 
> 22 |     await expect(page.getByText(/invoices_sample\.xlsx-like/i).first()).toBeVisible();
     |                                                                         ^ Error: expect(locator).toBeVisible() failed
  23 |     await expect(page.getByText(/bank_export_sample\.csv-like/i).first()).toBeVisible();
  24 | 
  25 |     // Guided stepper flow: Pick -> Match columns -> Choose ID -> Choose what to compare -> Review -> Run
  26 |     await page.getByRole('button', { name: /Next step/i }).click();
  27 |     await expect(
  28 |       page.getByRole('heading', { name: /Match columns between files/i }),
  29 |     ).toBeVisible();
  30 | 
  31 |     await page.getByRole('button', { name: /Next step/i }).click();
  32 |     await expect(
  33 |       page.getByRole('heading', { name: /Choose the ID/i }),
  34 |     ).toBeVisible();
  35 | 
  36 |     await page.getByRole('button', { name: /Next step/i }).click();
  37 |     await expect(
  38 |       page.getByRole('heading', { name: /Choose what to compare/i }),
  39 |     ).toBeVisible();
  40 | 
  41 |     await page.getByRole('button', { name: /Next step/i }).click();
  42 |     await expect(
  43 |       page.getByRole('heading', { name: /Review setup/i }),
  44 |     ).toBeVisible();
  45 | 
  46 |     await page.getByRole('button', { name: /Continue to Run/i }).click();
  47 |     await page.getByRole('button', { name: /Run comparison/i }).click();
  48 | 
  49 |     // Results screen appears
  50 |     await expect(
  51 |       page.getByRole('heading', { name: /Comparison Results/i }),
  52 |     ).toBeVisible({ timeout: 15_000 });
  53 | 
  54 |     // Open Inspector on a difference row
  55 |     await page.getByRole('button', { name: /^Different/i }).first().click();
  56 |     const firstRow = page.getByRole('button', { name: /Different/i }).nth(1);
  57 |     await firstRow.click();
  58 | 
  59 |     await expect(
  60 |       page.getByRole('heading', { name: /Result Inspector/i }),
  61 |     ).toBeVisible();
  62 | 
  63 |     // Annotate row locally
  64 |     await page.getByRole('button', { name: /Mark reviewed/i }).click();
  65 |     await page.getByRole('button', { name: /Close inspector/i }).click();
  66 | 
  67 |     // Trigger Excel report dialog and verify download
  68 |     await page.getByRole('button', { name: /Export report/i }).click();
  69 |     const downloadPromise = page.waitForEvent('download');
  70 |     await page
  71 |       .getByRole('button', { name: /Download Excel report/i })
  72 |       .click();
  73 |     const download = await downloadPromise;
  74 |     expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  75 | 
  76 |     // Zero outbound dataset uploads
  77 |     expect(outboundPayloads).toEqual([]);
  78 |   });
  79 | });
  80 | 
```