import { lazy, Suspense, useState } from 'react';
import { useSmoothScroll } from '../design/motion';
import { HeroSection } from '../components/landing/HeroSection';
import { LandingFooter } from '../components/landing/LandingFooter';
import { LandingNav } from '../components/landing/LandingNav';
import { Skeleton } from '../components/ui/Skeleton';

const ProblemSection = lazy(() =>
  import('../components/landing/ProblemSection').then((m) => ({
    default: m.ProblemSection,
  })),
);
const WorkflowSection = lazy(() =>
  import('../components/landing/WorkflowSection').then((m) => ({
    default: m.WorkflowSection,
  })),
);
const FeaturesBentoSection = lazy(() =>
  import('../components/landing/FeaturesBentoSection').then((m) => ({
    default: m.FeaturesBentoSection,
  })),
);
const LiveDemoSection = lazy(() =>
  import('../components/landing/LiveDemoSection').then((m) => ({
    default: m.LiveDemoSection,
  })),
);
const UseCasesSection = lazy(() =>
  import('../components/landing/UseCasesSection').then((m) => ({
    default: m.UseCasesSection,
  })),
);
const PrivacySection = lazy(() =>
  import('../components/landing/PrivacySection').then((m) => ({
    default: m.PrivacySection,
  })),
);
const PricingSection = lazy(() =>
  import('../components/landing/PricingSection').then((m) => ({
    default: m.PricingSection,
  })),
);
const FaqSection = lazy(() =>
  import('../components/landing/FaqSection').then((m) => ({
    default: m.FaqSection,
  })),
);
const FinalCtaSection = lazy(() =>
  import('../components/landing/FinalCtaSection').then((m) => ({
    default: m.FinalCtaSection,
  })),
);
const WaitlistModal = lazy(() =>
  import('../components/WaitlistModal').then((m) => ({
    default: m.WaitlistModal,
  })),
);

function SectionSkeleton() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 py-20 sm:px-6">
      <Skeleton className="h-4 w-32" rounded="pill" />
      <Skeleton className="mt-4 h-12 w-2/3" rounded="card" />
      <Skeleton className="mt-8 h-48 w-full" rounded="card" />
    </div>
  );
}

export default function Landing() {
  useSmoothScroll(true);
  const [waitlistState, setWaitlistState] = useState<{
    open: boolean;
    source: string;
  }>({ open: false, source: 'landing' });

  const openWaitlist = (source = 'landing') => {
    setWaitlistState({ open: true, source });
  };

  return (
    <div className="paper-canvas min-h-dvh flex flex-col overflow-x-clip text-[var(--ink)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-[var(--radius-control)] focus:bg-[var(--ink)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-medium focus:text-[var(--paper)]"
      >
        Skip to content
      </a>

      <LandingNav onOpenWaitlist={() => openWaitlist('nav')} />

      <main id="main-content" className="flex-1">
        <HeroSection />

        <Suspense fallback={<SectionSkeleton />}>
          <ProblemSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <WorkflowSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <FeaturesBentoSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <LiveDemoSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <UseCasesSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <PrivacySection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <PricingSection onOpenWaitlist={(src) => openWaitlist(src)} />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <FaqSection />
        </Suspense>

        <Suspense fallback={<SectionSkeleton />}>
          <FinalCtaSection onOpenWaitlist={(src) => openWaitlist(src)} />
        </Suspense>
      </main>

      <LandingFooter />

      {waitlistState.open && (
        <Suspense fallback={null}>
          <WaitlistModal
            open={waitlistState.open}
            onClose={() => setWaitlistState((s) => ({ ...s, open: false }))}
            source={waitlistState.source}
          />
        </Suspense>
      )}
    </div>
  );
}
