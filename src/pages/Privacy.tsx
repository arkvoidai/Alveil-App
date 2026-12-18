import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'local-processing', title: 'Local spreadsheet processing' },
  { id: 'audit-pack-contents', title: 'Exported audit pack contents' },
  { id: 'what-we-collect', title: 'What information is collected' },
  { id: 'what-we-never-collect', title: 'What we never collect' },
  { id: 'storage-and-retention', title: 'Storage and retention' },
  { id: 'contact', title: 'Contact' },
];

export default function Privacy() {
  return (
    <DocLayout
      kicker="Privacy policy"
      title="Privacy Policy"
      subtitle="ALVEIL is engineered so your spreadsheets never leave your browser. Below is a clear summary of what stays on your device and what optional metadata touches our backend."
      updatedAt="December 2026"
      notice="Draft, not legal advice"
      sections={SECTIONS}
    >
      <section id="local-processing" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          1. Local spreadsheet processing
        </h2>
        <p className="text-body text-[var(--text-2)]">
          When you load a CSV, TSV, XLSX, XLS, ODS, or JSON file into ALVEIL,
          parsing, type inference, cleaning transformations, validation checks,
          quality scoring, issue triage, reconciliation, report rendering, and
          audit pack verification all run locally inside browser Web Workers.
        </p>
        <p className="text-body text-[var(--text-2)]">
          Closing or refreshing the tab clears transient in-memory tables unless
          you explicitly save a project to your browser&apos;s local IndexedDB
          storage (optionally encrypted with a passphrase).
        </p>
      </section>

      <section id="audit-pack-contents" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          2. Exported audit pack contents
        </h2>
        <p className="text-body text-[var(--text-2)]">
          When you choose <strong>Export audit pack</strong>, ALVEIL creates a{' '}
          <code>.zip</code> archive strictly in browser memory so you can share
          reproducible evidence only with recipients you choose. Every archive
          contains exactly five files:
        </p>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            <code>manifest.json</code> — Engine version, exact workflow,
            validation, and reconciliation configurations, SHA-256 digests of raw
            input file bytes, canonical content hashes of output datasets, the
            hash-chained operation ledger, and artifact checksums.
          </li>
          <li>
            <code>report.xlsx</code> — Multi-sheet Excel workbook matching the
            chosen template, preserving leading zeros as text, freezing headers,
            neutralizing formula prefixes, and including a{' '}
            <em>How this was made</em> sheet.
          </li>
          <li>
            <code>summary.pdf</code> — One-page Unicode A4 PDF summary of KPI
            counts, outcome bar, configuration, hashes, and the reproducibility
            notice.
          </li>
          <li>
            <code>issues.csv</code> — Formula-safe CSV export of validation,
            reconciliation, and cleaning issues with source row lineage.
          </li>
          <li>
            <code>review-notes.csv</code> — Reviewer triage states (reviewed,
            flagged, resolved, ignored) and audit notes.
          </li>
        </ul>
      </section>

      <section id="what-we-collect" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          3. What information is collected
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            <strong>Waitlist submissions (optional):</strong> If you submit the
            waitlist form, we store your email address, selected workflow role,
            optional note, and submission timestamp.
          </li>
          <li>
            <strong>Magic-link sign-in (optional):</strong> If you create or
            sign into an account, Supabase Auth stores your email address and
            profile tier (<code>free</code>, <code>pro</code>, or{' '}
            <code>business</code>).
          </li>
          <li>
            <strong>Saved recipes (optional, signed-in):</strong> Configuration
            JSON describing column mapping rules, cleaning step definitions, and
            validation rules.
          </li>
        </ul>
      </section>

      <section id="what-we-never-collect" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. What we never collect</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL never uploads raw files, spreadsheet rows, cell values,
          financial amounts, customer names, audit packs, or reconciliation diff
          outputs to any server. Client-side guards reject any recipe payload
          containing row-level arrays or cell values before transmission.
        </p>
      </section>

      <section id="storage-and-retention" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          5. Storage and retention
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Optional account and recipe configuration data is stored in Supabase
          with Row Level Security restricting access exclusively to the
          authenticated owner. You may request deletion of your waitlist entry
          or account at any time.
        </p>
      </section>

      <section id="contact" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">6. Contact</h2>
        <p className="text-body text-[var(--text-2)]">
          For privacy questions or data deletion requests, write to{' '}
          <a
            href={`mailto:${SITE.email}`}
            className="text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
          >
            {SITE.email}
          </a>
          .
        </p>
      </section>
    </DocLayout>
  );
}
