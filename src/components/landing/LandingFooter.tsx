import { Link } from 'react-router-dom';
import { SITE } from '../../config/site';
import { AlveilMark } from '../ui/AlveilMark';

export function LandingFooter() {
  return (
    <footer
      data-theme="dark"
      data-surface="dark"
      className="relative overflow-hidden border-t border-[var(--line-dark)] bg-[var(--ink)] px-4 pt-16 text-[var(--text-on-dark)] sm:px-6 sm:pt-20"
    >
      <div className="mx-auto max-w-[1240px]">
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          {/* Product */}
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-[var(--text-on-dark)]">
              Product
            </h3>
            <ul className="mt-3 flex flex-col gap-1 text-[14px] text-[var(--text-on-dark-2)]">
              <li>
                <a
                  href="#how-it-works"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  How it works
                </a>
              </li>
              <li>
                <a
                  href="#features"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Features
                </a>
              </li>
              <li>
                <a
                  href="#pricing"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Pricing
                </a>
              </li>
              <li>
                <Link
                  to="/app"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--lime)]"
                >
                  Open workbench
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources */}
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-[var(--text-on-dark)]">
              Resources
            </h3>
            <ul className="mt-3 flex flex-col gap-1 text-[14px] text-[var(--text-on-dark-2)]">
              <li>
                <Link
                  to="/help"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Documentation &amp; Help
                </Link>
              </li>
              <li>
                <Link
                  to="/formats"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Supported Formats
                </Link>
              </li>
              <li>
                <Link
                  to="/limitations"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Limitations
                </Link>
              </li>
              <li>
                <Link
                  to="/changelog"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Changelog
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-[var(--text-on-dark)]">
              Legal
            </h3>
            <ul className="mt-3 flex flex-col gap-1 text-[14px] text-[var(--text-on-dark-2)]">
              <li>
                <Link
                  to="/privacy"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Terms of Use
                </Link>
              </li>
              <li>
                <Link
                  to="/security"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Security Overview
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact */}
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-[var(--text-on-dark)]">
              Contact
            </h3>
            <ul className="mt-3 flex flex-col gap-1 text-[14px] text-[var(--text-on-dark-2)]">
              <li>
                <a
                  href={`mailto:${SITE.email}`}
                  className="inline-flex min-h-[36px] items-center break-all hover:text-[var(--lime)]"
                >
                  {SITE.email}
                </a>
              </li>
              <li>
                <Link
                  to="/sign-in"
                  className="inline-flex min-h-[36px] items-center hover:text-[var(--text-on-dark)]"
                >
                  Sign in
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-[var(--line-dark)] pt-6 text-[13px] text-[var(--text-on-dark-3)] sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-2 text-[var(--text-on-dark-2)]">
            <AlveilMark size={18} surface="dark" />
            <span>
              Made by {SITE.developer}. An {SITE.publisher} product. {SITE.year}.
            </span>
          </div>
          <span>{SITE.domain}</span>
        </div>
      </div>

      {/* Oversized faint wordmark cropped cleanly at bottom edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none mx-auto mt-8 max-w-[1240px] select-none overflow-hidden"
      >
        <div className="-mb-[0.18em] text-center font-display text-[clamp(5.5rem,21vw,18rem)] font-semibold leading-[0.82] tracking-[-0.055em] text-[var(--text-on-dark)]/[0.06]">
          Alveil
        </div>
      </div>
    </footer>
  );
}
