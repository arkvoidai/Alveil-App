# ALVEIL Security Architecture

## 1. Local Execution Boundary & Network Isolation

- All data ingestion, profiling, cleaning, validation (`validate.rules`), quality scoring, issue triage, workflow execution, report rendering, and Audit Pack cryptographic verification execute inside the browser tab and dedicated Web Workers (`importWorker`, `profileWorker`, `cleaningWorker`, `reconcileWorker`, `coreWorker`, `reportWorker`).
- `src/core/**` is statically enforced DOM-free ES2022 (`npm run check:core`) with zero network, DOM, React, or storage access.
- Production Content Security Policy (`vercel.json`) restricts `script-src` to `'self'`, `worker-src` to `'self' blob:`, `frame-ancestors` to `'none'`, and disables microphone, camera, and geolocation access.

## 2. File Parsing, Formula & Regex Protections

- **ZIP-bomb & VBA macro rejection (`zipGuard.ts`, `xlsxParser.ts`)**: Rejects `.xlsm` extensions and any `.xlsx` archive containing `xl/vbaProject.bin`, >300 MB declared uncompressed size, >2,000 entries, or >100:1 compression ratio on >1 MB entries before decompression.
- **No formula evaluation**: Spreadsheet formulas are preserved as inert text strings for display and never evaluated.
- **CSV / Excel formula-injection neutralization**: Every exported cell starting with `=`, `+`, `-`, `@`, tab, or CR in CSV and XLSX outputs is escaped with a leading apostrophe (`'`).
- **Safe Pratt AST expressions & bounded regex (`safeRegex.ts`, `transformComputeOp.ts`)**: Custom formulas use a pure Pratt expression parser (zero `eval`/`Function`), and validation/cleaning regexes reject unsafe catastrophic backtracking patterns.
- **Strict format check disclaimer**: Format packs (`email`, `url`, `iso-date`, `phone` via `libphonenumber-js/min` MIT, `iban` mod-97, `gstin` mod-36 checksum, `pan`, `eu-vat`) verify structural syntax and checksums locally only (**"Format check, not existence check"**) and never perform DNS, SMTP, carrier, or tax-authority network lookups.

## 3. Encrypted Local Persistence & Hash-Chained Ledger

- **Opt-in Project Encryption (`crypto.ts`)**: Protected IndexedDB saves and `.alveil` archives derive encryption keys via `PBKDF2-SHA256` (`>= 650,000` iterations, random 16-byte salt) and encrypt payloads with `AES-256-GCM` (random 12-byte IV).
- **Tamper-evident Operation Ledger (`Ledger.ts`)**: Every committed operation is appended to a SHA-256 hash chain linking `prevHash`, `configHash`, `inputVersionIds`, and `outputVersionIds`.

## 4. Audit Pack Cryptographic Verification & Exact Archive Manifest

**Export audit pack** bundles five deterministic artifacts into a ZIP archive (`fflate`):

- `manifest.json` — Software/engine versions, timestamps, exact workflow DAG / validation / reconciliation configs, SHA-256 digests of raw original input file bytes, `canonicalHash` & `contentHash` of every output `DatasetVersion`, serialized hash-chained `Ledger` + `ledgerChainHead`, and SHA-256 digests (`artifactChecksums`) of every report artifact.
- `report.xlsx` — Multi-sheet workbook with frozen headers, text preservation, formula neutralization, and `"How this was made"` metadata sheet.
- `summary.pdf` — Single-page A4 PDF generated via `pdf-lib` + embedded `DejaVuSans` subset fonts.
- `issues.csv` — Formula-neutralized issue log (`validation`, `reconciliation`, `cleaning`) with row lineage.
- `review-notes.csv` — Reviewer triage states (`open`, `reviewed`, `flagged`, `resolved`, `ignored`) and audit notes.

### Local Verification (`verifyAuditPackArchive`)

When a user supplies an audit pack `.zip` alongside the original input file(s), **Verify an audit pack** performs four local checks without network calls:

1. **Manifest & Artifacts**: Verifies `manifest.json` schema and compares SHA-256 hashes of `report.xlsx`, `summary.pdf`, `issues.csv`, and `review-notes.csv` against `manifest.artifactChecksums`.
2. **Ledger Chain Integrity**: Restores `manifest.ledger`, recomputes the SHA-256 chain from genesis, and confirms `ledgerChainHead`.
3. **Raw Input File Bytes**: Computes SHA-256 on each supplied source file's exact bytes and compares against `manifest.inputFiles[].sha256`.
4. **Deterministic Local Re-Execution**: Re-parses supplied inputs using recorded parse parameters, re-runs the manifest workflow/validation/reconciliation configuration locally via `CoreExecutor`, computes `computeCanonicalDatasetHash()` per output slot, and reports `PASS` or `FAIL` per hash with an element-level explanation.

> ALVEIL audit packs attest strictly to what inputs, configurations, and operations were executed locally and whether the outputs are cryptographically reproducible. They never claim accounting accuracy or legal compliance.
