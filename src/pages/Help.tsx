import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { Accordion, Kbd } from '../components/ui';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'getting-started', title: 'How ALVEIL works' },
  { id: 'keyboard-shortcuts', title: 'Keyboard navigation' },
  { id: 'faq', title: 'Frequently asked questions' },
  { id: 'support', title: 'Direct support' },
];

const FAQ_ITEMS = [
  {
    id: 'signed-out',
    title: 'Do I need an account to use the workbench?',
    content:
      'No. Importing, cleaning, reconciling, validating, and exporting spreadsheets work completely signed-out. Sign-in is only needed if you want to sync cleaning or mapping recipes across devices.',
  },
  {
    id: 'column-renames',
    title: 'What happens if two sheets have different column headers?',
    content:
      'ALVEIL assigns every imported column a stable internal ColumnId rather than keying on header names. You can rename display headers or map left-to-right columns cleanly without breaking recipes.',
  },
  {
    id: 'xlsx-formatting',
    title: 'Does ALVEIL keep raw values or formatted spreadsheet text?',
    content:
      'Both. Every cell keeps its raw parsed primitive (string, number, boolean, or null) alongside optional formatted displayText for XLSX cells.',
  },
  {
    id: 'release-status',
    title: 'Why are some workbench buttons disabled right now?',
    content:
      'This is the Foundation release (1 of 5). Import, cleaning, validation, and reconciliation workers arrive in subsequent releases.',
  },
];

export default function Help() {
  return (
    <DocLayout
      kicker="Documentation & help"
      title="Help & Reference"
      subtitle="Guidance on ALVEIL keyboard navigation, offline operation, and release roadmap."
      updatedAt="December 2026"
      sections={SECTIONS}
    >
      <section id="getting-started" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">1. How ALVEIL works</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL follows a four-stage browser workflow: import two tabular
          files, normalize and validate columns, run key-based reconciliation,
          and export an audited diff or merged workbook.
        </p>
      </section>

      <section id="keyboard-shortcuts" className="scroll-mt-24 space-y-4">
        <h2 className="text-h3 text-[var(--ink)]">2. Keyboard navigation</h2>
        <p className="text-body text-[var(--text-2)]">
          Every modal, bottom sheet, tab strip, and control supports full
          keyboard operation:
        </p>
        <div className="divide-y divide-[var(--line)] rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] px-4">
          <div className="flex items-center justify-between gap-4 py-3 text-[14px]">
            <span className="text-[var(--text-2)]">Move between controls</span>
            <Kbd>Tab</Kbd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3 text-[14px]">
            <span className="text-[var(--text-2)]">Switch tabs or options</span>
            <span className="flex items-center gap-1.5">
              <Kbd>←</Kbd>
              <Kbd>→</Kbd>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3 text-[14px]">
            <span className="text-[var(--text-2)]">Close modal, sheet, or tooltip</span>
            <Kbd>Esc</Kbd>
          </div>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24 space-y-4">
        <h2 className="text-h3 text-[var(--ink)]">
          3. Frequently asked questions
        </h2>
        <Accordion items={FAQ_ITEMS} defaultOpenIds={['signed-out']} />
      </section>

      <section id="support" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. Direct support</h2>
        <p className="text-body text-[var(--text-2)]">
          Reach Manish Talukdar and the Arkvoid team at{' '}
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
