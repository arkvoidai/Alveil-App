# ALVEIL Testing & Benchmarks

## Static & Unit Test Suites (`check:core` + Vitest + `fast-check`)

Run platform purity checks, TypeScript strict checks, and all 8 Vitest suites (53 tests):

```bash
npm run check:core && npm run lint && npm test
```

### Verified Passing Suites (53 / 53 tests)
- `src/core/__tests__/platform.test.ts` (4 tests):
  - Enforces zero DOM, React, Zustand, or browser-global imports across all `src/core/**` source files
  - Verifies SHA-256 Ledger hash-chain integrity and tamper rejection via `Ledger.fromJson()`
  - Verifies deterministic branching, `undo()`, `redo()`, and multi-hop `traceRow()` source attribution
  - Verifies `sanitizeRunLogEntry()` strips filenames, column headers, keys, and cell values from `alveil.runlog.v1`
- `src/core/model/__tests__/model.test.ts` (6 tests): ULID monotonicity, SHA-256, `ExactDecimal`, `Lineage` tracing, and 100k × 20 `ColumnStore` benchmark
- `src/core/engine/__tests__/engine.test.ts` (4 tests): Registry zod validation, 4-part `PlatformError`, atomic execution, and cancellation safety
- `src/core/operations/__tests__/parity.test.ts` (2 tests): Parity between registered `prepare.*`, `reconcile.match`, and `export.*` operations vs existing pure engines
- `src/engine/import/__tests__/import.test.ts` (9 tests): ZIP-bomb & `.xlsm`/VBA macro rejection, delimiter/encoding auto-detection, leading-zero preservation, profiler metrics
- `src/engine/cleaning/__tests__/cleaning.test.ts` (17 tests): All 17 non-destructive transforms, ReDoS guard, date/number ambiguity preservation, 100k-row latency
- `src/engine/reconciliation/__tests__/reconciliation.test.ts` (9 tests): Deterministic matching, duplicate/ambiguous handling, length-prefixed composite keys, `fast-check` accounting invariants (60 runs)
- `src/engine/export/__tests__/reconciliationReport.test.ts` (2 tests): 10-sheet `.xlsx` OOXML styling, frozen headers, `@` text format preservation, formula neutralization

## Measured Footprints & Performance

- **ColumnStore Memory Benchmark (100,000 rows × 20 columns)**:
  - `ColumnStore = 10.03 MB` vs `NaiveRowObjects (Record<string, unknown>[]) = 51.88 MB` (>5.1× smaller)
- **Deterministic Reconciliation Benchmarks (`npx tsx`)**:
  - `1,000 × 1,000`: `35.5 ms`
  - `10,000 × 10,000`: `239.9 ms`
  - `50,000 × 50,000`: `555.6 ms`
  - `100,000 × 100,000`: `1,242.8 ms`

## End-to-End Browser & Accessibility Specs (Playwright + `@axe-core/playwright`)

- `e2e/compare.spec.ts`: Full Guided Compare flow + `.xlsx` export + zero network data leakage check.
- `e2e/obsidian.spec.ts`: Mobile & desktop viewport checks (`360x740`, `390x844`, `768x1024`, `1440x900`) and `@axe-core/playwright` accessibility scan on `/app`.

*Environment limitation*: Chromium browser binaries are not installed inside this build container (`/root/.cache/ms-playwright`), so Playwright E2E and live `@axe-core/playwright` browser runs could not be executed here.
