# ALVEIL Web Workers

All spreadsheet parsing, type inference, zip-bomb & macro screening, column profiling, and future transformations/reconciliation run off the main UI thread inside dedicated browser Web Workers.

## Privacy Guarantee

Workers run strictly in local browser memory with zero network calls. Uploaded files are transferred via `ArrayBuffer` references and discarded once parsed into columnar workspace arrays.

## Active Workers & Modules

- `src/workers/messages.ts` — Typed message unions (`ImportWorkerRequest` / `ImportWorkerResponse`, `ProfileWorkerRequest` / `ProfileWorkerResponse`).
- `src/workers/importWorker.ts` — Handles `inspect-file`, `reparse-csv`, `finalize-import`, and `release-file`. Keeps inspected buffers temporarily per `fileId` so header selection and CSV delimiter/encoding overrides execute immediately without re-reading disk files.
- `src/workers/profileWorker.ts` — Runs `profile-column` over columnar storage (`ColumnStorage`) to compute distinct counts, duplicates, top values, min/max, mixed-type breakdown, leading zeros, and date format candidates.
- `src/workers/workerManager.ts` — Correlates `requestId` promises, streams progress events, and cancels in-flight imports cleanly by terminating the active worker (`cancelImport`), leaving workspace state untouched.

## Reserved Core Contract (`src/engine/types.ts`)

Cleaning, validation, reconciliation, and export workers (`apply-transformation`, `run-validation`, `run-reconciliation`, `build-export`) share the strongly typed `ColumnId` and `WorkerRequest`/`WorkerResponse` contracts defined in `src/engine/types.ts` and land in upcoming releases.
