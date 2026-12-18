# ALVEIL Known Limitations

## Browser Memory & File Caps

- **In-memory architecture**: Because ALVEIL never uploads spreadsheets to a server, maximum table size is bounded by the user's browser tab heap. Recommended operating range is up to ~100,000 rows per table.
- **ZIP-bomb safety limits**: Before decompressing any `.xlsx` workbook, the central directory inspector rejects archives that declare more than **300 MB uncompressed**, more than **2,000 ZIP entries**, or compression ratios exceeding **100:1** on entries larger than 1 MB.

## Format & Macro Support

- **Supported extensions**: `.csv`, `.tsv`, and macro-free `.xlsx` (plus synthetic illustrative sample datasets).
- **Macro rejection**: `.xlsm` files and any `.xlsx` containing `xl/vbaProject.bin` are rejected immediately with no code execution.
- **Legacy binary `.xls`, `.ods`, and password-protected files**: Not supported in this release; export or save as `.xlsx` or `.csv` before importing.
- **Formula cells**: ALVEIL preserves both cached values (`cell.v` / `cell.w`) and formula text (`cell.f`), displaying a `"formula"` badge in the Explorer. Formulas are **never executed or recalculated** in the browser.
- **Merged cells**: Merged Excel ranges flatten to their top-left cell value and emit a `MERGED_CELLS_FLATTENED` notice during import.

## Matching & Export Guarantees (Intentional Boundaries)

- **No fuzzy matching or row-position fallback**: Compare aligns records solely on deterministic exact or explicitly normalised ID columns. Repeated keys appearing on both sides are classified as `Needs review` (`AMBIGUOUS`) and never auto-joined via many-to-many cartesian products.
- **No automatic currency/unit conversion**: Money columns warn `"Contains money values — currency/units are not converted"`; numeric tolerances compare parsed magnitudes only.

## Shipped Workbench Capabilities & Intentional Boundaries

- **Available now**: Privacy-first Workbench Shell (`/app`), local Web Worker CSV/TSV/XLSX Import & 3-step Wizard, deterministic sample datasets, virtualized Data Explorer with off-thread column profiling, non-destructive Cleaning (`/app/clean`), Validation & Data Quality Scorecard + Drift (`/app/check`), unified Issues Inbox with keyboard triage & previewed fixes (`/app/issues`), Combine & Merge (`/app/combine`), Transform (`/app/transform`), Repeatable DAG Workflows (`/app/workflows`), opt-in AES-256-GCM Encrypted Projects (`/app/projects`), Two-File Compare (`/app/compare`), Report Centre & Cryptographic Audit Pack export/verification (`/app/reports`, `/app/export`).
- **Intentional check boundaries**: All Format Packs perform local structural/checksum checks only (**Format check, not existence check**); no live SMTP/DNS/tax-authority lookups are performed. Audit Packs attest to deterministic reproducibility of inputs, configs, and hashes—never accounting accuracy or legal compliance.
