# ALVEIL Testing & Benchmarks

## Static & Unit Test Suites (`check:core` + Vitest + `fast-check`)

Run platform purity checks, TypeScript strict checks, ESLint, and all 13 Vitest suites (83 tests):

```bash
npm run check:core && npx tsc --noEmit && npm run test && npm run build
```

### Verified Passing Suites (13 files · 83 / 83 tests)
- `src/core/__tests__/platform.test.ts` (4 tests): Core ES2022 purity boundary, SHA-256 Ledger hash-chain integrity & tamper rejection, branching `undo()`/`redo()`/`traceRow()`, and `sanitizeRunLogEntry()`.
- `src/core/model/__tests__/model.test.ts` (6 tests): ULID monotonicity, SHA-256, `ExactDecimal`, `Lineage` tracing, and 100k × 20 `ColumnStore` footprint benchmark.
- `src/core/engine/__tests__/engine.test.ts` (4 tests): Registry zod validation, 4-part `PlatformError`, atomic execution, and cancellation safety.
- `src/core/operations/__tests__/parity.test.ts` (2 tests): Parity between registered `prepare.*`, `reconcile.match`, and `export.*` operations vs underlying pure engines (with deterministic ZIP/workbook dates for identical SHA-256 XLSX exports).
- `src/core/ops/__tests__/ops.property.test.ts` (7 tests, `fast-check` property suites): `combine.join`, `combine.append`, `combine.merge`, `transform.aggregate`, Pratt AST fuzzing, `transform.filter`, `transform.sort`, and `transform.lookup`.
- `src/core/workflows/__tests__/workflows.test.ts` (6 tests): Ledger workflow extraction + deterministic replay to matching SHA-256 `contentHash`, DAG reorder & dependency-blocked delete guards, schema contract checking, drift alerts, v1 -> v2 migration, and 4 domain templates.
- `src/core/__tests__/batch3.test.ts` (8 tests):
  - `validate.rules`: all 10 rule types (`required`, `unique` single & composite, `regex`, `numeric-range` incl. currency/locale, `text-length` incl. 12k strings, `allowed-values`, `date-range`, `cross-field`, `referential`, custom AST `expression`) + empty dataset + Unicode edge cases + `passed`/`failed`/`report` outputs & lineage.
  - Format packs: all 8 packs (`email`, `url`, `iso-date`, `phone` via `libphonenumber-js/min` with explicit regions, `iban` mod-97 + tampered check digits, `gstin` mod-36 checksum + bad state codes, `pan`, `eu-vat`) + `"Format check, not existence check"` enforcement.
  - Versioned `ValidationProfile` JSON round-trip and unsupported schema version rejection.
  - Hand-computed Data Quality Scorecard fixture (`completeness`, `uniqueness`, `validity`, `consistency`, normalized weights, exact composite & formula display) + 40-run `fast-check` weight-normalization property test.
  - Snapshot drift detection: added/removed columns, type changes, null-rate jumps, new categories, numeric range shifts.
  - Unified `Issue` state machine (`transitionIssueState`, `bulkTransitionIssues`, `updateIssueNote`, `countOpenIssuesBySeverity`, `mergeIssuesPreservingDecisions`) + preview-first automated Fix execution proving exact match between `affectedRowIndices` and modified rows.
  - **Performance & Cancel**: `100,000` rows × `20` rules (`required`, `unique`, `regex`, `numeric-range`, `text-length`, `allowed-values`, `date-range`, `format-pack`, `cross-field`, `expression`) + `CoreAbortController` mid-run cancellation.
- `src/engine/export/__tests__/batch3ReportAudit.test.ts` (3 tests):
  - Report Centre (`change-report` on `reconcile.match`, `data-quality`, `workflow-run`): XLSX leading-zero preservation, formula-injection neutralization, frozen header panes (`ySplit="1"`), `"How this was made"` sheet.
  - One-page Unicode A4 PDF (`pdf-lib` + `@pdf-lib/fontkit` subsetting `DejaVuSans.ttf` / `DejaVuSans-Bold.ttf`) verified with non-Latin names (`José Álvarez · Σοφία · Иван Петров · श्रीराम`) and currency symbols (`₹ € £ ¥ $`).
  - Audit Pack `.zip` creation & `verifyAuditPackArchive` verification: `PASS` verbatim, worker vs Node canonical dataset hash determinism, and targeted `FAIL` on 1-byte input tamper, 1-config value tamper, and 1-byte artifact tamper (`report.xlsx`).
