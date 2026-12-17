# ALVEIL Changelog

## Release 06 — Business Data Operations Platform Core & ALVEIL OBSIDIAN App Shell

- **Pure Core Architecture (`src/core/`)**: Separated core data models (`ColumnStore`, immutable `DatasetVersion`, compact `Lineage`, monotonic ULIDs, `ExactDecimal`, SHA-256) and execution engine (`OperationRegistry` with `zod` validation, SHA-256 hash-chained `Ledger` with branching undo/redo, atomic `CoreExecutor`) from React/DOM/Zustand — statically enforced via `npm run check:core` (`tsconfig.core.json` + ESLint `no-restricted-imports`/`no-restricted-globals`).
- **Typed Operations & Web Worker Execution**: Migrated ingest (`ingest.file`), profiling (`profile.dataset`), all 17 cleaning steps (`prepare.*`), two-file reconciliation (`reconcile.match`), and workbook exports (`export.xlsx`, `export.csv`) onto registered operations backed by `coreWorker.ts`, while keeping `combine.merge`, `check.validate`, `connector.api`, and `connector.folder` honestly labeled as in build.
- **Lineage & Privacy-Strict Run Log**: Added `traceRow()` support in Explorer (`"Trace source"` modal showing physical source `(filename, sheetName, sourceRowNumber)` + version hops) and a metadata-only local activity log (`alveil.runlog.v1`) guaranteed to store zero filenames, headers, keys, or cell contents.
- **ALVEIL OBSIDIAN Theme (`/app`)**: Built dark Obsidian token layer (`[data-theme='obsidian']` in `tokens.css`) leaving light `/` and legal routes untouched; rebuilt desktop collapsible floating rail shell and mobile 56px top bar + 3px progress strip + keyboard-aware 5-slot bottom bar + full-height menu sheet.
- **Real-State Home Dashboard & Custom Charts**: Added `HomeDashboardView` wired live to Zustand, `Ledger`, `RunLogSummary`, and `plans.ts`, featuring custom SVG/CSS `CapsuleBarChart`, `SegmentedCapsuleMeter`, and `HatchedAccountingBar` components.

## Release 05 — Deterministic Compare, Results Inspector & Audit Excel Reports

- Built the deterministic Two-File Compare workspace at `/app/compare` (with `/app/reconcile` alias, `/app/results`, and `/app/export`), automatically reading derived cleaned datasets with original source row lineage (`rowOriginIndices`) when cleaning steps exist, or original imported tables otherwise.
- Added Guided mode word-based stepper (`Pick files`, `Match columns`, `Choose the ID`, `Choose what to compare`, `Review`, `Run` with slim `--lime` progress line) and Advanced mode single scrollable configuration with jump links and technical tooltips.
- Implemented interactive SVG Bezier column mapping (`FieldMappingStep`) supporting pointer drag, tap-to-pair, and keyboard `<Select>` dropdowns, deterministic confidence scoring (`High` / `Medium` / `Low`, never auto-accepting `Low`), explicit unmapped column tracking, all-OFF key normalisation toggles (`IdConfigStep` with live 8-row preview and leading-zero warning), and per-column comparison rules with explicit absolute/relative tolerances and currency non-conversion notices (`CompareRulesStep`).
- Added the 7-step deterministic reconciliation engine (`src/engine/reconciliation/`) running in `src/workers/reconcileWorker.ts` with strict accounting invariants (`sum(dispositions) === inputRowCount`), collision-safe length-prefixed composite keys, refusal of many-to-many `AMBIGUOUS` joins, and clean worker-termination cancellation leaving prior runs intact.
- Built `ResultsDashboardView` featuring 7 hatched `CountUp` outcome tiles, dual File A/File B stacked accounting bars, denominator-explicit rate statement, `@tanstack/react-virtual` results grid, responsive `ResultInspector` drawer/sheet with character-level diff highlights and local-only `Reviewed`/`Flagged`/note annotations, and `ExportReportDialog` exporting up to 10 styled, frozen-header `.xlsx` sheets (with leading-zero `@` text formatting and formula neutralization) or custom delimiter/encoding CSV differences.

## Release 04 — Non-Destructive Cleaning Workspace, Recipes & Safe Exports

