import { DocLayout, type DocSection } from '../components/layout/DocLayout';

const SECTIONS: DocSection[] = [
  { id: 'release-01', title: 'Foundation & ALVEIL Mono' },
  { id: 'roadmap', title: 'Upcoming milestones (in build)' },
];

export default function Changelog() {
  return (
    <DocLayout
      kicker="Changelog"
      title="Changelog"
      subtitle="Recorded releases and active build milestones for ALVEIL."
      updatedAt="December 2026"
      sections={SECTIONS}
    >
      <section id="release-01" className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-[14px] text-[var(--text-3)]">
          <span>Release 01</span>
          <span aria-hidden="true">·</span>
          <span>December 2026</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[var(--ink)]">Shipped</span>
        </div>
        <h2 className="text-h3 text-[var(--ink)]">
          Foundation, Design System &amp; Architecture
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            Implemented ALVEIL Paper token system (<code>tokens.css</code>,{' '}
            <code>typography.css</code>, hatch category classes, static 3%
            paper texture).
          </li>
          <li>
            Built nine composable motion primitives (<code>Reveal</code>,{' '}
            <code>TextLines</code>, <code>CountUp</code>, <code>Magnetic</code>,{' '}
            <code>Spotlight</code>, <code>Tilt</code>, <code>Marquee</code>,{' '}
            <code>ScrollProgress</code>, <code>PageTransition</code>) with
            reduced-motion and fine-pointer Lenis support.
          </li>
          <li>
            Built accessible UI kit with desktop Modal / mobile drag-to-dismiss
            Sheet, keyboard Tabs, Segmented controls, Tooltips, and Toasts.
          </li>
          <li>
            Defined strict domain types and discriminated Web Worker contract in{' '}
            <code>src/engine/types.ts</code>.
          </li>
          <li>
            Configured Supabase schema with RLS for waitlist, profiles, and
            configuration-only recipes, plus magic-link sign-in and waitlist
            modal.
          </li>
        </ul>
      </section>

      <section id="roadmap" className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-[14px] text-[var(--text-3)]">
          <span>Releases 02 – 05</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[var(--lime-deep)]">In build</span>
        </div>
        <h2 className="text-h3 text-[var(--ink)]">Upcoming build sequence</h2>
        <ul className="list-disc space-y-2 pl-5 text-body text-[var(--text-2)]">
          <li>
            <strong>Release 02 (In build):</strong> Full editorial landing page
            with interactive reconciliation specimen.
          </li>
          <li>
            <strong>Release 03 (In build):</strong> Local CSV/TSV/XLSX Web
            Worker importer and virtualized grid explorer.
          </li>
          <li>
            <strong>Release 04 (In build):</strong> Column cleaning pipeline,
            type inference overrides, and validation rules.
          </li>
          <li>
            <strong>Release 05 (In build):</strong> Two-sheet key mapping,
            tolerance matching, reconciliation review, and audited export.
          </li>
        </ul>
      </section>
    </DocLayout>
  );
}
