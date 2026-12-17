import { Link } from 'react-router-dom';
import { SITE } from '../../config/site';
import { AlveilMark } from '../ui/AlveilMark';

export function LandingFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-[var(--line)] bg-[var(--paper-2)]">
      <div className="mx-auto max-w-[1240px] px-5 pt-14 pb-24 sm:px-6 sm:pb-32">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {/* Column 1: Product */}
          <div className="min-w-0">
            <p className="text-label-subtle">Product</p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              <li>
                <Link
                  to="/app"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Workbench
                </Link>
              </li>
              <li>
                <a
                  href="#workflow"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Workflow
                </a>
              </li>
              <li>
                <a
                  href="#features"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Capabilities
                </a>
              </li>
              <li>
                <a
                  href="#pricing"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Pricing
                </a>
              </li>
            </ul>
          </div>

          {/* Column 2: Resources */}
          <div className="min-w-0">
            <p className="text-label-subtle">Resources</p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              <li>
                <Link
                  to="/help"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Help
                </Link>
              </li>
              <li>
                <Link
                  to="/formats"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Formats
                </Link>
              </li>
              <li>
                <Link
                  to="/limitations"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Limitations
                </Link>
              </li>
              <li>
                <Link
                  to="/changelog"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Changelog
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal */}
          <div className="min-w-0">
            <p className="text-label-subtle">Legal</p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              <li>
                <Link
                  to="/privacy"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Privacy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Terms
                </Link>
              </li>
              <li>
                <Link
                  to="/security"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Security
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4: Contact */}
          <div className="min-w-0">
            <p className="text-label-subtle">Contact</p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              <li>
                <a
                  href={`mailto:${SITE.email}`}
                  className="inline-flex min-h-[44px] items-center text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
                >
                  {SITE.email}
                </a>
              </li>
              <li>
                <Link
                  to="/sign-in"
                  className="inline-flex min-h-[44px] items-center text-[var(--text-2)] hover:text-[var(--ink)]"
                >
                  Sign in
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-[var(--line)] pt-6 text-[14px] text-[var(--text-3)] sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-2">
            <AlveilMark size={16} />
            <span>
              Developed by {SITE.developer} · An {SITE.publisher} product ·{' '}
              {SITE.year}
            </span>
          </div>
          <span>{SITE.domain}</span>
        </div>
      </div>

      {/* Giant faint ALVEIL wordmark cropped cleanly at bottom edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden text-center leading-none"
      >
        <span className="block translate-y-[26%] font-display text-[clamp(4.5rem,18vw,15rem)] font-semibold tracking-[-0.05em] text-[var(--ink)]/[0.045]">
          {SITE.name}
        </span>
      </div>
    </footer>
  );
}
