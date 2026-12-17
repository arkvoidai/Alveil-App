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

## Staged Workbench Releases

- **Available now**: Privacy-first Workbench Shell (`/app`), local Web Worker CSV/TSV/XLSX Import & 3-step Wizard, deterministic sample datasets, virtualized Data Explorer with off-thread column profiling, non-destructive Cleaning Workspace (`/app/clean`), configuration-only Cleaning Recipes (`/app/recipes`), and formula-injection-protected CSV/XLSX exports from Clean.
- **Arrives in later releases**: Schema Validation (`Validate`), Two-Sheet Key Reconciliation (`Reconcile`, `Merge`, `Results`), and full Reconciliation Audit Exports (`Export`).
