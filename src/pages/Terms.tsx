import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'scope', title: 'Scope of service' },
  { id: 'your-data', title: 'Your files and responsibility' },
  { id: 'acceptable-use', title: 'Acceptable use' },
  { id: 'disclaimers', title: 'Disclaimers' },
  { id: 'contact', title: 'Contact' },
];

export default function Terms() {
  return (
    <DocLayout
      kicker="Terms of use"
      title="Terms of Use"
      subtitle="Terms governing access to ALVEIL, provided by Arkvoid and developed by Manish Talukdar."
      updatedAt="December 2026"
      notice="Draft, not legal advice"
      sections={SECTIONS}
    >
      <section id="scope" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">1. Scope of service</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL provides browser-based tools for inspecting, cleaning,
          validating, reconciling, and exporting tabular spreadsheets. Features
          marked In build or disabled for a later release are not yet active in
          this foundation milestone.
        </p>
      </section>

      <section id="your-data" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          2. Your files and responsibility
        </h2>
        <p className="text-body text-[var(--text-2)]">
          You retain full ownership and responsibility for every spreadsheet you
          open in ALVEIL and every output file you export. Always verify
          reconciliation results and exported totals before using them for
          accounting, tax, payroll, or regulatory filings.
        </p>
      </section>

      <section id="acceptable-use" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Acceptable use</h2>
        <p className="text-body text-[var(--text-2)]">
          Do not attempt to bypass Row Level Security policies, overload the
          waitlist or magic-link endpoints, or use automated scraping against{' '}
          {SITE.domain}.
        </p>
      </section>

      <section id="disclaimers" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. Disclaimers</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL is provided as-is without warranties of merchantability,
          fitness for a particular purpose, or uninterrupted availability.
          ALVEIL does not provide accounting, tax, or legal advice.
        </p>
      </section>

      <section id="contact" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">5. Contact</h2>
        <p className="text-body text-[var(--text-2)]">
          Questions about these terms may be sent to{' '}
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
