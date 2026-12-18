import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { CoreExecutor } from '../engine/Executor';
import { Ledger, type SerializedLedger } from '../engine/Ledger';
import type { OperationRegistry } from '../engine/OperationRegistry';
import type { DatasetVersion } from '../model/DatasetVersion';
import { Sha256Hasher, sha256Bytes } from '../model/hash';
import type { IdGenerator } from '../model/id';
import { runWorkflow } from '../workflows/runner';
import type { WorkflowDefinition } from '../workflows/types';
import type { Issue } from '../issues/types';

export const AUDIT_PACK_STATEMENT =
  'This audit pack records what input files, configurations, and operations were executed locally inside ALVEIL and provides cryptographic hashes so the results can be reproduced. It does not assert accounting accuracy or legal compliance.' as const;

export interface AuditPackInputParseConfig {
  readonly headerRowIndex: number;
  readonly sheetName: string | null;
  readonly delimiter?: string;
  readonly encoding?: string;
  readonly columnNames: readonly string[];
}

export interface AuditPackInputFileSpec {
  readonly slotId: string;
  readonly datasetId: string;
  readonly filename: string;
  readonly format: 'csv' | 'tsv' | 'xlsx';
  readonly byteSize: number;
  readonly sha256: string;
  readonly parseConfig: AuditPackInputParseConfig;
}

export interface AuditPackOutputSpec {
  readonly slot: string;
  readonly label: string;
  readonly versionId: string;
  readonly rowCount: number;
  readonly columnCount: number;
  readonly contentHash: string;
  readonly canonicalHash: string;
}

export type AuditPackExecutionMode = 'workflow' | 'validation' | 'reconciliation' | 'dataset';

export interface AuditPackManifest {
  readonly schemaVersion: 1;
  readonly engineVersion: string;
  readonly alveilAppVersion: string;
  readonly createdAtIso: string;
  readonly statement: string;
  readonly workspaceName: string;
  readonly executionMode: AuditPackExecutionMode;
  readonly workflowDefinition: WorkflowDefinition | null;
  readonly validationConfig: Readonly<Record<string, unknown>> | null;
  readonly reconciliationConfig: Readonly<Record<string, unknown>> | null;
  readonly inputFiles: readonly AuditPackInputFileSpec[];
  readonly outputs: readonly AuditPackOutputSpec[];
  readonly ledgerChainHead: string;
  readonly ledgerEntryCount: number;
  readonly ledger: SerializedLedger;
  readonly artifactChecksums: Readonly<Record<string, string>>;
}

export interface VerificationCheckItem {
  readonly id: string;
  readonly category: 'manifest' | 'artifact' | 'input' | 'ledger' | 'recompute-output';
  readonly elementName: string;
  readonly status: 'PASS' | 'FAIL';
  readonly expectedHash?: string;
  readonly actualHash?: string;
  readonly explanation: string;
}

export interface AuditPackVerificationReport {
  readonly overallStatus: 'PASS' | 'FAIL';
  readonly verifiedAtIso: string;
  readonly manifestSummary: {
    readonly workspaceName: string;
    readonly engineVersion: string;
    readonly executionMode: AuditPackExecutionMode;
    readonly createdAtIso: string;
    readonly statement: string;
  } | null;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly checks: readonly VerificationCheckItem[];
}

function neutralizeFormulaCell(val: string): string {
  if (val.length === 0) return val;
  return /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
}

function csvEscape(val: string): string {
  const safe = neutralizeFormulaCell(val);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function encodeCsvRows(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map((c) => csvEscape(c)).join(',')).join('\r\n');
}

export function buildIssuesCsvString(issues: readonly Issue[]): string {
  const header = [
    'Issue ID',
    'Source',
    'Run ID',
    'Severity',
    'State',
    'Rule ID',
    'Rule Label',
    'Source File',
    'Source Row #',
    'Secondary File',
    'Secondary Row #',
    'Column',
    'Left / Original Value',
    'Right / Compare Value',
    'Reason',
    'Suggested Action',
    'Updated At (UTC)',
  ];
  const rows: string[][] = [header];
  for (const iss of issues) {
    rows.push([
      iss.id,
      iss.source,
      iss.sourceRunId,
      iss.severity,
      iss.state,
      iss.ruleId,
      iss.ruleLabel,
      iss.recordRef.sourceFilename,
      String(iss.recordRef.sourceRowNumber),
      iss.recordRef.secondaryFilename ?? '',
      iss.recordRef.secondaryRowNumber !== undefined ? String(iss.recordRef.secondaryRowNumber) : '',
      iss.recordRef.columnName,
      iss.leftValue ?? '',
      iss.rightValue ?? '',
      iss.reason,
      iss.suggestedAction,
      new Date(iss.updatedAt).toISOString(),
    ]);
  }
  return encodeCsvRows(rows);
}

