import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'getting-help', title: 'Getting Help & Support' },
  { id: 'in-app-feedback', title: 'In-App Feedback Sheet' },
  { id: 'security-reports', title: 'Security & Bug Reports' },
];

export default function Support() {
  return (
    <DocLayout
      kicker="Support & contact"
      title="Support Centre"
      subtitle="How to reach out for assistance, report bugs, or submit feature requests."
      updatedAt="December 2026"
      notice="Reviewed December 2026"
      sections={SECTIONS}
    >
      <section id="getting-help" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">1. Getting Help &amp; Support</h2>
        <p className="text-body text-[var(--text-2)]">
          Need help with validation rules, reconciliation keys, or audit pack verification? Our support team is ready to assist you. You can reach us directly via email at{' '}
          <a
            href={`mailto:${SITE.email}`}
            className="text-[var(--ink)] underline underline-offset-4 hover:decoration-[var(--ink)]"
          >
            {SITE.email}
          </a>
          .
        </p>
      </section>

      <section id="in-app-feedback" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">2. In-App Feedback Sheet</h2>
        <p className="text-body text-[var(--text-2)]">
          While using the ALVEIL workbench, click <strong>Send feedback</strong> in the More sheet or command palette to send a direct message, bug report, or feature suggestion along with your current view context.
        </p>
      </section>

      <section id="security-reports" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Security &amp; Bug Reports</h2>
        <p className="text-body text-[var(--text-2)]">
          If you discover a security vulnerability or unexpected behavior, please report it privately to <a href={`mailto:${SITE.email}`} className="text-[var(--ink)] underline underline-offset-4">{SITE.email}</a>. We take security disclosures seriously and respond promptly.
        </p>
      </section>
    </DocLayout>
  );
}
