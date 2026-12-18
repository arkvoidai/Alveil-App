import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'overview', title: 'Data Processing Overview' },
  { id: 'controller-processor', title: 'Data Controller & Processor' },
  { id: 'no-spreadsheet-storage', title: 'Local-Only Spreadsheet Processing' },
  { id: 'subprocessors', title: 'Authorized Subprocessors' },
  { id: 'security-measures', title: 'Technical & Organizational Measures' },
];

export default function DataProcessing() {
  return (
    <DocLayout
      kicker="Legal & compliance"
      title="Data Processing Addendum (DPA)"
      subtitle="Terms governing the processing of account metadata and zero-transmission of spreadsheet payloads."
      updatedAt="December 2026"
      notice="Reviewed December 2026 · Recommend legal counsel review before commercial launch"
      sections={SECTIONS}
    >
      <section id="overview" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">1. Data Processing Overview</h2>
        <p className="text-body text-[var(--text-2)]">
          This Data Processing Addendum (&ldquo;DPA&rdquo;) supplements ALVEIL&apos;s Terms of Service and reflects the parties&apos; agreement regarding the processing of personal data under applicable data protection laws, including GDPR and CCPA.
        </p>
      </section>

      <section id="controller-processor" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">2. Data Controller &amp; Processor</h2>
        <p className="text-body text-[var(--text-2)]">
          For account profiles, team memberships, and billing metadata stored in Supabase, you act as the Data Controller and ALVEIL (operated by Arkvoid) acts as the Data Processor. For spreadsheet files, cleaning recipes, reconciliation rules, and local projects, ALVEIL acts solely as a client-side software tool with zero server-side data processing.
        </p>
      </section>

      <section id="no-spreadsheet-storage" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Local-Only Spreadsheet Processing</h2>
        <p className="text-body text-[var(--text-2)]">
          In strict adherence to ALVEIL&apos;s architecture, raw spreadsheets, rows, cell values, financial numbers, and PII contained within spreadsheets never touch servers. Network transmission is strictly limited to account authentication, subscription tier synchronization, optional integer usage meters, and configuration-only shared library JSON payloads.
        </p>
      </section>

      <section id="subprocessors" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. Authorized Subprocessors</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL utilizes vetted infrastructure subprocessors under strict data processing agreements: Vercel (hosting and serverless functions), Supabase (database and auth metadata), Paddle (merchant of record and billing), and Google OAuth (optional sign-in). See our <a href="/subprocessors" className="text-[var(--ink)] underline underline-offset-4">Subprocessors list</a> for details.
        </p>
      </section>

      <section id="security-measures" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">5. Technical &amp; Organizational Measures</h2>
        <p className="text-body text-[var(--text-2)]">
          We implement rigorous cryptographic and access controls, including PostgreSQL Row Level Security (RLS), EdDSA token signing for offline-capable entitlements, TLS encryption in transit, strict Content Security Policies, and client-side payload schema verification. For inquiries, contact <a href={`mailto:${SITE.email}`} className="text-[var(--ink)] underline underline-offset-4">{SITE.email}</a>.
        </p>
      </section>
    </DocLayout>
  );
}