- `src/persistence/__tests__/persistence.test.ts` (6 tests): Autosave OFF default, gzip compression, `PBKDF2 >= 650k` + `AES-256-GCM`, IndexedDB lifecycle, quota error, `.alveil` archive import/export.
- `src/engine/import/__tests__/import.test.ts` (9 tests): ZIP-bomb & `.xlsm`/VBA macro rejection, delimiter/encoding detection, leading-zero preservation, profiler metrics.
- `src/engine/cleaning/__tests__/cleaning.test.ts` (17 tests): All 17 non-destructive transforms, ReDoS guard, 100k-row latency.
- `src/engine/reconciliation/__tests__/reconciliation.test.ts` (9 tests): Deterministic matching, duplicates/ambiguous handling, length-prefixed composite keys, `fast-check` invariants (60 runs).
- `src/engine/export/__tests__/reconciliationReport.test.ts` (2 tests): 10-sheet `.xlsx` OOXML styling, frozen headers, `@` text format preservation, formula neutralization.

## Measured Footprints & Performance

- **ColumnStore Memory Benchmark (100,000 rows × 20 columns)**:
  - `ColumnStore = 10.03 MB` vs `NaiveRowObjects (Record<string, unknown>[]) = 51.88 MB` (>5.1× smaller).
- **Batch 3 Validation Benchmark (100,000 rows × 20 active rules, Vitest)**:
  - `100,000` rows × `20` rules (`validate.rules` + `passed`/`failed`/`report` outputs + lineage): **`2,326.8 ms`** (~2.33 s), reporting progressive `%` updates and clean `CoreAbortController` mid-run cancellation.
- **Deterministic Reconciliation Benchmarks (`npx tsx`)**:
  - `1,000 × 1,000`: `35.5 ms` · `10,000 × 10,000`: `239.9 ms` · `50,000 × 50,000`: `555.6 ms` · `100,000 × 100,000`: `1,242.8 ms`
- **Batch 2 Combine & Transform Benchmarks (`npx tsx`, `SAFE_ROW_WARNING_THRESHOLD = 250,000`)**:
  - `100,000` rows: `combine.join` `984.9 ms` (`12.19 MB`), `transform.aggregate` `271.6 ms`
  - `250,000` rows: `combine.join` `2,271.7 ms` (`31.11 MB`), `transform.aggregate` `709.1 ms`

## End-to-End Browser & Accessibility Specs (Playwright + `@axe-core/playwright`)

- `e2e/batch3.spec.ts` (**2/2 passing live against `vite preview` + `/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell`**):
  - **Desktop (`1440x900`)**: Imports real CSV via `Add files` -> `ImportWizardModal`, navigates Obsidian rail to `Check` -> adds `format-pack` rule on `Email` -> runs Check -> inspects weighted `Quality Scorecard` -> opens `Issues Inbox` -> keyboard-only triage (`ArrowDown`, `r`, `x`) -> applies previewed `Trim` fix -> opens `Report Centre` -> exports `.zip` Audit Pack -> runs `Verify audit pack` locally -> asserts **`PASS · Reproducible match`** -> tampers 1 CSV byte -> asserts **`FAIL · Hash mismatch detected`** -> `@axe-core/playwright` (`wcag2a`, `wcag2aa`) **0 serious/critical violations** across all routes -> **0 external dataset network requests** -> **0 console errors / pageerrors**.
  - **Mobile (`390x844`)**: Exercises `Check`, `Issues` bottom-sheet lineage inspector, and `Reports` with **0 Axe serious/critical violations** and **0 console errors**.
- `e2e/compare.spec.ts`: Full Guided Compare flow + `.xlsx` export + zero network data leakage check.
- `e2e/obsidian.spec.ts`: Multi-viewport shell checks (`360x740`, `390x844`, `768x1024`, `1440x900`) and full `@axe-core/playwright` scan on `/app`.

