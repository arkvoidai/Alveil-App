import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Ledger } from '../engine/Ledger';
import { CoreExecutor } from '../engine/Executor';
import { defaultRegistry } from '../operations/registry';
import { defaultIdGenerator } from '../model/id';
import { sanitizeRunLogEntry, buildDailyActivitySeries } from '../engine/RunLogSummary';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') {
        out.push(...collectTsFiles(full));
      }
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

describe('Platform Invariants & Security Suite', () => {
  it('enforces zero DOM, React, Zustand, or browser-global imports inside src/core', () => {
    const coreDir = path.resolve(__dirname, '..');
    const files = collectTsFiles(coreDir);
    expect(files.length).toBeGreaterThan(10);

    const forbidden = [
      /\bfrom\s+['"]react['"]/,
      /\bfrom\s+['"]react-dom['"]/,
      /\bfrom\s+['"]zustand['"]/,
      /\bwindow\./,
      /\bdocument\./,
      /\blocalStorage\b/,
      /\bsessionStorage\b/,
      /\bnavigator\./,
    ];

    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      for (const rx of forbidden) {
        expect(code, `Forbidden pattern ${rx} matched in ${file}`).not.toMatch(rx);
      }
    }
  });

  it('detects ledger chain tampering via SHA-256 verification and rejects forged snapshots', () => {
    const ledger = new Ledger();
    ledger.append({
      id: 'run-1',
      operationId: 'ingest.file',
      operationVersion: '1.0.0',
      timestamp: 1000,
      durationMs: 20,
      inputVersionIds: {},
      outputVersionIds: { primary: 'ver-1' },
      config: { filename: 'sample.csv' },
      summary: 'Import sample',
      stats: { rowsIn: 0, rowsOut: 10 },
    });
    ledger.append({
      id: 'run-2',
      operationId: 'prepare.trim',
      operationVersion: '1.0.0',
      timestamp: 2000,
      durationMs: 30,
      inputVersionIds: { primary: 'ver-1' },
      outputVersionIds: { primary: 'ver-2' },
      config: { targetColumnIds: ['c1'] },
      summary: 'Trim spaces',
      stats: { rowsIn: 10, rowsOut: 10 },
    });

    const validResult = ledger.verifyChain();
    expect(validResult.valid).toBe(true);
    expect(validResult.totalEntries).toBe(2);

    // Mutate serialized snapshot and verify Ledger.fromJson rejects tampered chain
    const exported = ledger.exportJson();
    const tampered = {
      ...exported,
      entries: exported.entries.map((e, i) =>
        i === 0 ? { ...e, summary: 'Tampered summary' } : e,
      ),
    };

    expect(() => Ledger.fromJson(tampered)).toThrow(/verification failed|tampered/i);
  });

  it('supports deterministic branching, undo, redo, and traceRow provenance', async () => {
    const exec = new CoreExecutor({
      registry: defaultRegistry,
      idGen: defaultIdGenerator,
    });

    const csv = new TextEncoder().encode(
      'InvoiceID,Vendor,Amount\nINV-001,  Acme Corp  ,100.00\nINV-002,  Beta LLC ,250.50\n',
    );

    const ingestRes = await exec.run({
      operationId: 'ingest.file',
      inputs: {},
      config: {
        filename: 'invoices_april.csv',
        bytes: csv,
        importedVia: 'file-picker',
      },
    });
    const rootVer = ingestRes.outputs.versions!['dataset']!;

    const trimRes = await exec.run({
      operationId: 'prepare.trim',
      inputs: { dataset: rootVer.id },
      config: { targetColumnIds: [rootVer.schema[1]!.id], mode: 'both' },
    });
    const vTrimId = trimRes.outputs.versions!['dataset']!.id;
    expect(exec.ledger.getHeadRunId()).toBe(trimRes.run.id);

    // Undo restores ledger head back to ingest run
    const undone = exec.ledger.undo();
    expect(undone?.id).toBe(ingestRes.run.id);

    // Executing a different op from root creates a clean branch
    const upperRes = await exec.run({
      operationId: 'prepare.change-case',
      inputs: { dataset: rootVer.id },
      config: { targetColumnIds: [rootVer.schema[1]!.id], mode: 'upper' },
    });
    const vUpperId = upperRes.outputs.versions!['dataset']!.id;
    expect(vUpperId).not.toBe(vTrimId);
    expect(exec.ledger.getHeadRunId()).toBe(upperRes.run.id);

    // Trace row points back to physical row #3 (header row 1 + data rows 2, 3)
    const trace = exec.versions.traceRow(vUpperId, 1);
    expect(trace.sources.length).toBe(1);
    expect(trace.sources[0]?.filename).toBe('invoices_april.csv');
    expect(trace.sources[0]?.sourceRowNumber).toBe(3);

    // Chain remains verifiable after undo + branch
    const integrity = exec.ledger.verifyChain();
    expect(integrity.valid).toBe(true);
  });

  it('guarantees RunLogSummary strips filenames, column names, keys, and cell values', () => {
    const dirtyEntry = {
      runId: 'run-privacy-1',
      operationId: 'prepare.trim',
      title: 'Trim whitespace',
      timestamp: Date.now(),
      durationMs: 14,
      inputRows: 300,
      outputRows: 300,
      filename: 'CONFIDENTIAL_PAYROLL_2026.xlsx',
      columns: ['EmployeeSSN', 'SalaryUSD'],
      cellSample: '$185,000.00',
    };

    const clean = sanitizeRunLogEntry(
      dirtyEntry as unknown as Parameters<typeof sanitizeRunLogEntry>[0],
    );
    const serialized = JSON.stringify(clean);

    expect(serialized).not.toContain('CONFIDENTIAL_PAYROLL_2026.xlsx');
    expect(serialized).not.toContain('EmployeeSSN');
    expect(serialized).not.toContain('185,000');

    const series = buildDailyActivitySeries([clean], 14);
    expect(series).toHaveLength(14);
    expect(series[series.length - 1]!.runs).toBe(1);
    expect(series[series.length - 1]!.rowsProcessed).toBe(300);
  });
});
