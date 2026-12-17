# ALVEIL Data Model

## 1. Design Principles

1. **Immutable Column IDs**: Columns are identified everywhere by branded `ColumnId` strings (e.g. `ds-...-col-0`), never by header label. Renaming or disambiguating duplicate headers never overwrites column storage.
2. **Columnar Storage for Virtualized Grids**: Imported tables store values in `ColumnarDataset` (`columnsById[colId].raw`, `.displayText`, `.formula`) instead of an array of wide objects. Scrolling 100,000 rows through `@tanstack/react-virtual` touches only visible slice offsets.
3. **Raw Fidelity + Preserved Display Text**:
   - CSV cells are parsed with `dynamicTyping: false` so leading-zero identifiers (`"00417"`, `"00082"`) remain exact strings.
   - XLSX cells preserve `raw` (`cell.v`), optional formatted `displayText` (`cell.w`), and optional `formula` (`=${cell.f}`) without ever evaluating formulas.
4. **In-Memory Only**: Loaded `ColumnarDataset` records and computed `ColumnProfile` objects live exclusively inside the Zustand store (`src/store/workbenchStore.ts`) in browser RAM and are wiped on tab close or via `"Clear workspace"`. Only UI preferences (`uiMode`, `railCollapsed`) are persisted to `localStorage`.

## 2. Primary Interfaces

- `Dataset` (`src/engine/types.ts`): Source metadata (`id`, `sourceFilename`, `format`, `sheetName`, `columns`, `rowCount`, `warnings`, `provenance`).
- `ColumnarDataset` (`src/engine/import/types.ts`): `{ meta: Dataset, columnsById: Record<ColumnId, ColumnStorage>, columnOrder: ColumnId[], rowCount: number }`.
- `ColumnStorage`: `{ columnId: ColumnId, raw: Cell[], displayText?: (string | undefined)[], formula?: (string | undefined)[] }`.
- `ColumnProfile`: Worker-computed summary (`inferredType`, `confidence`, `nullCount`, `distinctCount`, `duplicateCount`, `topValues`, `minValue`, `maxValue`, `mixedTypes`, `detectedTypesBreakdown`, `hasLeadingZeros`, `possibleDateFormats`, `formulaCount`).
- `CleaningTransformation` (`src/engine/cleaning/types.ts`): `{ id, operationType, targetColumnIds, config, createdAt, status, stats, summary }` stored alongside an integer `pointer` per dataset so Undo/Redo/time-travel recomputes non-destructively from `originalDataset`.
- `DerivedDatasetResult`: Derived `ColumnarDataset`, `rowOriginIndices` (mapping each derived row back to its 0-based original row index), `removedRows` (`RemovedRowRecord[]` holding rows moved cleanly out of the active table by blank-row or deduplication steps), `rowsRequiringReview` (unparseable/ambiguous values preserved as text), and cell diff keys (`changedCellKeys`, `lastAppliedCellKeys`).
- `CleaningRecipe`: Versioned configuration-only workflow template (`sourceColumns: { displayName, type }[]` and portable `steps`) persisted locally without any cell or row values.
