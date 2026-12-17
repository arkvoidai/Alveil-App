# ALVEIL Architecture

## 1. Platform Invariants & Core Layer Separation

ALVEIL is a Business Data Operations Platform whose pure engine (`src/core/**`) contains zero DOM, React, Zustand, or browser-global imports. This boundary is statically enforced via:

- `tsconfig.core.json` (`"lib": ["ES2022"]`, `"types": []`, `"strict": true`)
- `eslint.config.mjs` (`no-restricted-imports` + `no-restricted-globals` blocking DOM/React/Zustand inside `src/core`)
- `npm run check:core` (`tsc -p tsconfig.core.json --noEmit && eslint src/core`)

## 2. Typed Operation Registry, Executor & Hash-Chained Ledger

- `src/core/engine/Operation.ts`: Pure ES2022 operation contracts (`OperationDefinition`, `OperationOutputs`, `Artifact`, `CoreAbortController` / `CoreAbortSignal`).
- `src/core/engine/OperationRegistry.ts`: Registers typed capabilities (`ingest.file`, `profile.dataset`, `prepare.*`, `reconcile.match`, `export.xlsx`, `export.csv`) with `zod` schema validation throwing structured 4-part `PlatformError` objects. `combine.merge` and `check.validate` remain marked `in_build`.
- `src/core/engine/Ledger.ts`: Append-only, SHA-256 hash-chained `OperationRun` ledger supporting deterministic `undo()`, `redo()`, branching `checkout()`, and `verifyChain()` tamper detection.
- `src/core/engine/Executor.ts`: Executes operations atomically against `InMemoryVersionStore`, checks memory ceiling headroom, and writes committed runs into `Ledger`.
- `src/core/engine/VersionBridge.ts`: Bridges legacy `ColumnarDataset` UI/worker representations cleanly with immutable `DatasetVersion` objects.
- `src/core/connectors/`: `Connector` abstraction with pure ES2022 `FileSourceConnector` (`CSV`/`TSV`/`XLSX`) plus `IN_BUILD_CONNECTORS` descriptors (`REST API`, `Folder Watch` — coming in the next release).

## 3. Core Privacy Boundary

- **Browser RAM only (never uploaded)**: Uploaded file bytes, `DatasetVersion` columnar blocks, `ColumnProfile` stats, `ReconciliationRun` diffs, local review annotations, and Web Worker buffers live strictly in browser RAM and clear immediately on tab close or `"Clear workspace"`.
- **Harmless UI preferences (`localStorage`)**: Only `uiMode` and `railCollapsed` are saved under `alveil.ui-preferences.v1`.
- **Metadata-only local run log (`localStorage`)**: `alveil.runlog.v1` stores `runId`, `operationId`, `title`, `timestamp`, `durationMs`, `inputRows`, and `outputRows` via `sanitizeRunLogEntry()` (`src/core/engine/RunLogSummary.ts`) — zero filenames, headers, keys, or cell values.
- **Supabase (optional)**: Auth, waitlist, and configuration-only recipes guarded by `assertRecipeConfigOnly()` in `src/lib/supabase.ts`.

## 4. Design System & Obsidian Workbench Shell

- `src/design/tokens.css`: Single source of truth for both `:root` ALVEIL MONO light theme (`/`, legal pages) and `[data-theme='obsidian']` dark theme (`/app` Workbench + synced portals). Zero hex colors appear outside `tokens.css`.
- `src/components/app/WorkspaceShell.tsx`: Desktop collapsible floating Obsidian rail (`72px` ↔ `248px`), editable workspace name, `⌘K` Command Palette, `"New operation"` action sheet, and dedicated `< 1024px` mobile shell (single `56px` header, `3px` segmented progress strip, keyboard-aware 5-slot bottom bar with single `--lime` `+ New` center button, and full-height `"More"` sheet).
- `src/components/app/HomeDashboardView.tsx`: Real-state Home overview wired to `CoreExecutor.ledger`, `runLog` 14-day capsule bars (`CapsuleBarChart`), plan allowance meter (`SegmentedCapsuleMeter`), comparison breakdown (`HatchedAccountingBar`), and active tables.
- `src/components/app/DataExplorerView.tsx`: Virtualized Explorer with column profiling and `"Trace source"` modal wired to `traceDatasetRow()`.

## 5. Worker Execution & Engines

- `src/workers/coreWorker.ts` & `src/workers/coreExecutorBackend.ts`: Runs registered `OperationRegistry` jobs inside a dedicated Web Worker pool with immediate worker termination on cancel and direct-execution fallback when workers are unavailable.
- `src/engine/import/`, `src/engine/cleaning/`, `src/engine/reconciliation/`, and `src/engine/export/`: Pre-decompression ZIP/VBA guard, encoding fallback, pure ES2022 `pureExporters.ts` & `pureReconciliationReport.ts`, deterministic 7-step comparison with length-prefixed keys and strict accounting invariants, and styled formula-safe `.xlsx` workbooks.
