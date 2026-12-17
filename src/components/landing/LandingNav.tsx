import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, useMotionValueEvent, useScroll } from 'motion/react';
import { Menu } from 'lucide-react';
import { SITE } from '../../config/site';
import {
  EASE_OUT,
  SPRING_SNAPPY,
  usePrefersReducedMotion,
} from '../../design/motion';
import { ScrollProgress } from '../motion/ScrollProgress';
import { AlveilMark } from '../ui/AlveilMark';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Sheet } from '../ui/Sheet';

export interface LandingNavLink {
  id: string;
  label: string;
}

const LANDING_SECTIONS: LandingNavLink[] = [
  { id: 'workflow', label: 'Workflow' },
  { id: 'features', label: 'Features' },
  { id: 'use-cases', label: 'Use cases' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQ' },
];

export interface LandingNavProps {
  onOpenWaitlist: () => void;
}

export function LandingNav({ onOpenWaitlist }: LandingNavProps) {
  const { scrollY } = useScroll();
  const reducedMotion = usePrefersReducedMotion();
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [activeId, setActiveId] = useState<string>('workflow');
  const [mobileOpen, setMobileOpen] = useState(false);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    setScrolled(latest > 36);
  });

  // Track active section in view
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-28% 0px -55% 0px',
        threshold: [0.1, 0.35, 0.6],
      },
    );

    const elements = LANDING_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  const scrollToSection = (id: string) => {
    setActiveId(id);
    setMobileOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  return (
    <>
      <header className="fixed inset-x-0 top-[14px] z-[var(--z-nav)] px-4 sm:px-6 pointer-events-none">
        <div className="mx-auto max-w-[1240px] flex flex-col items-center">
          <motion.div
            animate={
              reducedMotion
                ? undefined
                : {
                    scale: scrolled ? 0.985 : 1,
                  }
            }
            transition={SPRING_SNAPPY}
            className={[
              'pointer-events-auto flex h-[56px] w-full items-center justify-between gap-4 lg:gap-8 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--nav-bg)] px-3.5 sm:px-5 backdrop-blur-[24px] transition-shadow duration-200',
              scrolled ? 'shadow-[var(--shadow-2)]' : 'shadow-[var(--shadow-1)]',
            ].join(' ')}
          >
            {/* Left: ALVEIL wordmark + two-square mark */}
            <Link
              to="/"
              onClick={() => {
                window.scrollTo({
                  top: 0,
                  behavior: reducedMotion ? 'auto' : 'smooth',
                });
              }}
              className="inline-flex min-h-[44px] items-center gap-2.5 font-display text-[18px] font-semibold tracking-[-0.03em] text-[var(--ink)] whitespace-nowrap shrink-0"
            >
              <AlveilMark size={20} />
              <span>{SITE.name}</span>
            </Link>

            {/* Centre: 6 section links with layoutId active indicator */}
            <nav
              aria-label="Page sections"
              className="hidden lg:flex items-center gap-1 text-[14px] font-medium text-[var(--text-2)]"
            >
              {LANDING_SECTIONS.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    className={[
                      'relative min-h-[38px] rounded-[var(--radius-pill)] px-3 py-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]',
                      isActive
                        ? 'text-[var(--ink)]'
                        : 'text-[var(--text-2)] hover:text-[var(--ink)]',
                    ].join(' ')}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="landing-nav-indicator"
                        aria-hidden="true"
                        transition={
                          reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                        }
                        className="absolute inset-0 rounded-[var(--radius-pill)] bg-[var(--paper-2)] border border-[var(--line)]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Sign in ghost + Open the workbench primary */}
            <div className="flex items-center gap-2 shrink-0">
              <Link to="/sign-in" className="hidden sm:inline-flex">
                <Button variant="ghost" size="sm" shape="pill">
                  Sign in
                </Button>
              </Link>
              <Link to="/app" className="hidden sm:inline-flex">
                <Button variant="primary" size="sm" shape="pill">
                  Open the workbench
                </Button>
              </Link>
              <div className="lg:hidden">
                <IconButton
                  aria-label="Open navigation menu"
                  variant="ghost"
                  shape="pill"
                  size="md"
                  onClick={() => setMobileOpen(true)}
                  icon={<Menu className="h-5 w-5" />}
                />
              </div>
            </div>
          </motion.div>

          {/* Thin progress bar under the nav */}
          <div className="w-[calc(100%-40px)] max-w-[1160px] overflow-hidden rounded-full">
            <ScrollProgress className="mt-1" />
          </div>
        </div>
      </header>

      {/* Mobile full-screen sheet with 60ms staggered display links */}
      <Sheet
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title={SITE.name}
        fullScreen
      >
        <nav aria-label="Mobile sections" className="mt-4 flex flex-col gap-1">
          {LANDING_SECTIONS.map((item, idx) => (
            <motion.button
              key={item.id}
              type="button"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reducedMotion ? 0.12 : 0.28,
                delay: reducedMotion ? 0 : idx * 0.06,
                ease: EASE_OUT,
              }}
              onClick={() => scrollToSection(item.id)}
              className="flex min-h-[52px] items-center justify-between rounded-[var(--radius-control)] px-3 text-left font-display text-[24px] font-medium tracking-tight text-[var(--ink)] hover:bg-[var(--paper-2)] cursor-pointer"
            >
              <span>{item.label}</span>
            </motion.button>
          ))}
        </nav>

        <div className="mt-8 flex flex-col gap-3 border-t border-[var(--line)] pt-6">
          <Link to="/app" onClick={() => setMobileOpen(false)}>
            <Button variant="primary" size="lg" shape="pill" className="w-full">
              Open the workbench
            </Button>
          </Link>
          <div className="grid grid-cols-2 gap-2.5">
            <Link to="/sign-in" onClick={() => setMobileOpen(false)}>
              <Button
                variant="secondary"
                size="lg"
                shape="pill"
                className="w-full"
              >
                Sign in
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="lg"
              shape="pill"
              className="w-full"
              onClick={() => {
                setMobileOpen(false);
                onOpenWaitlist();
              }}
            >
              Join waitlist
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
