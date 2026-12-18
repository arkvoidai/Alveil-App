# ALVEIL Architecture

## 1. Platform Invariants & Core Layer Separation

ALVEIL is a Business Data Operations Platform whose pure engine (`src/core/**`) contains zero DOM, React, Zustand, IndexedDB, or browser-global imports. This boundary is statically enforced via:

- `tsconfig.core.json` (`"lib": ["ES2022"]`, `"types": []`, `"strict": true`)
- `eslint.config.mjs` (`no-restricted-imports` + `no-restricted-globals` blocking DOM/React/Zustand inside `src/core`)
- `npm run check:core` (`tsc -p tsconfig.core.json --noEmit && eslint src/core`)

## 2. Typed Operation Registry, Executor & Hash-Chained Ledger

- `src/core/engine/Operation.ts`: Pure ES2022 operation contracts (`OperationDefinition`, `OperationOutputs`, `Artifact`, `CoreAbortController` / `CoreAbortSignal`).
- `src/core/engine/OperationRegistry.ts`: Registers typed capabilities with `zod` schema validation and structured 4-part `PlatformError` objects:
  - Ingest & Profile: `ingest.file`, `profile.dataset`
  - Cleaning: 17 deterministic `prepare.*` operations
  - Combine: `combine.append`, `combine.join` (with relational pre-execution join cardinality/explosion estimation), `combine.merge` (precedence & blank-fill with `MergeConflictRecord[]`)
  - Transform: `transform.filter` (arbitrary recursive `AND`/`OR`/negation groups), `transform.sort` (multi-column stable text/numeric/`ExactDecimal`/date sort), `transform.aggregate` (exact decimal accumulators avoiding float drift), `transform.lookup` (hash lookup with `flag-all`, `keep-first-and-flag`, `error-on-duplicate`), `transform.compute` (safe Pratt AST formula engine with `[Column Name]` refs, date/string/math/conditional functions, zero `eval`)
  - Reconcile, Validate & Export: `reconcile.match`, `validate.rules` (10 rule types + 8 `FormatPack`s), `export.xlsx`, `export.csv`
- `src/core/engine/Ledger.ts`: Append-only, SHA-256 hash-chained `OperationRun` ledger supporting deterministic `undo()`, `redo()`, branching `checkout()`, `getChainHead()`, and `verifyChain()` tamper detection.
- `src/core/engine/Executor.ts`: Executes operations atomically against `InMemoryVersionStore`, checks memory ceiling headroom (`512 MB` default), and writes committed runs into `Ledger`.
- `src/core/validation/`, `src/core/quality/`, `src/core/issues/`, `src/core/audit/`:
  - Validation Engine (`validateRulesOp.ts`, `formatPacks.ts`): 10 rule types + 8 structural/checksum FormatPacks producing `ValidationReport` + `passed`/`failed`/`report` outputs with row lineage.
  - Quality Scorecard & Drift (`scorecard.ts`, `snapshot.ts`): Transparent weighted 4-dimension column & dataset scorecards plus saved snapshot schema/distribution drift comparison.
  - Unified Issues Inbox (`issueBuilders.ts`): Combines validation failures, reconciliation differences/duplicates/ambiguous/missing keys, and cleaning skips with state transitions, notes, and preview-first fix operations.
  - Audit Pack Engine (`auditPack.ts`): Packages `manifest.json`, `report.xlsx`, `summary.pdf`, `issues.csv`, and `review-notes.csv` via `fflate`, and locally verifies raw input byte SHA-256 + deterministic re-execution canonical output hashes (`auditPackRunner.ts`).
- `src/core/workflows/`: Repeatable DAG workflow engine (`WorkflowDefinition` v2):
  - `ledgerExtractor.ts`: Extracts curated multi-step pipelines cleanly from committed Ledger runs.
  - `dag.ts`: Causal DAG validation, step reordering checks, dependency-guarded deletion (`canDeleteWorkflowStep` / `deleteWorkflowStepSafely`), and config column remapping.
  - `schemaContract.ts`: Pre-run header & type checking with normalized string/synonym similarity column suggestions.
  - `runner.ts`: Multi-step execution (`dryRunWorkflow` + `runWorkflow`) and automated run-over-run `DriftReport` alerts.
  - `templates/index.ts`: 4 built-in domain templates (`Bank statement vs invoices`, `Marketplace settlement vs orders`, `Contact list de-duplication`, `Supplier price-list change detection`).

## 3. Core Privacy, Local Persistence & `.alveil` Archives (`src/persistence/`)

- **Opt-in explicit local persistence (Autosave OFF by default)**: Uploaded file bytes, `DatasetVersion` columnar blocks, and Ledger runs live strictly in browser RAM unless the user explicitly clicks **Save current project**, toggles opt-in autosave, or exports a `.alveil` ZIP archive.
- **IndexedDB Repository (`projectDb.ts` v2) & Compression (`compression.ts`)**: Stores gzip-compressed (`CompressionStream`) lossless `ColumnStore` snapshots (`float64`, `bool`, `dict-string`, `raw-array`, plus sparse displayText/formula sidecars), validation rules, quality snapshots/weights, and persistent Issues Inbox decisions. Explicitly surfaces `ProjectStorageQuotaError` on `QuotaExceededError`, and offers one-click `"Delete All Local Data"`.
- **Validation Profiles Storage (`validationProfileStorage.ts`)**: Persists versioned JSON validation profiles locally.
- **Encrypted Passphrase Protection (`crypto.ts`)**: Optional client-side WebCrypto `PBKDF2-SHA256` (`>= 650,000` iterations, random 16-byte salt) + `AES-256-GCM` (random 12-byte IV) with clear irreversibility notices and `ProjectDecryptError` on wrong passphrases.
- **Portable `.alveil` Archives (`alveilArchive.ts`)**: Self-contained ZIP archives (via `fflate`) bundling `manifest.json` and compressed plaintext or AES-GCM-encrypted `payload.bin`.
- **Metadata-only run log (`localStorage`)**: `alveil.runlog.v1` stores only `runId`, `operationId`, `title`, `timestamp`, `durationMs`, `inputRows`, `outputRows` (`sanitizeRunLogEntry()`) — zero spreadsheet content.

## 4. Design System & Obsidian Workbench Shell

- `src/design/tokens.css`: Single source of truth for both `:root` ALVEIL MONO light theme (`/`, legal pages) and `[data-theme='obsidian']` dark theme (`/app` Workbench + routes). Zero hex colors appear outside `tokens.css`.
- `src/components/app/WorkspaceShell.tsx`: Desktop collapsible floating rail (`72px` <-> `248px`), Command Palette (`Cmd/Ctrl+K`), `"New operation"` launcher, and mobile responsive shell covering `/app`, `/app/clean`, `/app/check`, `/app/validate`, `/app/issues`, `/app/reports`, `/app/combine`, `/app/merge`, `/app/transform`, `/app/workflows`, `/app/projects`, `/app/compare`, `/app/reconcile`, `/app/results`, `/app/export`, and `/app/recipes`.
- Batch 2 & 3 views: `CombineWorkspaceView.tsx`, `TransformWorkspaceView.tsx`, `WorkflowsView.tsx`, `ProjectsView.tsx`, `CheckWorkspaceView.tsx`, `IssuesInboxView.tsx`, `ReportCentreView.tsx` (backed by Web Worker `reportWorker.ts` + `pdfSummary.ts` + `reportCentre.ts`).
