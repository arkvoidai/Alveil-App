# ALVEIL Dependencies

All application stack dependencies are pinned to exact versions in `package.json`, verified against npm registry metadata and installed packages.

## Runtime Dependencies

| Package | Pinned Version | Licence | Maintenance / Security Status (Verified) | Purpose |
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
| `fflate` | `0.8.4` | MIT | Actively maintained (resolves `CVE-2026-45820`, `CVE-2026-142183`) | Lightweight compression utility used in local XLSX test fixtures |
| `xlsx` | `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (`0.20.3`) | Apache-2.0 | Official SheetJS CE `0.20.3` (replaces vulnerable `0.18.5` npm release; `exceljs` avoided due to unpatched prototype pollution advisories) | Bundled offline XLSX parser preserving cached values, formatted text, and formulas |

## Development & Test Toolchain

| Package | Pinned Version | Licence | Maintenance Status | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `vite` | `8.4.4` | MIT | Actively maintained | ESM dev server, module worker bundler, and Rollup/Rolldown build |
| `tailwindcss` | `4.3.5` | MIT | Actively maintained | Utility-first CSS bound to `tokens.css` variables |
| `@tailwindcss/vite` | `4.3.5` | MIT | Actively maintained | Vite integration for Tailwind CSS |
| `typescript` | `7.0.2` | Apache-2.0 | Actively maintained | Strict static type checking (`"strict": true`) |
| `vitest` | `5.1.2` | MIT | Actively maintained | Unit test runner for CSV/XLSX parsers, ZIP guard, headers, and profiler |
| `@types/papaparse` | `5.5.3` | MIT | Actively maintained | TypeScript definitions for PapaParse |

*Note: Template environment dependencies (`express`, `dotenv`, `@google/genai`, `tsx`, `@vitejs/plugin-react`, `@types/*`) are retained from the workspace baseline; ALVEIL executes all spreadsheet processing strictly in the browser.*
