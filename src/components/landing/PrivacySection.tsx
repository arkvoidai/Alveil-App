import { Link } from 'react-router-dom';
import { ArrowRight, FileSpreadsheet, ServerOff, ShieldCheck } from 'lucide-react';
import { SITE } from '../../config/site';
import { Reveal } from '../motion/Reveal';
import { Card } from '../ui/Card';

export function PrivacySection() {
  return (
    <section
      id="privacy"
      className="py-[clamp(80px,12vw,180px)] scroll-mt-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-6">
        <Reveal>
          <p className="text-label-subtle">Privacy</p>
          <h2 className="mt-3 max-w-[18ch] text-h2 text-[var(--ink)]">
            Your files never leave this tab.
          </h2>
          <p className="mt-3 max-w-[54ch] text-[16px] leading-relaxed text-[var(--text-2)]">
            ALVEIL executes inside isolated browser Web Workers. There is no
            spreadsheet upload endpoint, no background training pipeline, and no
            hidden copy of your ledger on our servers.
          </p>
        </Reveal>

        {/* Browser-boundary diagram */}
        <Reveal delayMs={80}>
          <Card radius="lg" elevation={2} padding="lg" className="mt-10">
            <div className="grid items-center gap-6 lg:grid-cols-12">
              {/* Browser window frame */}
              <div className="min-w-0 lg:col-span-8 rounded-[var(--radius-card)] border-2 border-dashed border-[var(--line-strong)] bg-[var(--paper-2)] p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--line-strong)]" aria-hidden="true" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--line-strong)]" aria-hidden="true" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--line-strong)]" aria-hidden="true" />
                    <span className="ml-2 truncate font-mono text-[12px] text-[var(--text-3)]">
                      alveil.arkvoid.com · Local Browser Tab
                    </span>
                  </div>
                  <span className="font-mono text-[12px] text-[var(--cat-match-ink)] shrink-0">
                    Isolated RAM
                  </span>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] p-4">
                    <FileSpreadsheet className="h-5 w-5 text-[var(--ink)]" aria-hidden="true" />
                    <p className="mt-2.5 text-[14px] font-medium text-[var(--ink)]">
                      Source file
                    </p>
                    <p className="mt-0.5 font-mono text-[12px] text-[var(--text-3)]">
                      CSV / XLSX bytes
                    </p>
                  </div>

                  <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--ink)] bg-[var(--ink)] p-4 text-[var(--text-on-dark)]">
                    <ShieldCheck className="h-5 w-5 text-[var(--lime)]" aria-hidden="true" />
                    <p className="mt-2.5 text-[14px] font-medium text-[var(--text-on-dark)]">
                      ALVEIL engine
                    </p>
                    <p className="mt-0.5 font-mono text-[12px] text-[var(--text-on-dark-2)]">
                      Web Worker thread
                    </p>
                  </div>

                  <div className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--white)] p-4">
                    <FileSpreadsheet className="h-5 w-5 text-[var(--cat-match-ink)]" aria-hidden="true" />
                    <p className="mt-2.5 text-[14px] font-medium text-[var(--ink)]">
                      Exported report
                    </p>
                    <p className="mt-0.5 font-mono text-[12px] text-[var(--text-3)]">
                      Saved to disk
                    </p>
                  </div>
                </div>
              </div>

              {/* Crossed-out boundary + external server */}
              <div className="min-w-0 flex flex-col items-center justify-center gap-4 lg:col-span-4">
                <div className="flex items-center gap-3 text-[var(--cat-only-a-ink)]">
                  <svg
                    width="64"
                    height="24"
                    viewBox="0 0 64 24"
                    fill="none"
                    aria-hidden="true"
                  >
                    <line
                      x1="4"
                      y1="12"
                      x2="58"
                      y2="12"
                      stroke="var(--line-strong)"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="24"
                      y1="4"
                      x2="40"
                      y2="20"
                      stroke="var(--cat-only-a-ink)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <line
                      x1="40"
                      y1="4"
                      x2="24"
                      y2="20"
                      stroke="var(--cat-only-a-ink)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="text-[14px] font-medium">
                    No file transfer
                  </span>
                </div>

                <div className="w-full max-w-[260px] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-4 text-center">
                  <ServerOff
                    className="mx-auto h-5 w-5 text-[var(--text-3)]"
                    aria-hidden="true"
                  />
                  <p className="mt-2 text-[14px] font-medium text-[var(--ink)]">
                    Remote servers
                  </p>
                  <p className="mt-1 text-[14px] text-[var(--text-2)]">
                    Never receive spreadsheet rows or cell values.
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </Reveal>

        {/* Three honest columns */}
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          <Reveal delayMs={40} className="min-w-0">
            <Card radius="md" elevation={1} padding="md" className="h-full">
              <p className="text-label-subtle">Stays in your browser</p>
              <h3 className="mt-2 text-[18px] font-medium text-[var(--ink)]">
                What stays local
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-2)]">
                Uploaded CSV and XLSX bytes, parsed tables, cleaning steps,
                validation issues, comparison matches, and exported
                workbooks stay strictly inside browser memory.
              </p>
            </Card>
          </Reveal>

          <Reveal delayMs={100} className="min-w-0">
            <Card radius="md" elevation={1} padding="md" className="h-full">
              <p className="text-label-subtle">Optional &amp; deletable</p>
              <h3 className="mt-2 text-[18px] font-medium text-[var(--ink)]">
                What is stored if you choose to
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-2)]">
                Waitlist emails, magic-link accounts, and saved rule JSON
                configurations (column rules only). Clear local state by closing
                the tab, or request account deletion anytime at{' '}
                <a
                  href={`mailto:${SITE.email}`}
                  className="text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
                >
                  {SITE.email}
                </a>
                .
              </p>
            </Card>
          </Reveal>

          <Reveal delayMs={160} className="min-w-0">
            <Card radius="md" elevation={1} padding="md" className="h-full">
              <p className="text-label-subtle">Hard boundary</p>
              <h3 className="mt-2 text-[18px] font-medium text-[var(--ink)]">
                What we never collect
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-2)]">
                Cell values, file contents, invoice totals, customer rosters, or
                exported reports. Client-side guards reject any saved step payload
                that resembles row data.
              </p>
            </Card>
          </Reveal>
        </div>

        <Reveal delayMs={180}>
          <div className="mt-7">
            <Link
              to="/security"
              className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-medium text-[var(--ink)] underline decoration-[var(--line-strong)] underline-offset-4 hover:decoration-[var(--ink)]"
            >
              <span>Read the security overview</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
