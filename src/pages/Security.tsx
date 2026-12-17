import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'execution-boundary', title: 'Browser-local execution boundary' },
  { id: 'csp-and-headers', title: 'Content Security Policy & headers' },
  { id: 'supabase-isolation', title: 'Supabase metadata isolation' },
  { id: 'reporting', title: 'Reporting a security concern' },
];

export default function Security() {
  return (
    <DocLayout
      kicker="Security architecture"
      title="Security Architecture"
      subtitle="How ALVEIL isolates spreadsheet processing inside your browser and enforces strict boundaries on every network request."
      updatedAt="December 2026"
      notice="Draft, not legal advice"
      sections={SECTIONS}
    >
      <section id="execution-boundary" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          1. Browser-local execution boundary
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Every spreadsheet operation—parsing, type inference, cleaning,
          validation, reconciliation, and export—is designed to run locally
          inside dedicated Web Workers. No file upload endpoint exists in ALVEIL.
        </p>
      </section>

      <section id="csp-and-headers" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          2. Content Security Policy & headers
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Production deployments enforce strict HTTP security headers via{' '}
          <code>vercel.json</code>:
        </p>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            <code>default-src &apos;self&apos;</code> and{' '}
            <code>script-src &apos;self&apos;</code> block third-party scripts
            and inline script execution.
          </li>
          <li>
            <code>connect-src</code> permits requests solely to{' '}
            <code>&apos;self&apos;</code> and <code>*.supabase.co</code> for
            optional waitlist and recipe sync.
          </li>
          <li>
            <code>worker-src &apos;self&apos; blob:</code> restricts Web Workers
            to first-party bundles.
          </li>
          <li>
            <code>frame-ancestors &apos;none&apos;</code> prevents clickjacking
            embeds, while <code>Permissions-Policy</code> disables camera,
            microphone, and geolocation access.
          </li>
        </ul>
      </section>

      <section id="supabase-isolation" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          3. Supabase metadata isolation
        </h2>
        <p className="text-body text-[var(--text-2)]">
          All database tables enforce PostgreSQL Row Level Security. Waitlist
          records are insert-only from clients; profile plan tiers are read-only
          from clients; saved recipes are scoped strictly to{' '}
          <code>auth.uid()</code> and checked client-side to reject row or cell
          payloads.
        </p>
      </section>

      <section id="reporting" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          4. Reporting a security concern
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Report suspected vulnerabilities directly to{' '}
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
