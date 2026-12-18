import { Link } from 'react-router-dom';
import { PricingSection } from '../components/landing/PricingSection';
import { MarketingLayout } from '../components/layout/MarketingLayout';

export default function Pricing() {
  return (
    <MarketingLayout>
      <PricingSection defaultCompareOpen />

      <section className="mx-auto max-w-[1000px] px-4 py-14 sm:px-6">
        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-2">
            <h2 className="text-h3 text-[var(--ink)]">
              Early-access pricing &amp; billing
            </h2>
            <p className="text-body text-[var(--text-2)]">
              All paid plans include a straightforward monthly or annual option billed through Paddle (Merchant of Record), which automatically calculates regional sales tax, VAT, or GST on your invoice.
            </p>
          </div>
          <div className="space-y-2">
            <h2 className="text-h3 text-[var(--ink)]">
              No card required for Pro trial
            </h2>
            <p className="text-body text-[var(--text-2)]">
              Start a 14-day Pro trial with your email or Google account—zero payment method needed upfront. If your payment ever lapses after subscribing, your local files remain untouched and unlocked.
            </p>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap gap-4 border-t border-[var(--line)] pt-6 text-[14px] text-[var(--text-2)]">
          <Link to="/refunds" className="underline underline-offset-4 hover:text-[var(--ink)]">
            Refund &amp; cancellation policy
          </Link>
          <Link to="/terms" className="underline underline-offset-4 hover:text-[var(--ink)]">
            Terms of Service
          </Link>
          <Link to="/privacy" className="underline underline-offset-4 hover:text-[var(--ink)]">
            Privacy Policy
          </Link>
          <Link to="/subprocessors" className="underline underline-offset-4 hover:text-[var(--ink)]">
            Subprocessors
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
