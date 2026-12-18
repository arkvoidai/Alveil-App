# ALVEIL Privacy Architecture

ALVEIL is engineered so your spreadsheets, financial records, and audit outputs never leave your device unless you intentionally export and share a file yourself.

## 1. Browser-Local Processing & Zero Upload

- CSV, TSV, and macro-free XLSX parsing, type inference, cleaning, validation (`validate.rules`), data quality scoring, issue triage, reconciliation (`reconcile.match`), reporting, and Audit Pack assembly/verification run strictly inside your browser tab and local Web Workers.
- No ALVEIL server endpoint accepts or stores raw uploaded spreadsheets, cell values, reconciliation results, validation failures, or audit pack archives.

## 2. Transient Memory vs. Opt-In Local Persistence

- **Default mode (Autosave OFF):** Loaded datasets, column profiles, validation runs, and ledger history live strictly in browser RAM and clear when you close or refresh the tab.
- **Opt-in Project Save:** If you explicitly save a workspace project or enable opt-in autosave, snapshots are stored locally in your browser's IndexedDB (`projectDb.ts`) with optional client-side `PBKDF2-SHA256` + `AES-256-GCM` passphrase encryption.
- **Metadata-only run log (`alveil.runlog.v1`):** Stores operation IDs, timestamps, durations, and row counts only (`sanitizeRunLogEntry()` strips filenames, headers, keys, and cell values).

## 3. Exact Contents of an Exported Audit Pack (`.zip`)

When you click **Export audit pack** in the Report Centre, ALVEIL generates a `.zip` archive locally in browser memory. **Share an audit pack only with recipients authorized to inspect the underlying data.** Because an audit pack is built to prove reproducibility for reviewers and auditors, it contains:

1. **`manifest.json`**:
   - Engine and app version identifiers, creation timestamp (UTC), workspace name, and reproducibility notice (stating no claim of accounting accuracy or legal compliance).
   - Full workflow DAG definition (`workflowDefinition`), validation rules & profile config (`validationConfig`), and reconciliation configuration (`reconciliationConfig`) that were executed.
   - Input file specifications (`filename`, format, byte size, parse settings, and `SHA-256` digest of each raw input file's bytes).
   - Output dataset summaries (slot, label, row/column counts, `contentHash`, and deterministic `canonicalHash`).
   - Full `Ledger` operation history, per-entry hashes, and `ledgerChainHead`.
   - `artifactChecksums` (`SHA-256` of `report.xlsx`, `summary.pdf`, `issues.csv`, and `review-notes.csv`).
2. **`report.xlsx`**: Formatted multi-sheet Excel workbook matching the selected report template (summary/scorecard, differences or validation failures, lineage/drift tabs, and a **"How this was made"** audit metadata tab), with leading zeros preserved as text, headers frozen, and leading formula characters (`=`, `+`, `-`, `@`) neutralized.
3. **`summary.pdf`**: Single-page Unicode A4 PDF summary containing run KPIs, segmented outcome bar, rule/workflow configuration summary, cryptographic hashes, and the reproducibility disclaimer.
4. **`issues.csv`**: Formula-safe CSV export of every validation, reconciliation, and cleaning issue in the workspace alongside source row references, rule reasons, severity, triage state, and timestamps.
5. **`review-notes.csv`**: Formula-safe CSV export of reviewer notes and non-open triage decisions (`reviewed`, `flagged`, `resolved`, `ignored`) authored in the Issues Inbox or Compare Inspector.

## 4. What Optional Account Metadata Touches Backend Services

- Waitlist submissions store email address, workflow role, and timestamp.
- Optional signed-in accounts store account email and configuration-only saved step templates/profiles, validated client-side to block row-level arrays or cell values.
