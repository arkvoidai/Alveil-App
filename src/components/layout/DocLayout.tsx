import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { MarketingLayout } from './MarketingLayout';

export interface DocSection {
  id: string;
  title: string;
}

export interface DocLayoutProps {
  kicker: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  notice?: string;
  sections: DocSection[];
  children: ReactNode;
}

export function DocLayout({
  kicker,
  title,
  subtitle,
  updatedAt,
  notice,
  sections,
  children,
}: DocLayoutProps) {
  return (
    <MarketingLayout>
      <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6 lg:py-16">
        <div className="mb-8">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-2 text-[14px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to ALVEIL</span>
          </Link>
        </div>

        <header className="border-b border-[var(--line)] pb-8">
          <p className="text-label-subtle">{kicker}</p>
          <h1 className="mt-3 text-display-l text-[var(--ink)]">{title}</h1>
          <p className="mt-4 prose-measure text-[17px] leading-relaxed text-[var(--text-2)]">
            {subtitle}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[var(--text-3)]">
            <span>Updated {updatedAt}</span>
            {notice && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--text-2)]">{notice}</span>
              </>
            )}
          </div>
        </header>

        <div className="mt-10 grid gap-10 lg:grid-cols-12">
          {/* Sticky Table of Contents on desktop; inline index on mobile */}
          <aside className="min-w-0 lg:col-span-4">
            <nav
              aria-label="Table of contents"
              className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--white)] p-5 shadow-[var(--shadow-1)] lg:sticky lg:top-24"
            >
              <p className="text-label-subtle">Contents</p>
              <ul className="mt-3 flex flex-col gap-1">
                {sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="flex min-h-[44px] items-center rounded-[12px] px-3 text-[14px] text-[var(--text-2)] transition-colors hover:bg-[var(--paper-2)] hover:text-[var(--ink)]"
                    >
                      <span>{section.title}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <article className="min-w-0 prose-measure space-y-10 lg:col-span-8">
            {children}
          </article>
        </div>
      </div>
    </MarketingLayout>
  );
}
