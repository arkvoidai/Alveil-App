import { lazy, Suspense, useRef, useState } from 'react';
import { useScroll, useTransform } from 'motion/react';
import {
  useIsDesktopViewport,
  usePrefersReducedMotion,
  useSmoothScroll,
} from '../design/motion';
import { HeroSection } from '../components/landing/HeroSection';
import { LandingNav } from '../components/landing/LandingNav';
import { Skeleton } from '../components/ui/Skeleton';

const FileTypesSection = lazy(() =>
  import('../components/landing/FileTypesSection').then((m) => ({
    default: m.FileTypesSection,
  })),
);
const HowItWorksSection = lazy(() =>
  import('../components/landing/HowItWorksSection').then((m) => ({
    default: m.HowItWorksSection,
  })),
);
const StatementSection = lazy(() =>
  import('../components/landing/StatementSection').then((m) => ({
    default: m.StatementSection,
  })),
);
const LiveDemoSection = lazy(() =>
  import('../components/landing/LiveDemoSection').then((m) => ({
    default: m.LiveDemoSection,
  })),
);
const FeaturesSection = lazy(() =>
  import('../components/landing/FeaturesSection').then((m) => ({
    default: m.FeaturesSection,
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
const LandingFooter = lazy(() =>
  import('../components/landing/LandingFooter').then((m) => ({
    default: m.LandingFooter,
  })),
);
const WaitlistModal = lazy(() =>
  import('../components/WaitlistModal').then((m) => ({
    default: m.WaitlistModal,
  })),
);

function LightSectionSkeleton() {
  return (
    <div
      data-theme="light"
      className="mx-auto max-w-[1240px] px-4 py-16 sm:px-6"
    >
      <Skeleton className="h-10 w-2/3" rounded="card" />
      <Skeleton className="mt-6 h-44 w-full" rounded="card" />
    </div>
  );
}

function DarkSectionSkeleton() {
  return (
    <div
      data-theme="dark"
      className="mx-auto max-w-[1240px] px-4 py-16 sm:px-6"
    >
      <div className="h-10 w-2/3 rounded-[var(--radius-card)] bg-[var(--graphite)]" />
      <div className="mt-6 h-44 w-full rounded-[var(--radius-card)] bg-[var(--graphite)]" />
    </div>
  );
}

export default function Landing() {
  useSmoothScroll(true);
  const reducedMotion = usePrefersReducedMotion();
  const isDesktop = useIsDesktopViewport();
  const heroWrapRef = useRef<HTMLDivElement | null>(null);

  const [waitlistState, setWaitlistState] = useState<{
    open: boolean;
    source: string;
  }>({ open: false, source: 'landing' });

  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroWrapRef,
    offset: ['start start', 'end start'],
  });

  const enableParallax = isDesktop && !reducedMotion;
  const heroParallaxY = useTransform(
    heroScrollProgress,
    [0, 1],
    enableParallax ? ['0%', '-12%'] : ['0%', '0%'],
  );
  const heroParallaxOpacity = useTransform(
    heroScrollProgress,
    [0, 1],
    enableParallax ? [1, 0.72] : [1, 1],
  );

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

      <LandingNav />

      <main id="main-content" className="flex-1">
        {/* Light Opening Zone */}
        <div ref={heroWrapRef} data-theme="light">
          <HeroSection
            parallaxY={heroParallaxY}
            parallaxOpacity={heroParallaxOpacity}
          />
        </div>

        <Suspense fallback={<LightSectionSkeleton />}>
          <FileTypesSection />
        </Suspense>

        <Suspense fallback={<LightSectionSkeleton />}>
          <HowItWorksSection />
        </Suspense>

        {/* Dark Curtain Transition Zone */}
        <div
          data-theme="dark"
          data-surface="dark"
          className="relative z-10 -mt-10 rounded-t-[40px] bg-[var(--ink)] text-[var(--text-on-dark)]"
        >
          <Suspense fallback={<DarkSectionSkeleton />}>
            <StatementSection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <LiveDemoSection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <FeaturesSection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <UseCasesSection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <PrivacySection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <PricingSection onOpenWaitlist={openWaitlist} />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <FaqSection />
          </Suspense>

          <Suspense fallback={<DarkSectionSkeleton />}>
            <FinalCtaSection onOpenWaitlist={openWaitlist} />
          </Suspense>
        </div>
      </main>

      <Suspense fallback={<DarkSectionSkeleton />}>
        <LandingFooter />
      </Suspense>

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
