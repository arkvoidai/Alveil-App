# ALVEIL Data Model

## 1. Immutable Platform Primitives (`src/core/model/`)

1. **`ColumnStore` (`ColumnStore.ts`)**: Adaptive per-65,536-row chunk encoder selecting `Float64Array` + bitmasks (`float64`), bit-packed booleans (`bool`), `Uint32Array` dictionary codes (`dict-string`), or mixed arrays (`raw-array`), plus binary-searchable sparse `displayTextChunks` and `formulaChunks` sidecars.
   - **Measured Memory Benchmark (100,000 rows × 20 columns)**:
     - **`ColumnStore = 10.03 MB` vs `NaiveRowObjects (Record<string, unknown>[]) = 51.88 MB`** (>5.1× smaller footprint).
2. **`DatasetVersion` & `InMemoryVersionStore` (`DatasetVersion.ts`)**: Immutable snapshots identified by monotonic ULID (`id.ts`) + SHA-256 checksums (`hash.ts`). Operations never mutate existing versions in place; each committed operation emits a new `DatasetVersion`.
3. **`Lineage` (`Lineage.ts`)**: Compact per-version provenance encoding:
   - `root`: source `(filename, sheetName, headerRowIndex)` mapping `rowIndex -> sourceRowNumber`.
   - `identity`: O(1) 1:1 row mapping across pure column/cell operations (`trim`, `transform.compute`, `transform.sort`, etc.).
   - `mapped`: compact `Uint16Array` parent ref + `Uint32Array` parent row index for filtering, deduplication, and `combine.append` (`multi-parent-mapped`).
   - `reconciled`: dual `Uint32Array` left/right row indices (with `0xFFFFFFFF` sentinel for single-side records) used by `reconcile.match`, `combine.join`, and `transform.lookup`.
   - `composite`: contributes upstream multi-row indices for `transform.aggregate` and `combine.merge`.
4. **`ExactDecimal` (`decimal.ts`)**: Backed by `decimal.js` for exact base-10 arithmetic in reconciliation, `transform.aggregate`, `transform.filter`, `transform.sort`, and `transform.compute` (zero IEEE-754 summation drift).
5. **`OperationRun` & `Ledger` (`src/core/engine/Ledger.ts`)**: Append-only SHA-256 hash-chained records linking `inputVersionIds`, `outputVersionIds`, `configHash`, deterministic `parentRunId`, `prevHash`, and `hash`.
6. **`LocalRunMetadataEntry` (`src/core/engine/RunLogSummary.ts`)**: Metadata-only 30-day counter log (`alveil.runlog.v1`) stripping filenames, headers, keys, and cell values.

## 2. Repeatable Workflows Schema (`src/core/workflows/types.ts`)

- **`WorkflowDefinition` (Schema v2)**:
  - `inputSlots`: Named table contracts (`slotId`, `label`, expected columns with inferred types and `required` flags).
  - `steps`: Topologically ordered `WorkflowStep` nodes referencing either `input-slot` or upstream `step-output` ports, validated cleanly via `validateWorkflowDag()`.
  - `driftThresholds`: Configurable per-workflow alert bounds (`maxRowDeltaPercent`, `maxUnmatchedRatePercent`, `maxCategoryShiftPercent`, `alertOnSchemaChanges`).
  - Forward migration (`migrateWorkflow()`) automatically upgrades v1 workflow JSON definitions to v2.
- **`WorkflowRunRecord` & `DriftReport`**: Records run timestamps, step durations, input/output column deltas, category breakdowns, and drift alerts across consecutive runs.

## 3. Encrypted Persistence & `.alveil` Record Schema (`src/persistence/`)

- **`SavedProjectMeta` & `SavedWorkspacePayload` (`projectDb.ts` v2)**:
  - Losslessly serializes `ColumnChunkEncoding` (`float64`, `bool`, `dict-string`, `raw-array` with typed array -> `number[]` JSON transport plus sparse text fallback maps and sparse `displayTextChunks`/`formulaChunks`) alongside `Ledger`, `WorkflowDefinition[]`, `WorkflowRunRecord[]`, `validationRulesByDatasetId`, `qualitySnapshotsByDatasetKey`, `qualityWeightsByDatasetId`, `issues`, `rawInputFilesByDatasetId`, and UI/autosave settings.
  - Payload bytes are gzip-compressed (`compression.ts`) and optionally encrypted using `PBKDF2-SHA256` (`>= 650,000` iterations) + `AES-256-GCM` (`crypto.ts`).
- **`.alveil` Archive (`alveilArchive.ts`)**: ZIP container storing `manifest.json` (format version, encryption metadata, timestamps — zero spreadsheet cells) and `payload.bin`.

## 4. Batch 3 Schemas (`src/core/validation/`, `quality/`, `issues/`, `audit/`)

- **`ValidationProfile` (Schema v1) & `ValidationReport`**: Versioned JSON rule profiles (`required`, `unique`, `regex`, `numeric-range`, `text-length`, `allowed-values`, `date-range`, `cross-field`, `referential`, `expression`, `format-pack`) producing per-issue lineage records plus `passed`/`failed`/`report` dataset outputs.
- **`DatasetQualityScorecard` & `QualityProfileSnapshot`**: Column & dataset composite weights (`completeness`, `uniqueness`, `validity`, `consistency`) alongside snapshot distributions enabling run-over-run schema & value drift detection.
- **Unified `Issue`**: Single triage model unifying `validation`, `reconciliation`, and `cleaning` exceptions (`state: 'open' | 'reviewed' | 'flagged' | 'resolved' | 'ignored'`, `recordRef` lineage, editable `note`, and optional `IssueFixSpec` for previewed `CoreExecutor` remediation).
- **`AuditPackManifest` (Schema v1)**: Canonical verification manifest bundling raw input file SHA-256 digests, execution mode & full configs, deterministic `canonicalHash` outputs, `Ledger` chain, and artifact checksums.
