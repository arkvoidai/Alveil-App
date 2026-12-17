import { DocLayout, type DocSection } from '../components/layout/DocLayout';

const SECTIONS: DocSection[] = [
  { id: 'tabular-formats', title: 'Tabular & workbook formats' },
  { id: 'raw-vs-display', title: 'Raw values vs. display text' },
  { id: 'import-warnings', title: 'Import warnings' },
  { id: 'exports', title: 'Export formats' },
];

export default function Formats() {
  return (
    <DocLayout
      kicker="Formats"
      title="Supported Formats"
      subtitle="Target spreadsheet formats, value preservation rules, and import warning semantics."
      updatedAt="December 2026"
      notice="Target specification — import engine in build"
      sections={SECTIONS}
    >
      <section id="tabular-formats" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          1. Tabular & workbook formats
        </h2>
        <p className="text-body text-[var(--text-2)]">
          The typed import contract in <code>src/engine/types.ts</code>{' '}
          supports six structured file formats:
        </p>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            <strong>CSV &amp; TSV:</strong> Delimited text files with automatic
            delimiter and UTF-8 / fallback encoding detection.
          </li>
          <li>
            <strong>XLSX, XLS &amp; ODS:</strong> Multi-sheet workbooks with
            explicit sheet selection at import time.
          </li>
          <li>
            <strong>JSON:</strong> Flat arrays of objects normalized into typed
            columns with stable IDs.
          </li>
        </ul>
      </section>

      <section id="raw-vs-display" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          2. Raw values vs. display text
        </h2>
        <p className="text-body text-[var(--text-2)]">
          In Excel workbooks, a currency cell may hold a raw floating-point
          number (<code>1420.5</code>) while displaying <code>$1,420.50</code>.
          ALVEIL preserves both fields separately so numeric reconciliation uses
          exact values without losing formatted context.
        </p>
      </section>

      <section id="import-warnings" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Import warnings</h2>
        <p className="text-body text-[var(--text-2)]">
          Non-fatal structural anomalies are recorded on the dataset as explicit{' '}
          <code>ImportWarning</code> entries: encoding fallbacks, flattened
          merged cells, cached formula values, jagged row widths, and empty
          headers renamed automatically.
        </p>
      </section>

      <section id="exports" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. Export formats</h2>
        <p className="text-body text-[var(--text-2)]">
          Planned exports include clean CSV, formatted XLSX workbooks with
          categorised reconciliation sheets, JSON, and an accompanying{' '}
          <code>ExportManifest</code> listing source datasets and applied
          transformations.
        </p>
      </section>
    </DocLayout>
  );
}
