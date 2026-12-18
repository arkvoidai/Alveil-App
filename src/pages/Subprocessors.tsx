import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'subprocessors', title: 'Authorized Subprocessors' },
  { id: 'data-transfers', title: 'Data Transfers & Storage Locations' },
  { id: 'updates', title: 'Subprocessor Updates' },
];

export default function Subprocessors() {
  return (
    <DocLayout
      kicker="Compliance & security"
      title="Subprocessors"
      subtitle="Complete list of third-party infrastructure and service providers used by ALVEIL."
      updatedAt="December 2026"
      notice="Reviewed December 2026 · Recommend legal counsel review before commercial launch"
      sections={SECTIONS}
    >
      <section id="subprocessors" className="scroll-mt-24 space-y-4">
        <h2 className="text-h3 text-[var(--ink)]">1. Authorized Subprocessors</h2>
        <p className="text-body text-[var(--text-2)]">
          ALVEIL engages specific third-party subprocessors to support core application hosting, authentication, payment processing, and telemetry. No spreadsheet data or file contents are shared with any subprocessor.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[14px]">
            <thead className="border-b border-[var(--line)] text-[var(--text-3)]">
              <tr>
                <th className="py-3 pr-4 font-semibold">Subprocessor</th>
                <th className="py-3 pr-4 font-semibold">Service</th>
                <th className="py-3 font-semibold">Data Processed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] text-[var(--text-2)]">
              <tr>
                <td className="py-3 pr-4 font-medium text-[var(--ink)]">Vercel Inc.</td>
                <td className="py-3 pr-4">Web Hosting &amp; Serverless Functions</td>
                <td className="py-3">App code, IP logs, serverless execution requests (no spreadsheet row payloads)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[var(--ink)]">Supabase Inc.</td>
                <td className="py-3 pr-4">Database &amp; Authentication</td>
                <td className="py-3">User email, hashed auth records, team memberships, config-only workflows</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[var(--ink)]">Paddle.com Market Ltd</td>
                <td className="py-3 pr-4">Merchant of Record &amp; Billing</td>
                <td className="py-3">Billing email, billing address, subscription tier, payment metadata (no card data)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[var(--ink)]">Google LLC</td>
                <td className="py-3 pr-4">Google OAuth (Optional Sign-In)</td>
                <td className="py-3">Authentication token &amp; email when signing in with Google</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="data-transfers" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">2. Data Transfers &amp; Storage Locations</h2>
        <p className="text-body text-[var(--text-2)]">
          Supabase and Vercel infrastructure utilize secure cloud regions in compliance with Standard Contractual Clauses (SCCs) and GDPR safeguards. All data at rest is encrypted.
        </p>
      </section>

      <section id="updates" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Subprocessor Updates</h2>
        <p className="text-body text-[var(--text-2)]">
          We maintain this page and update it whenever new subprocessors are added. For questions, contact <a href={`mailto:${SITE.email}`} className="text-[var(--ink)] underline underline-offset-4">{SITE.email}</a>.
        </p>
      </section>
    </DocLayout>
  );
}
