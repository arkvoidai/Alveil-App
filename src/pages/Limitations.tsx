import { DocLayout, type DocSection } from '../components/layout/DocLayout';

const SECTIONS: DocSection[] = [
  { id: 'browser-memory', title: 'Browser memory & row ceilings' },
  { id: 'formulas-and-macros', title: 'Formulas, macros, and pivot tables' },
  { id: 'mobile-editing', title: 'Mobile viewport considerations' },
  { id: 'foundation-status', title: 'Current foundation status' },
];

export default function Limitations() {
  return (
    <DocLayout
      kicker="Limitations"
      title="Known Limitations"
      subtitle="An honest accounting of browser constraints, Excel compatibility boundaries, and what is still in build."
      updatedAt="December 2026"
      sections={SECTIONS}
    >
      <section id="browser-memory" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          1. Browser memory &amp; row ceilings
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Because ALVEIL never sends files to remote compute servers, total
          dataset capacity is bounded by your browser tab&apos;s available RAM.
          Typical laptops comfortably process tens to hundreds of thousands of
          rows; multi-million-row warehouse dumps belong in a SQL engine.
        </p>
      </section>

      <section id="formulas-and-macros" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          2. Formulas, macros, and pivot tables
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Workbook importers read cached cell values rather than re-executing
          Excel formulas, VBA macros, or dynamic pivot caches. When a formula
          cell relies on a cached value, ALVEIL records a{' '}
          <code>FORMULA_CACHED_VALUE</code> warning on import.
        </p>
      </section>

      <section id="mobile-editing" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          3. Mobile viewport considerations
        </h2>
        <p className="text-body text-[var(--text-2)]">
          Every route and control is responsive down to 360px with 44px+ tap
          targets and bottom sheets. However, wide multi-column reconciliation
          reviews remain far easier on a desktop or tablet screen.
        </p>
      </section>

      <section id="foundation-status" className="scroll-mt-24 space-y-3">
        <h2 className="text-h3 text-[var(--ink)]">
          4. Current foundation status
        </h2>
        <p className="text-body text-[var(--text-2)]">
          This milestone delivers the design system, motion primitives, typed
          domain model, worker contract, Supabase schema, and route
          architecture. File parsers, cleaning transforms, and the
          reconciliation engine are in build for upcoming releases.
        </p>
      </section>
    </DocLayout>
  );
}
