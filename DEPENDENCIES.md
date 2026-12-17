# ALVEIL Dependencies

All application stack dependencies are tracked in `package.json`, verified against installed packages in `node_modules`.

## Runtime Dependencies

| Package | Version | Licence | Maintenance / Security Status | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `react` | `19.3.1` | MIT | Actively maintained (Meta / React core) | UI component runtime |
| `react-dom` | `19.3.1` | MIT | Actively maintained (Meta / React core) | Browser DOM renderer |
| `react-router-dom` | `7.18.8` | MIT | Actively maintained | Client-side routing & lazy route loading |
| `motion` | `15.0.3` | MIT | Actively maintained | Declarative animations, springs, and gestures |
| `lenis` | `1.3.31` | MIT | Actively maintained | Smooth wheel scrolling on fine-pointer devices |
| `zustand` | `5.1.0` | MIT | Actively maintained | In-memory workbench state store & toast store |
| `lucide-react` | `0.546.0` | ISC | Actively maintained | Accessible SVG UI icons |
| `@supabase/supabase-js` | `2.120.1` | MIT | Actively maintained | Optional magic-link auth, waitlist, and recipe sync |
| `papaparse` | `5.7.2` | MIT | Actively maintained (`>= 5.7.1` resolves `CVE-2026-127056`) | Off-thread chunked CSV/TSV parsing with raw string fidelity |
| `@tanstack/react-virtual` | `3.15.3` | MIT | Actively maintained | Virtualized row scrolling in Data Explorer (smooth at 100k rows) |
| `fflate` | `0.8.4` | MIT | Actively maintained (resolves `CVE-2026-45820`, `CVE-2026-142183`) | Lightweight compression & OOXML post-processing utility (frozen headers, styles, text `@` format) |
| `xlsx` | `0.20.3` (SheetJS CE) | Apache-2.0 | Official SheetJS CE `0.20.3` | Bundled offline XLSX parser & writer preserving cached values, formatted text, and formulas |
| `zod` | `^4.6.7` | MIT | Actively maintained | Schema validation & 4-part `PlatformError` config guards in `OperationRegistry` |
| `decimal.js` | `^10.6.0` | MIT | Actively maintained | Exact arbitrary-precision base-10 arithmetic inside pure ES2022 `src/core` |

## Development & Test Toolchain

| Package | Version | Licence | Maintenance Status | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `vite` | `8.4.4` | MIT | Actively maintained | ESM dev server, module worker bundler, and production build |
| `tailwindcss` | `4.3.5` | MIT | Actively maintained | Utility-first CSS bound to `tokens.css` variables |
| `@tailwindcss/vite` | `4.3.5` | MIT | Actively maintained | Vite integration for Tailwind CSS |
| `typescript` | `7.0.2` | Apache-2.0 | Actively maintained | Strict static type checking (`tsconfig.json` & `tsconfig.core.json`) |
| `eslint` | `^10.17.0` | MIT | Actively maintained | Static import & global boundary enforcement (`src/core/**`) |
| `vitest` | `5.1.2` | MIT | Actively maintained | Unit & property test runner for core platform, engines, and reports |
| `fast-check` | `5.0.1` | MIT | Actively maintained | Property-based testing for reconciliation invariants & permutation invariance |
| `@playwright/test` | `^1.66.0` | Apache-2.0 | Actively maintained | Browser end-to-end test suite (`e2e/compare.spec.ts`, `e2e/obsidian.spec.ts`) |
| `@axe-core/playwright` | `^4.14.1` | MPL-2.0 | Actively maintained | Automated WCAG accessibility audit integration for Playwright |
| `@types/papaparse` | `5.5.3` | MIT | Actively maintained | TypeScript definitions for PapaParse |

*Note: Workspace template baseline packages (`express`, `dotenv`, `@google/genai`, `tsx`, `@vitejs/plugin-react`, `@types/*`) are retained; ALVEIL executes all spreadsheet processing strictly inside the browser.*
