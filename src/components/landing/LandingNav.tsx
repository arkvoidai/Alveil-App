import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { AlveilMark } from '../ui/AlveilMark';
import { Button } from '../ui/Button';
import {
  DURATION,
  EASE_OUT,
  SPRING_SNAPPY,
  usePrefersReducedMotion,
} from '../../design/motion';

const NAV_LINKS = [
  { id: 'how-it-works', label: 'How it works' },
  { id: 'features', label: 'Features' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQ' },
] as const;

export function LandingNav() {
  const [navTheme, setNavTheme] = useState<'light' | 'dark'>('light');
  const [scrolled, setScrolled] = useState(false);
  const [activeId, setActiveId] = useState<string>('how-it-works');
  const [mobileOpen, setMobileOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (!mobileOpen) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  useEffect(() => {
    const updateScrollState = () => {
      const y = window.scrollY;
      setScrolled(y > 8);

      // Determine active section & adaptive nav theme from section positions
      const probeY = 44;
      const themedSections = Array.from(
        document.querySelectorAll<HTMLElement>('[data-theme]'),
      );
      let nextTheme: 'light' | 'dark' = 'light';
      for (const el of themedSections) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= probeY && rect.bottom > probeY) {
          const val = el.getAttribute('data-theme');
          if (val === 'dark' || val === 'light') {
            nextTheme = val;
          }
        }
      }
      setNavTheme(nextTheme);

      const navProbe = 160;
      let current = activeId;
      for (const link of NAV_LINKS) {
        const section = document.getElementById(link.id);
        if (section) {
          const rect = section.getBoundingClientRect();
          if (rect.top <= navProbe) {
            current = link.id;
          }
        }
      }
      setActiveId(current);
    };

    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState, { passive: true });

    const themedObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(() => updateScrollState(), {
            rootMargin: '-30px 0px -85% 0px',
            threshold: [0, 0.1],
          })
        : null;

    if (themedObserver) {
      document
        .querySelectorAll<HTMLElement>('[data-theme], section[id]')
        .forEach((el) => themedObserver.observe(el));
    }

    return () => {
      window.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      themedObserver?.disconnect();
    };
  }, [activeId]);

  const scrollToSection = (id: string) => {
    setMobileOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const isDark = navTheme === 'dark';

  return (
    <>
      <header
        data-surface={navTheme}
        className={[
          'fixed inset-x-0 top-0 z-[var(--z-nav)] h-[60px] px-4',
          'backdrop-blur-[24px] transition-[background-color,border-color,color] duration-300',
          isDark ? 'bg-[var(--nav-bg-dark)] text-[var(--text-on-dark)]' : 'bg-[var(--nav-bg)] text-[var(--ink)]',
          scrolled
            ? isDark
              ? 'border-b border-[var(--line-dark)]'
              : 'border-b border-[var(--line)]'
            : 'border-b border-transparent',
        ].join(' ')}
      >
        <div className="mx-auto flex h-full w-full max-w-[1240px] items-center justify-between gap-4">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({
                top: 0,
                behavior: reducedMotion ? 'auto' : 'smooth',
              });
            }}
            className={[
              'inline-flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-pill)] pr-2 font-display text-[17px] font-semibold tracking-tight transition-colors duration-300',
              isDark ? 'text-[var(--text-on-dark)]' : 'text-[var(--ink)]',
            ].join(' ')}
          >
            <AlveilMark size={22} surface={navTheme} />
            <span>Alveil</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 lg:flex"
          >
            {NAV_LINKS.map((link) => {
              const isActive = activeId === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => scrollToSection(link.id)}
                  className={[
                    'relative inline-flex min-h-[44px] items-center px-3.5 text-[14px] font-medium transition-colors duration-200 cursor-pointer rounded-[var(--radius-pill)]',
                    isDark
                      ? isActive
                        ? 'text-[var(--text-on-dark)]'
                        : 'text-[var(--text-on-dark-2)] hover:text-[var(--text-on-dark)]'
                      : isActive
                        ? 'text-[var(--ink)]'
                        : 'text-[var(--text-2)] hover:text-[var(--ink)]',
                  ].join(' ')}
                >
                  <span>{link.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="landing-nav-underline"
                      aria-hidden="true"
                      transition={
                        reducedMotion ? { duration: 0 } : SPRING_SNAPPY
                      }
                      className={[
                        'absolute bottom-2 left-3.5 right-3.5 h-[2px] rounded-full transition-colors duration-300',
                        isDark ? 'bg-[var(--lime)]' : 'bg-[var(--ink)]',
                      ].join(' ')}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <Link
              to="/sign-in"
              className={[
                'inline-flex min-h-[44px] items-center rounded-[var(--radius-pill)] px-3.5 text-[14px] font-medium transition-colors duration-200',
                isDark
                  ? 'text-[var(--text-on-dark-2)] hover:text-[var(--text-on-dark)]'
                  : 'text-[var(--text-2)] hover:text-[var(--ink)]',
              ].join(' ')}
            >
              Sign in
            </Link>
            <Button
              variant="primary"
              size="sm"
              shape="pill"
              surface={navTheme}
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
              chipArrow={!isDark}
              onClick={() => navigate('/app')}
            >
              Start free
            </Button>
          </div>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-sheet"
            onClick={() => setMobileOpen((prev) => !prev)}
            className={[
              'inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors duration-200 lg:hidden cursor-pointer',
              isDark
                ? 'border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)]'
                : 'border-[var(--line)] bg-[var(--white)] text-[var(--ink)]',
            ].join(' ')}
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            id="mobile-nav-sheet"
            data-surface="dark"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : DURATION.fast, ease: EASE_OUT }}
            className="fixed inset-0 z-[var(--z-modal)] flex h-dvh flex-col justify-between bg-[var(--ink)] px-5 pb-8 pt-4 text-[var(--text-on-dark)] lg:hidden"
          >
            <div className="flex h-[44px] items-center justify-between">
              <div className="inline-flex items-center gap-2.5 font-display text-[17px] font-semibold">
                <AlveilMark size={22} surface="dark" />
                <span>Alveil</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line-dark)] bg-[var(--graphite)] text-[var(--text-on-dark)] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile navigation links" className="flex flex-col gap-2 py-6">
              {NAV_LINKS.map((link, index) => (
                <motion.button
                  key={link.id}
                  type="button"
                  onClick={() => scrollToSection(link.id)}
                  initial={
                    reducedMotion
                      ? { opacity: 1, y: 0 }
                      : { opacity: 0, y: 16 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: reducedMotion ? 0 : DURATION.base,
                    delay: reducedMotion ? 0 : index * 0.05,
                    ease: EASE_OUT,
                  }}
                  className="flex min-h-[52px] items-center justify-between border-b border-[var(--line-dark)] text-left font-display text-[28px] font-semibold tracking-tight text-[var(--text-on-dark)] hover:text-[var(--lime)] cursor-pointer"
                >
                  <span>{link.label}</span>
                  <ArrowRight
                    className="h-5 w-5 text-[var(--text-on-dark-3)]"
                    aria-hidden="true"
                  />
                </motion.button>
              ))}
              <motion.div
                initial={
                  reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 }
                }
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: reducedMotion ? 0 : DURATION.base,
                  delay: reducedMotion ? 0 : NAV_LINKS.length * 0.05,
                  ease: EASE_OUT,
                }}
                className="pt-3"
              >
                <Link
                  to="/sign-in"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-[44px] items-center text-[16px] font-medium text-[var(--text-on-dark-2)] hover:text-[var(--text-on-dark)]"
                >
                  Sign in to your account
                </Link>
              </motion.div>
            </nav>

            <Button
              variant="primary"
              surface="dark"
              size="lg"
              shape="pill"
              className="w-full"
              trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setMobileOpen(false);
                navigate('/app');
              }}
            >
              Start free
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
