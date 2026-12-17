import { Accordion, type AccordionItem } from '../ui/Accordion';

const FAQ_ITEMS: AccordionItem[] = [
  {
    id: 'uploads',
    title: 'Are my files uploaded to a server?',
    content:
      'No. Importing, parsing, cleaning, matching, and exporting all run locally inside your browser using Web Workers. Your spreadsheet rows never leave your device.',
  },
  {
    id: 'file-sizes',
    title: 'What file sizes work well?',
    content:
      'Alveil handles everyday CSV and Excel workbooks up to tens of thousands of rows smoothly inside modern desktop browsers. Practical limits depend on available browser memory and workbook complexity.',
  },
  {
    id: 'leading-zeros',
    title: 'Can it keep leading zeros in IDs and codes?',
    content:
      'Yes. Text-formatted codes, ZIP codes, SKUs, and padded invoice numbers like 00417 remain exact strings so leading zeros are preserved across matching and export.',
  },
  {
    id: 'duplicate-ids',
    title: 'What happens if one file has duplicate IDs?',
    content:
      'Alveil never guesses or silently picks the first row. Duplicate keys in either file are separated and surfaced as Duplicate items so you can resolve them intentionally.',
  },
  {
    id: 'original-file',
    title: 'Does it change my original file?',
    content:
      'Never. Your original spreadsheets remain untouched on disk. Every cleaning rule and comparison produces a derived view and a fresh export workbook.',
  },
  {
    id: 'account',
    title: 'Do I need an account to start?',
    content:
      'No. You can open the workbench directly and compare spreadsheets immediately with no sign-up or login required.',
  },
  {
    id: 'availability',
    title: 'Is it available now?',
    content:
      'Yes. The Free browser workbench is live today for CSV and XLSX import, non-destructive cleaning, two-file reconciliation, and export. Pro early-access waitlist is open.',
  },
];

export function FaqSection() {
  return (
    <section
      id="faq"
      data-theme="dark"
      data-surface="dark"
      className="px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2 className="text-h2 text-[var(--text-on-dark)]">
            Common questions
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-on-dark-2)]">
            Straight answers about how Alveil handles your files, duplicates, and
            privacy.
          </p>
        </div>

        <div className="lg:col-span-8">
          <Accordion items={FAQ_ITEMS} surface="dark" icon="plus" />
        </div>
      </div>
    </section>
  );
}
