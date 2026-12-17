# ALVEIL

Privacy-first Business Data Operations Workbench by **Arkvoid**, developed by **Manish Talukdar**.

- Domain: `https://alveil.arkvoid.com`
- Contact: `heyarkvoid@gmail.com`

## Overview

ALVEIL imports, cleans, validates, reconciles, merges, and exports business spreadsheets entirely in browser memory and isolated Web Workers. Spreadsheet contents and cell values are never transmitted to any server.

## Milestone Status (Release 01 — Foundation)

This repository implements the foundational architecture:

- **Design System ("ALVEIL Paper")**: `src/design/tokens.css`, `src/design/typography.css`, `src/design/motion.ts`
- **Motion Primitives**: `src/components/motion/` (`Reveal`, `TextLines`, `CountUp`, `Magnetic`, `Spotlight`, `Tilt`, `Marquee`, `ScrollProgress`, `PageTransition`)
- **UI Kit**: `src/components/ui/` (accessible controls, desktop Modal / mobile drag-to-dismiss Sheet, Result Category badges with hatch patterns, Toast viewport, Tooltips)
- **Domain & Worker Contract**: `src/engine/types.ts` and `src/workers/README.md`
- **Supabase Integration**: `supabase/schema.sql`, `src/lib/supabase.ts`, `src/hooks/useWaitlist.ts`, `src/components/WaitlistModal.tsx`, `src/pages/SignIn.tsx`
- **Routes**: `/`, `/app`, `/privacy`, `/terms`, `/security`, `/help`, `/formats`, `/limitations`, `/changelog`, `/sign-in`, `*`

## Local Development

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env` and optionally supply `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The application runs signed-out and degrades gracefully when Supabase variables are absent.

## Verification

```bash
npm run lint
npm run build
```