export function buildReviewNotesCsvString(issues: readonly Issue[]): string {
  const header = [
    'Issue ID',
    'Source',
    'Rule Label',
    'Column',
    'Source Row #',
    'State',
    'Review Note',
    'Updated At (UTC)',
  ];
  const rows: string[][] = [header];
  for (const iss of issues) {
    if (iss.state === 'open' && iss.note.trim().length === 0) continue;
    rows.push([
      iss.id,
      iss.source,
      iss.ruleLabel,
      iss.recordRef.columnName,
      String(iss.recordRef.sourceRowNumber),
      iss.state,
      iss.note,
      new Date(iss.updatedAt).toISOString(),
    ]);
  }
  return encodeCsvRows(rows);
}

/**
 * Deterministic SHA-256 over schema display names + types + positions and every cell value,
 * independent of ephemeral runtime IDs so re-execution across Worker / Node produces the exact hash.
 */
export function computeCanonicalDatasetHash(version: DatasetVersion): string {
  const hasher = new Sha256Hasher();
  hasher.updateString(`canonical-ds:v1:${version.schema.length}:${version.rowCount}\n`);
  for (const col of version.schema) {
    hasher.updateString(
      `${col.displayName}|${col.inferredType}|${col.confirmedType ?? ''}|${col.position}\n`,
    );
  }
  for (let r = 0; r < version.rowCount; r += 1) {
    for (let c = 0; c < version.schema.length; c += 1) {
      const col = version.schema[c]!;
      const cell = version.getCell(col.id, r);
      if (cell === null || cell === undefined) {
        hasher.updateString('\x00');
      } else if (typeof cell === 'number') {
        hasher.updateString(`n:${Object.is(cell, -0) ? '0' : String(cell)}\x01`);
      } else if (typeof cell === 'boolean') {
        hasher.updateString(`b:${cell ? '1' : '0'}\x01`);
      } else {
        hasher.updateString(`s:${cell.length}:${cell}\x01`);
      }
    }
    hasher.updateString('\n');
  }
  return hasher.digestHex();
}

export function createAuditPackArchive(params: {
  engineVersion?: string;
  alveilAppVersion?: string;
  workspaceName: string;
  executionMode: AuditPackExecutionMode;
  workflowDefinition: WorkflowDefinition | null;
  validationConfig: Readonly<Record<string, unknown>> | null;
  reconciliationConfig: Readonly<Record<string, unknown>> | null;
  inputFiles: readonly AuditPackInputFileSpec[];
  outputVersions: readonly { slot: string; version: DatasetVersion }[];
  ledger: Ledger;
  issues: readonly Issue[];
  reportXlsxBytes: Uint8Array;
  summaryPdfBytes: Uint8Array;
  createdAtIso?: string;
}): {
  zipBytes: Uint8Array;
  manifest: AuditPackManifest;
} {
  const issuesCsvBytes = strToU8(buildIssuesCsvString(params.issues));
  const reviewNotesCsvBytes = strToU8(buildReviewNotesCsvString(params.issues));

  const artifactChecksums: Record<string, string> = {
    'report.xlsx': sha256Bytes(params.reportXlsxBytes),
    'summary.pdf': sha256Bytes(params.summaryPdfBytes),
    'issues.csv': sha256Bytes(issuesCsvBytes),
    'review-notes.csv': sha256Bytes(reviewNotesCsvBytes),
  };

  const outputs: AuditPackOutputSpec[] = params.outputVersions.map(({ slot, version }) => ({
    slot,
    label: version.label,
    versionId: version.id,
    rowCount: version.rowCount,
    columnCount: version.schema.length,
    contentHash: version.getContentHash(),
    canonicalHash: computeCanonicalDatasetHash(version),
  }));

  const serializedLedger = params.ledger.exportJson();
  const verification = params.ledger.verifyChain();

  const manifest: AuditPackManifest = {
    schemaVersion: 1,
    engineVersion: params.engineVersion ?? '1.0.0',
    alveilAppVersion: params.alveilAppVersion ?? '0.3.0',
    createdAtIso: params.createdAtIso ?? new Date().toISOString(),
    statement: AUDIT_PACK_STATEMENT,
    workspaceName: params.workspaceName,
    executionMode: params.executionMode,
    workflowDefinition: params.workflowDefinition,
    validationConfig: params.validationConfig,
    reconciliationConfig: params.reconciliationConfig,
    inputFiles: params.inputFiles,
    outputs,
    ledgerChainHead: params.ledger.getChainHead(),
    ledgerEntryCount: serializedLedger.entries.length,
    ledger: serializedLedger,
    artifactChecksums,
  };

  if (!verification.valid) {
    throw new Error('Cannot export audit pack because the in-memory ledger hash chain is inconsistent.');
  }

  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  const zipBytes = zipSync(
    {
      'manifest.json': manifestBytes,
      'report.xlsx': params.reportXlsxBytes,
      'summary.pdf': params.summaryPdfBytes,
      'issues.csv': issuesCsvBytes,
      'review-notes.csv': reviewNotesCsvBytes,
    },
    { level: 6 },
  );

  return { zipBytes, manifest };
}

