import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { SITE } from '../../config/site';
import { useSmoothScroll } from '../../design/motion';
import { ScrollProgress } from '../motion/ScrollProgress';
import { AlveilMark } from '../ui/AlveilMark';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Sheet } from '../ui/Sheet';

export interface MarketingLayoutProps {
  children: ReactNode;
  onOpenWaitlist?: () => void;
}

export function MarketingLayout({
  children,
  onOpenWaitlist,
}: MarketingLayoutProps) {
  useSmoothScroll(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="paper-canvas min-h-dvh flex flex-col text-[var(--ink)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-[var(--radius-control)] focus:bg-[var(--ink)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-medium focus:text-[var(--paper)]"
      >
        Skip to content
      </a>

      {/* Floating near-opaque top navigation */}
      <header className="sticky top-0 z-[var(--z-nav)] w-full">
        <div className="mx-auto max-w-[1280px] px-4 pt-3 sm:px-6">
          <div className="flex h-[56px] items-center justify-between gap-6 lg:gap-8 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--nav-bg)] px-4 sm:px-5 shadow-[var(--shadow-1)] backdrop-blur-[24px]">
            {/* Zone 1: Brand wordmark */}
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center gap-2.5 font-display text-[18px] font-semibold tracking-[-0.03em] text-[var(--ink)] whitespace-nowrap shrink-0"
            >
              <AlveilMark size={20} />
              <span>{SITE.name}</span>
            </Link>

            {/* Zone 2: Concise single-line navigation links */}
            <nav
              aria-label="Primary"
              className="hidden md:flex items-center gap-6 text-[14px] font-medium text-[var(--text-2)]"
            >
              {SITE.navLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    [
                      'relative py-1 whitespace-nowrap shrink-0 transition-colors hover:text-[var(--ink)]',
                      isActive ? 'text-[var(--ink)]' : '',
                    ].join(' ')
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span>{item.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-[var(--ink)]"
                        />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>

            {/* Zone 3: Single primary action + mobile sheet trigger */}
            <div className="flex items-center gap-2 shrink-0">
              <Link to="/app" className="hidden sm:inline-flex">
                <Button variant="primary" size="sm" shape="pill">
                  Open workbench
                </Button>
              </Link>
              <div className="md:hidden">
                <IconButton
                  aria-label="Open navigation menu"
                  variant="ghost"
                  shape="pill"
                  size="md"
                  onClick={() => setMobileMenuOpen(true)}
                  icon={<Menu className="h-5 w-5" />}
                />
              </div>
            </div>
          </div>
        </div>
        <ScrollProgress className="mt-1" />
      </header>

      <Sheet
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title={SITE.name}
        description={SITE.tagline}
        fullScreen
      >
        <nav aria-label="Mobile" className="mt-4 flex flex-col gap-1">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-[48px] items-center rounded-[var(--radius-control)] px-3 text-[16px] font-medium text-[var(--ink)] hover:bg-[var(--paper-2)]"
          >
            Overview
          </Link>
          {SITE.navLinks.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[48px] items-center rounded-[var(--radius-control)] px-3 text-[16px] font-medium text-[var(--ink)] hover:bg-[var(--paper-2)]"
            >
              {item.label}
            </Link>
          ))}
          <Link
            to="/privacy"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-[48px] items-center rounded-[var(--radius-control)] px-3 text-[16px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)]"
          >
            Privacy
          </Link>
          <Link
            to="/terms"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-[48px] items-center rounded-[var(--radius-control)] px-3 text-[16px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)]"
          >
            Terms
          </Link>
          <Link
            to="/sign-in"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-[48px] items-center rounded-[var(--radius-control)] px-3 text-[16px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)]"
          >
            Sign in
          </Link>
        </nav>

        <div className="mt-8 flex flex-col gap-3 border-t border-[var(--line)] pt-6">
          <Link to="/app" onClick={() => setMobileMenuOpen(false)}>
            <Button variant="primary" size="lg" shape="pill" className="w-full">
              Open workbench
            </Button>
          </Link>
          {onOpenWaitlist && (
            <Button
              variant="secondary"
              size="lg"
              shape="pill"
              className="w-full"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenWaitlist();
              }}
            >
              Join waitlist
            </Button>
          )}
        </div>
      </Sheet>

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-[var(--line)] bg-[var(--paper-2)]">
        <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:py-16">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-4 min-w-0">
              <Link
                to="/"
                className="inline-flex min-h-[44px] items-center gap-2.5 font-display text-[18px] font-semibold tracking-[-0.03em] text-[var(--ink)]"
              >
                <AlveilMark size={20} />
                <span>{SITE.name}</span>
              </Link>
              <p className="mt-3 max-w-[34ch] text-[14px] leading-relaxed text-[var(--text-2)]">
                {SITE.tagline}. Your spreadsheets stay in browser memory and never
                cross the network.
              </p>
              <p className="mt-4 text-[14px] text-[var(--text-3)]">
                Contact:{' '}
                <a
                  href={`mailto:${SITE.email}`}
                  className="inline-flex min-h-[44px] items-center text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
                >
                  {SITE.email}
                </a>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-8">
              {SITE.footerColumns.map((col) => (
                <div key={col.heading} className="min-w-0">
                  <h2 className="text-label-subtle">{col.heading}</h2>
                  <ul className="mt-3 flex flex-col gap-1">
                    {col.links.map((link) => (
                      <li key={link.to}>
                        <Link
                          to={link.to}
                          className="inline-flex min-h-[44px] items-center text-[14px] text-[var(--text-2)] transition-colors hover:text-[var(--ink)]"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[var(--line)] pt-6 text-[14px] text-[var(--text-3)] sm:flex-row sm:items-center sm:justify-between">
            <p>
              {SITE.name} by {SITE.publisher} · Built by {SITE.developer}
            </p>
            <p>{SITE.domain}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
