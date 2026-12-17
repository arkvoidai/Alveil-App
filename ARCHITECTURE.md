# ALVEIL Architecture

## 1. Core Privacy Boundary

ALVEIL splits state cleanly between **local browser memory** and **optional cloud configuration metadata**:

- **Browser-only (never leaves device)**: Uploaded files (`ArrayBuffer`), parsed `ColumnarDataset` structures (`src/engine/import/types.ts`), raw/display/formula column arrays (`ColumnStorage`), computed `ColumnProfile` statistics, and active Web Worker buffers. Closing the tab or confirming `"Clear workspace"` purges all row data immediately.
- **Harmless UI preferences only (`localStorage`)**: Only `uiMode` (`guided` | `advanced`) and `railCollapsed` are saved under `alveil.ui-preferences.v1`.
- **Supabase (optional, RLS-enforced)**:
  - `waitlist` — email, workflow interest, optional note (insert-only from client).
  - `profiles` — user ID, display name, plan (`free` | `pro` | `business`; select-own-only from client).
  - `recipes` — configuration JSON (`cleaning` | `validation` | `mapping`) guarded by `assertRecipeConfigOnly()` in `src/lib/supabase.ts` so row data or cell values are rejected before any request leaves the browser.

## 2. Design System Architecture

- `src/design/tokens.css` is the **single source of truth** for all colors, shadows, radii, hatch patterns, and surface grain. No hex colors are hard-coded in components or other CSS files.
- `src/design/typography.css` defines fluid `clamp()` scales (`text-display-xl`, `text-display-l`, `text-h2`, `text-h3`, `text-body`, `text-small`, `text-mono-label`) and `tabular-nums`.
- `src/design/motion.ts` centralizes easing curves, spring presets, durations, `usePrefersReducedMotion`, `useIsFinePointer`, and `useSmoothScroll` (Lenis active only on fine pointers when reduced motion is off).

## 3. Import Engine, Security Guard & Columnar Store

- `src/engine/import/zipGuard.ts` reads the ZIP End of Central Directory (plus ZIP64 records) before inflation to block oversized archives (> 300 MB uncompressed, > 2,000 entries, > 100:1 ratio) and detect embedded `xl/vbaProject.bin`.
- `src/engine/import/csvParser.ts` decodes UTF-8 BOM, UTF-16LE/BE, strict UTF-8, or automatic Windows-1252 fallback, auto-detects delimiters (`,`, `;`, `\t`, `|`), and runs PapaParse with `dynamicTyping: false` to preserve leading zeros.
- `src/engine/import/xlsxParser.ts` rejects `.xlsm` extensions and parses clean `.xlsx` archives with SheetJS CE `0.20.3`, preserving `raw`, `displayText`, and `formula` text without evaluating formulas.
- `src/engine/import/warnings.ts` suggests likely header rows, disambiguates duplicate or blank headers into immutable `ColumnId` columns, and flags quality notices.
- `src/engine/import/sampleData.ts` generates two deterministic ~300-row sample datasets (`invoices_sample.xlsx-like`, `bank_export_sample.csv-like`) via a seeded Mulberry32 PRNG.
- `src/engine/profile/profiler.ts` computes distinct counts, duplicates, mixed-type breakdowns, leading-zero signals, date format candidates, min/max bounds, and top 5 values.

## 4. Web Workers & Workbench UI (`/app`)

- `src/workers/importWorker.ts`, `src/workers/profileWorker.ts`, and `src/workers/cleaningWorker.ts` execute parsing, profiling, live cleaning previews, suggested fixes, and full pipeline derivation off the main UI thread, coordinated by `src/workers/workerManager.ts` (including worker termination cancellation for stale previews or aborted imports).
- `src/components/app/` contains `WorkspaceShell`, `CommandPalette`, `ImportView`, `ImportWizardModal`, `DataExplorerView`, `ColumnProfilePanel`, `StageViews`, and `src/components/app/clean/` (`CleanWorkspaceView`, `OperationConfigForm`, `PreviewPanel`, `CleanModals`, `RecipesView`).
- `src/components/app/DataExplorerView.tsx` and `CleanWorkspaceView.tsx` virtualize rows with `@tanstack/react-virtual` for smooth scrolling up to 100,000+ rows.

## 5. Non-Destructive Cleaning Pipeline, Recipes & Formula-Safe Exports

- `src/engine/cleaning/operations.ts` and `src/engine/cleaning/pipeline.ts` treat every imported `ColumnarDataset` as immutable; derived outputs are always recomputed from `originalDataset + ordered steps + pointer`.
- `src/engine/cleaning/safeRegex.ts` enforces length caps, rejects catastrophic nested quantifiers/backreferences, and guards cell execution with bounds and timeout checks.
- `src/engine/cleaning/recipes.ts` stores configuration-only recipes (`alveil.cleaning-recipes.v1` in `localStorage`) matched strictly by column `displayName` + type (never positional column index) and rejects any JSON payload containing raw/row keys.
- `src/engine/export/exporters.ts` generates delimited CSV exports and 3-sheet XLSX workbooks (`Cleaned Data`, `Transformation History`, `Rows Requiring Review`) with spreadsheet formula-injection neutralization (`'=` / `'+'` / `'-'` / `'@'`) while preserving numeric cells as typed Excel numbers.
