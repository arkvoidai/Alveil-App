import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { MarketingLayout } from '../components/layout/MarketingLayout';
import { Button, EmptyState } from '../components/ui';

export default function NotFound() {
  return (
    <MarketingLayout>
      <section className="mx-auto max-w-[720px] px-4 py-20 sm:px-6">
        <p className="text-label-subtle text-center">Page not found</p>
        <h1 className="mt-3 text-center text-h2 text-[var(--ink)]">
          This page does not exist.
        </h1>
        <EmptyState
          className="mt-8"
          icon={<Compass className="h-5 w-5" />}
          title="Return to known routes"
          description="Check the URL or jump directly to the ALVEIL overview or local workbench."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/">
                <Button variant="secondary" size="md" shape="pill">
                  Go home
                </Button>
              </Link>
              <Link to="/app">
                <Button variant="primary" size="md" shape="pill">
                  Open workbench
                </Button>
              </Link>
            </div>
          }
        />
      </section>
    </MarketingLayout>
  );
}
