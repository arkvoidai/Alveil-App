# ALVEIL Data Model

## 1. Immutable Platform Primitives (`src/core/model/`)

1. **`ColumnStore` (`ColumnStore.ts`)**: Dictionary-encoded & typed columnar memory layout (`ColumnBlock`, `DatasetVersion`).
   - **Measured Memory Benchmark (100,000 rows × 20 columns)**:
     - **`ColumnStore = 10.03 MB` vs `NaiveRowObjects (Record<string, unknown>[]) = 51.88 MB`** (>5.1× smaller footprint).
2. **`DatasetVersion` & `InMemoryVersionStore` (`DatasetVersion.ts`)**: Immutable snapshots identified by monotonic ULID (`id.ts`) + SHA-256 checksums (`hash.ts`). Operations never mutate existing versions in place; each committed operation emits a new `DatasetVersion`.
3. **`Lineage` (`Lineage.ts`)**: Compact per-version provenance encoding:
   - `root`: source `(filename, sheetName, headerRowIndex)` mapping `rowIndex -> sourceRowNumber`.
   - `identity`: O(1) 1:1 row mapping across pure column/cell operations (`trim`, `standardize-number`, etc.).
   - `mapped`: compact `Uint16Array` parent ref + `Uint32Array` parent row index for row-filtering operations (`remove-blank-rows`, `deduplicate`).
   - `reconciled`: dual `Uint32Array` left/right row indices (with `0xFFFFFFFF` sentinel for single-side records).
   - `traceRow(versionId, rowIndex)`: Walks intermediate versions back to original `(filename, sheetName, sourceRowNumber)` origins.
4. **`ExactDecimal` (`decimal.ts`)**: Backed by `decimal.js` for exact base-10 arithmetic, tolerance checks, and comparison sorting without IEEE-754 float drift.
5. **`OperationRun` & `Ledger` (`src/core/engine/Ledger.ts`)**: Append-only SHA-256 hash-chained records linking `inputVersionIds`, `outputVersionIds`, `configHash`, deterministic `parentRunId`, `prevHash`, and `hash`.
6. **`LocalRunMetadataEntry` (`src/core/engine/RunLogSummary.ts`)**: Metadata-only 30-day counter log (`runId`, `operationId`, `title`, `timestamp`, `durationMs`, `inputRows`, `outputRows`) stored in `alveil.runlog.v1`. Filenames, column names, keys, and cell values are explicitly stripped.

## 2. UI & Domain Bridges (`src/engine/`)

- `ColumnarDataset` (`src/engine/import/types.ts`): Bridged to/from `DatasetVersion` via `VersionBridge.ts` for virtualized Explorer, Clean, and Compare grids.
- `CleaningTransformation` (`src/engine/cleaning/types.ts`): Per-step transforms mapped 1:1 to registered `prepare.*` operations, committing immutable `DatasetVersion`s & `OperationRun`s.
- `ReconciliationConfig` & `ReconciliationRun` (`src/engine/reconciliation/types.ts`): Deterministic comparison configuration & results bridged via `'reconcile.match'`, producing 7 category `DatasetVersion`s plus audit workbook artifacts via `'export.xlsx'` / `'export.csv'`.
