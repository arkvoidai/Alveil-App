import { DocLayout, type DocSection } from '../components/layout/DocLayout';
import { SITE } from '../config/site';

const SECTIONS: DocSection[] = [
  { id: 'trial', title: '14-Day Free Pro Trial' },
  { id: 'cancellation', title: 'Subscription Cancellation' },
  { id: 'refunds', title: 'Refund Policy' },
  { id: 'tax-vat', title: 'Sales Tax & VAT Invoicing' },
];

export default function Refunds() {
  return (
    <DocLayout
      kicker="Billing & refunds"
      title="Refund & Cancellation Policy"
      subtitle="Transparent terms for trials, plan changes, cancellations, and Paddle merchant-of-record refunds."
      updatedAt="December 2026"
      notice="Reviewed December 2026 · Recommend legal counsel review before commercial launch"
      sections={SECTIONS}
    >
      <section id="trial" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">1. 14-Day Free Pro Trial</h2>
        <p className="text-body text-[var(--text-2)]">
          All users can start a 14-day Pro trial without providing a credit card or payment method. You will have full access to Pro features during the trial. At the end of the 14 days, your account automatically reverts to the Free tier unless you choose to subscribe. No unexpected charges will ever occur without your explicit payment authorization.
        </p>
      </section>

      <section id="cancellation" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">2. Subscription Cancellation</h2>
        <p className="text-body text-[var(--text-2)]">
          You may cancel your Pro or Team subscription at any time via the billing portal (powered by Paddle, our merchant of record). Cancellation takes effect at the end of your current billing period; you retain Pro or Team entitlements until that date with zero loss of local workspace data.
        </p>
      </section>

      <section id="refunds" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">3. Refund Policy</h2>
        <p className="text-body text-[var(--text-2)]">
          Because ALVEIL offers a 14-day cardless trial and fully functional free tier, subscription fees are generally non-refundable once billed. However, if you experience a billing error, accidental duplicate charge, or technical incompatibility within 14 days of an initial subscription charge, contact <a href={`mailto:${SITE.email}`} className="text-[var(--ink)] underline underline-offset-4">{SITE.email}</a> for a prompt review and refund.
        </p>
      </section>

      <section id="tax-vat" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">4. Sales Tax &amp; VAT Invoicing</h2>
        <p className="text-body text-[var(--text-2)]">
          Paddle, our merchant of record, acts as the reseller of ALVEIL subscriptions and automatically calculates, collects, and remits applicable digital sales taxes, GST, and VAT based on your billing country. Tax invoices are accessible instantly through your Paddle customer portal link in your Account settings.
        </p>
      </section>
    </DocLayout>
  );
}
