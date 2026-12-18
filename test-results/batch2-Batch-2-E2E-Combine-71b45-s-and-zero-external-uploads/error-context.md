# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: batch2.spec.ts >> Batch 2 E2E: Combine, Transform, Workflows, Persistence & Zero-Upload >> exercises Combine, Transform formula validation, Workflows wizard, Encrypted Projects, and zero external uploads
- Location: e2e/batch2.spec.ts:6:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText(/Transform table/i)
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText(/Transform table/i) with timeout 5000ms
  - waiting for getByText(/Transform table/i)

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
  - button "Private by default 0 files in tab RAM":
    - text: Private by default
    - paragraph: 0 files in tab RAM
- banner:
  - button "Untitled Workspace"
  - button "In-memory only"
  - radiogroup "Workspace guidance mode":
    - radio "Guided" [checked]
    - radio "Advanced"
  - button "Search"
  - button "Free plan"
  - button "New operation"
  - button "Clear workspace memory" [disabled]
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
  - paragraph: Transform
  - heading "Filter, sort, summarize, lookup & compute" [level=1]
  - paragraph: Reshape tables safely inside this browser tab with exact decimal math and full row lineage.
  - heading "No tables loaded yet" [level=3]
  - paragraph: Add a CSV/Excel spreadsheet or load the sample data pair to begin transforming columns.
  - button "Add files"
  - button "Use sample data"
- region "Notifications"
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | 
  3  | const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
  4  | 
  5  | test.describe('Batch 2 E2E: Combine, Transform, Workflows, Persistence & Zero-Upload', () => {
  6  |   test('exercises Combine, Transform formula validation, Workflows wizard, Encrypted Projects, and zero external uploads', async ({
  7  |     page,
  8  |   }) => {
  9  |     const externalRequests: string[] = [];
  10 |     page.on('request', (req) => {
  11 |       const url = new URL(req.url());
  12 |       if (
  13 |         (url.protocol === 'http:' || url.protocol === 'https:') &&
  14 |         !LOCAL_HOSTS.has(url.hostname)
  15 |       ) {
  16 |         externalRequests.push(req.url());
  17 |       }
  18 |     });
  19 | 
  20 |     // 1. Navigate to /app/combine and load sample dataset pair
  21 |     await page.goto('/app/combine');
  22 |     await expect(page.locator('[data-theme="obsidian"]').first()).toBeVisible();
  23 |     await page.getByRole('button', { name: /Use sample data/i }).click();
  24 |     await expect(page.getByText(/Combine tables/i)).toBeVisible();
  25 | 
  26 |     // Verify Join preview renders cleanly and run Join operation
  27 |     const applyJoinBtn = page.getByRole('button', { name: /Apply combine|Run join/i }).first();
  28 |     if (await applyJoinBtn.isVisible()) {
  29 |       await applyJoinBtn.click();
  30 |     }
  31 | 
  32 |     // 2. Navigate to /app/transform, verify invalid Compute formula error feedback and valid step
  33 |     await page.goto('/app/transform');
> 34 |     await expect(page.getByText(/Transform table/i)).toBeVisible();
     |                                                      ^ Error: expect(locator).toBeVisible() failed
  35 |     await page.getByRole('radio', { name: /Compute/i }).click();
  36 | 
  37 |     const exprInput = page.locator('textarea, input[placeholder*="["]').first();
  38 |     await exprInput.fill('ROUND(([Amount] +, 2)');
  39 |     await expect(page.getByText(/error|Expected|Unexpected/i).first()).toBeVisible();
  40 | 
  41 |     await exprInput.fill('ROUND([Amount] * 1.1, 2)');
  42 |     await page.getByRole('button', { name: /Apply/i }).first().click();
  43 | 
  44 |     // 3. Navigate to /app/workflows and inspect templates & Ledger workflow save
  45 |     await page.goto('/app/workflows');
  46 |     await expect(page.getByRole('heading', { name: /Workflows/i })).toBeVisible();
  47 |     await expect(page.getByText(/Bank statement vs invoices/i)).toBeVisible();
  48 | 
  49 |     // 4. Navigate to /app/projects and verify local-first explicit save + passphrase protection
  50 |     await page.goto('/app/projects');
  51 |     await expect(page.getByText(/Autosave/i).first()).toBeVisible();
  52 | 
  53 |     await page.getByRole('button', { name: /Save current project/i }).click();
  54 |     await page.getByRole('checkbox', { name: /Protect with AES-256-GCM passphrase/i }).check();
  55 |     await page.getByPlaceholder('Enter strong passphrase').fill('audit-vault-pass');
  56 |     await page.getByPlaceholder('Repeat passphrase').fill('audit-vault-pass');
  57 |     await page.getByRole('button', { name: /Save encrypted project/i }).click();
  58 | 
  59 |     // Verify wrong passphrase rejection when reopening saved project
  60 |     const loadBtn = page.getByRole('button', { name: /^Load$/i }).first();
  61 |     await loadBtn.click();
  62 |     await expect(page.getByText(/Enter passphrase to unlock/i)).toBeVisible();
  63 |     await page.getByPlaceholder('Enter passphrase').fill('wrong-passphrase');
  64 |     await page.getByRole('button', { name: /Unlock/i }).click();
  65 |     await expect(page.getByText(/Incorrect passphrase|Unable to unlock/i).first()).toBeVisible();
  66 | 
  67 |     // Verify zero network transmission of spreadsheet data
  68 |     expect(externalRequests).toEqual([]);
  69 |   });
  70 | });
  71 | 
```