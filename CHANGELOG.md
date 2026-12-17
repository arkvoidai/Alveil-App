# ALVEIL Changelog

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