function makeDeterministicIdGen(seedMs = 1_700_000_000_000): IdGenerator {
  let seq = 0;
  return {
    now: () => seedMs + seq,
    next: (prefix?: string) => {
      seq += 1;
      const body = `${seedMs.toString(36)}${String(seq).padStart(6, '0')}`;
      return prefix ? `${prefix}_${body}` : body;
    },
  };
}

export type AuditPackInputParser = (
  spec: AuditPackInputFileSpec,
  rawBytes: Uint8Array,
) => Promise<DatasetVersion> | DatasetVersion;

export async function verifyAuditPackArchive(params: {
  packZipBytes: Uint8Array;
  suppliedFiles: readonly { filename: string; bytes: Uint8Array }[];
  registry: OperationRegistry;
  parseInputFile: AuditPackInputParser;
}): Promise<AuditPackVerificationReport> {
  const checks: VerificationCheckItem[] = [];
  const verifiedAtIso = new Date().toISOString();

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(params.packZipBytes);
  } catch (err) {
    checks.push({
      id: 'chk-zip',
      category: 'manifest',
      elementName: 'audit-pack.zip',
      status: 'FAIL',
      explanation: `Could not unzip audit pack archive: ${err instanceof Error ? err.message : String(err)}`,
    });
    return {
      overallStatus: 'FAIL',
      verifiedAtIso,
      manifestSummary: null,
      passedCount: 0,
      failedCount: 1,
      checks,
    };
  }

  const manifestBytes = unzipped['manifest.json'];
  if (!manifestBytes) {
    checks.push({
      id: 'chk-manifest',
      category: 'manifest',
      elementName: 'manifest.json',
      status: 'FAIL',
      explanation: 'manifest.json is missing from the audit pack archive.',
    });
    return {
      overallStatus: 'FAIL',
      verifiedAtIso,
      manifestSummary: null,
      passedCount: 0,
      failedCount: 1,
      checks,
    };
  }

  let manifest: AuditPackManifest;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes)) as AuditPackManifest;
    if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.inputFiles)) {
      throw new Error('Unexpected manifest schemaVersion or missing inputFiles.');
    }
    checks.push({
      id: 'chk-manifest',
      category: 'manifest',
      elementName: 'manifest.json',
      status: 'PASS',
      explanation: `Manifest schema v${manifest.schemaVersion} parsed (${manifest.engineVersion}).`,
    });
  } catch (err) {
    checks.push({
      id: 'chk-manifest',
      category: 'manifest',
      elementName: 'manifest.json',
      status: 'FAIL',
      explanation: `Malformed manifest.json: ${err instanceof Error ? err.message : String(err)}`,
    });
    return {
      overallStatus: 'FAIL',
      verifiedAtIso,
      manifestSummary: null,
      passedCount: 0,
      failedCount: 1,
      checks,
    };
  }

  // 1. Verify bundled artifacts against manifest.artifactChecksums
  for (const [artName, expectedHash] of Object.entries(manifest.artifactChecksums ?? {})) {
    const fileBytes = unzipped[artName];
    if (!fileBytes) {
      checks.push({
        id: `chk-art-${artName}`,
        category: 'artifact',
        elementName: artName,
        status: 'FAIL',
        expectedHash,
        explanation: `Bundled artifact "${artName}" is missing from the zip archive.`,
      });
      continue;
    }
    const actualHash = sha256Bytes(fileBytes);
    if (actualHash === expectedHash) {
      checks.push({
        id: `chk-art-${artName}`,
        category: 'artifact',
        elementName: artName,
        status: 'PASS',
        expectedHash,
        actualHash,
        explanation: `Artifact SHA-256 matches manifest (${actualHash.slice(0, 12)}...).`,
      });
    } else {
      checks.push({
        id: `chk-art-${artName}`,
        category: 'artifact',
        elementName: artName,
        status: 'FAIL',
        expectedHash,
        actualHash,
        explanation: `Artifact "${artName}" was altered after export (hash mismatch).`,
      });
    }
  }

  // 2. Verify ledger chain integrity
  try {
    const restoredLedger = Ledger.fromJson(manifest.ledger);
    const actualHead = restoredLedger.getChainHead();
    if (actualHead !== manifest.ledgerChainHead) {
      checks.push({
        id: 'chk-ledger',
        category: 'ledger',
        elementName: 'Ledger hash chain',
        status: 'FAIL',
        expectedHash: manifest.ledgerChainHead,
        actualHash: actualHead,
        explanation: 'Manifest ledgerChainHead does not match the restored ledger tail hash.',
      });
    } else {
      checks.push({
        id: 'chk-ledger',
        category: 'ledger',
        elementName: 'Ledger hash chain',
        status: 'PASS',
        expectedHash: manifest.ledgerChainHead,
        actualHash: actualHead,
        explanation: `Verified ${manifest.ledgerEntryCount} chained ledger entries cleanly.`,
      });
    }
  } catch (err) {
    checks.push({
      id: 'chk-ledger',
      category: 'ledger',
      elementName: 'Ledger hash chain',
      status: 'FAIL',
      expectedHash: manifest.ledgerChainHead,
      explanation: `Ledger chain integrity check failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 3. Verify original input file bytes
  const suppliedByName = new Map<string, Uint8Array>();
  for (const sf of params.suppliedFiles) {
    suppliedByName.set(sf.filename, sf.bytes);
    suppliedByName.set(sf.filename.toLowerCase(), sf.bytes);
  }

  const parsedInputsBySlot: Record<string, DatasetVersion> = {};
  let allInputsAvailable = true;

  for (const spec of manifest.inputFiles) {
    const bytes =
      suppliedByName.get(spec.filename) ??
      suppliedByName.get(spec.filename.toLowerCase()) ??
      (manifest.inputFiles.length === 1 && params.suppliedFiles.length === 1
        ? params.suppliedFiles[0]!.bytes
        : undefined);

    if (!bytes) {
      allInputsAvailable = false;
      checks.push({
        id: `chk-input-${spec.slotId}`,
        category: 'input',
        elementName: `Input: ${spec.filename}`,
        status: 'FAIL',
        expectedHash: spec.sha256,
        explanation: `Original input file "${spec.filename}" was not supplied for local verification.`,
      });
      continue;
    }

    const actualInputHash = sha256Bytes(bytes);
    if (actualInputHash !== spec.sha256) {
      checks.push({
        id: `chk-input-${spec.slotId}`,
        category: 'input',
        elementName: `Input: ${spec.filename}`,
        status: 'FAIL',
        expectedHash: spec.sha256,
        actualHash: actualInputHash,
        explanation: `Original input bytes differ from manifest SHA-256 (file "${spec.filename}" modified).`,
      });
    } else {
      checks.push({
        id: `chk-input-${spec.slotId}`,
        category: 'input',
        elementName: `Input: ${spec.filename}`,
        status: 'PASS',
        expectedHash: spec.sha256,
        actualHash: actualInputHash,
        explanation: `Original input bytes match manifest SHA-256 verbatim.`,
      });
    }

    try {
      const dsVer = await params.parseInputFile(spec, bytes);
      parsedInputsBySlot[spec.slotId] = dsVer;
    } catch (err) {
      allInputsAvailable = false;
      checks.push({
        id: `chk-parse-${spec.slotId}`,
        category: 'input',
        elementName: `Parse: ${spec.filename}`,
        status: 'FAIL',
        explanation: `Could not re-parse input "${spec.filename}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // 4. Re-run execution locally and compare output hashes
  if (allInputsAvailable && manifest.outputs.length > 0) {
    try {
      const idGen = makeDeterministicIdGen();
      const executor = new CoreExecutor({
        registry: params.registry,
        idGen,
      });

      const recomputedOutputsBySlot: Record<string, DatasetVersion> = {};

      if (manifest.workflowDefinition) {
        const wfRes = await runWorkflow({
          workflow: manifest.workflowDefinition,
          executor,
          boundInputs: parsedInputsBySlot,
        });
        if (wfRes.finalVersion) {
          recomputedOutputsBySlot['final'] = wfRes.finalVersion;
          recomputedOutputsBySlot['dataset'] = wfRes.finalVersion;
        }
        const lastStep =
          manifest.workflowDefinition.steps[manifest.workflowDefinition.steps.length - 1];
        if (lastStep && wfRes.stepVersionsByStepId[lastStep.id]) {
          for (const [k, v] of Object.entries(wfRes.stepVersionsByStepId[lastStep.id]!)) {
            recomputedOutputsBySlot[k] = v;
          }
        }
      } else if (manifest.executionMode === 'validation' && manifest.validationConfig) {
        const dsVer = parsedInputsBySlot['dataset'] ?? Object.values(parsedInputsBySlot)[0];
        if (dsVer) {
          executor.versions.put(dsVer);
          const inputMap: Record<string, string> = { dataset: dsVer.id };
          if (parsedInputsBySlot['reference']) {
            executor.versions.put(parsedInputsBySlot['reference']);
            inputMap['reference'] = parsedInputsBySlot['reference'].id;
          }
          const res = await executor.run({
            operationId: 'validate.rules',
            inputs: inputMap,
            config: manifest.validationConfig,
          });
          if (res.outputs.versions) {
            for (const [k, v] of Object.entries(res.outputs.versions)) {
              recomputedOutputsBySlot[k] = v;
            }
          }
        }
      } else if (manifest.executionMode === 'reconciliation' && manifest.reconciliationConfig) {
        const left = parsedInputsBySlot['left'] ?? Object.values(parsedInputsBySlot)[0];
        const right = parsedInputsBySlot['right'] ?? Object.values(parsedInputsBySlot)[1];
        if (left && right) {
          executor.versions.put(left);
          executor.versions.put(right);
          const res = await executor.run({
            operationId: 'reconcile.match',
            inputs: { left: left.id, right: right.id },
            config: { config: manifest.reconciliationConfig },
          });
          if (res.outputs.versions) {
            for (const [k, v] of Object.entries(res.outputs.versions)) {
              recomputedOutputsBySlot[k] = v;
            }
          }
        }
      } else {
        for (const [slot, v] of Object.entries(parsedInputsBySlot)) {
          recomputedOutputsBySlot[slot] = v;
        }
      }

      for (const expectedOut of manifest.outputs) {
        const recomp = recomputedOutputsBySlot[expectedOut.slot];
        if (!recomp) {
          checks.push({
            id: `chk-out-${expectedOut.slot}`,
            category: 'recompute-output',
            elementName: `Output (${expectedOut.slot}): ${expectedOut.label}`,
            status: 'FAIL',
            expectedHash: expectedOut.canonicalHash,
            explanation: `Local re-run did not produce output slot "${expectedOut.slot}".`,
          });
          continue;
        }
        const actualCanonical = computeCanonicalDatasetHash(recomp);
        if (actualCanonical === expectedOut.canonicalHash) {
          checks.push({
            id: `chk-out-${expectedOut.slot}`,
            category: 'recompute-output',
            elementName: `Output (${expectedOut.slot}): ${expectedOut.label}`,
            status: 'PASS',
            expectedHash: expectedOut.canonicalHash,
            actualHash: actualCanonical,
            explanation: `Re-executed output matches manifest digest (${recomp.rowCount.toLocaleString()} rows × ${recomp.schema.length} cols).`,
          });
        } else {
          checks.push({
            id: `chk-out-${expectedOut.slot}`,
            category: 'recompute-output',
            elementName: `Output (${expectedOut.slot}): ${expectedOut.label}`,
            status: 'FAIL',
            expectedHash: expectedOut.canonicalHash,
            actualHash: actualCanonical,
            explanation: `Re-executed output differs from manifest "${expectedOut.slot}" digest (expected ${expectedOut.canonicalHash.slice(0, 12)}..., got ${actualCanonical.slice(0, 12)}...; caused by altered input, config, or tampered output hash).`,
          });
        }
      }
    } catch (err) {
      checks.push({
        id: 'chk-recompute',
        category: 'recompute-output',
        elementName: 'Local workflow re-execution',
        status: 'FAIL',
        explanation: `Local re-execution failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const passedCount = checks.filter((c) => c.status === 'PASS').length;
  const failedCount = checks.filter((c) => c.status === 'FAIL').length;

  return {
    overallStatus: failedCount === 0 && passedCount > 0 ? 'PASS' : 'FAIL',
    verifiedAtIso,
    manifestSummary: {
      workspaceName: manifest.workspaceName,
      engineVersion: manifest.engineVersion,
      executionMode: manifest.executionMode,
      createdAtIso: manifest.createdAtIso,
      statement: manifest.statement,
    },
    passedCount,
    failedCount,
    checks,
  };
}