- Added the non-destructive Cleaning workspace at `/app/clean` powered by `src/engine/cleaning/` (`operations.ts`, `pipeline.ts`, `safeRegex.ts`) and `src/workers/cleaningWorker.ts`. Original imported datasets remain immutable; Undo, Redo, and timeline time-travel jump through derived pipeline snapshots in a background worker while preserving original row lineage.
- Implemented all 17 explicit operations with debounced worker preview and 50-row before/after diffs (with citron highlight markers on changed character spans): Text (`trim`, `collapse-whitespace`, `change-case`, `unicode-normalize`, `remove-characters`, `find-replace`), Empty values (`normalize-placeholders`, `remove-blank-rows`, confirmed `remove-empty-columns`), Duplicates (group inspector with `keep-first`, `keep-last`, or manual selection, moving removed rows to a dedicated `"Removed rows"` tray), Numbers (regional separators, currency stripping, ambiguous/unparseable preservation), Dates (candidate format scanner, explicit source & target formats, strict ambiguity flagging), Columns (`rename`, drag-and-drop + keyboard `reorder`, `remove`, declarative `derived-column` rules without `eval`), and explicit `confirm-type`.
- Built Guided-mode heuristic `"Suggested fixes"`, desktop 3-pane workspace, tablet tabs, and a mobile multi-stage bottom `Sheet` flow, plus toast notifications with inline `"Undo"`.
- Added configuration-only Cleaning Recipes (`/app/recipes`) persisted to `localStorage` (`alveil.cleaning-recipes.v1`) with strict rejection of spreadsheet data keys, JSON import/export, rename/delete, and interactive column-name+type mapping before execution.
- Added CSV (delimiter & encoding options) and 3-sheet XLSX (`Cleaned Data`, `Transformation History`, `Rows Requiring Review`) export from Clean with automatic spreadsheet formula-injection neutralization.

## Release 03 — Workbench Shell, Local Import & Data Explorer

- Built the in-app Workbench shell (`/app`) featuring a spring-collapsible desktop rail (`248px` ↔ `64px`), inline-editable workspace name, live 5-stage mono pipeline indicator (`IMPORT / UNDERSTAND / PREPARE / RECONCILE / EXPORT`), `"In-memory only. Closing this tab clears your data."` privacy badge, `Guided`/`Advanced` segmented toggle, `Cmd/Ctrl+K` fuzzy command palette, mobile bottom glass tab bar with `"More"` sheet, and destructive clear-workspace confirmation modal.
- Implemented off-thread file inspection and parsing inside dedicated Web Workers (`src/workers/importWorker.ts`, `src/workers/profileWorker.ts`) with immediate worker termination on cancel.
- Added pre-decompression ZIP Central Directory inspection (`src/engine/import/zipGuard.ts`) blocking zip bombs (`> 300 MB`, `> 2,000` entries, extreme ratios) and rejecting `.xlsm` / `xl/vbaProject.bin` macros.
- Built CSV/TSV streaming parser via `papaparse` (`dynamicTyping: false` to preserve leading zeros, delimiter auto-detection across `,`, `;`, `\t`, `|`, and UTF-8 -> Windows-1252 encoding fallback) and XLSX parser via SheetJS CE `0.20.3` preserving cached values, display formatting, and unexecuted formula strings.
- Built the 3-step Import Wizard (sheet multi-select & delimiter/encoding overrides, click-to-set header row preview, and editable duplicate/empty header resolution) plus deterministic ~300-row sample datasets (`invoices_sample.xlsx-like`, `bank_export_sample.csv-like`).
- Built the virtualized Data Explorer powered by `@tanstack/react-virtual` (sticky headers and row numbers, column resize handles, keyboard navigation, copy cell/row, search & quality filters, hatched empty markers, `"formula"` badges, and worker-computed Column Profile drawer/sheet).

## Release 02 — Editorial Landing Experience

- Implemented the full `/` landing page built around "The Veil" visual identity (`VeilStage`, sticky workflow sequence, features bento grid, deterministic 10×10 live reconciliation demo, use-case carousel, local privacy explainer, pricing matrix, and FAQ).

## Release 01 — Design System & Core Foundations

- Established `tokens.css` (ALVEIL Paper design tokens), `typography.css`, `motion.ts`, 20+ accessible UI primitives, domain contracts (`src/engine/types.ts`), optional Supabase recipe/waitlist schema, and documentation routes.
