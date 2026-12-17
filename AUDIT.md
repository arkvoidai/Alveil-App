# ALVEIL Presentation & Layout Audit

Audited routes: `/`, `/app` (Workspace overview, Import / Add files, Explorer, Clean, Compare / Combine / Check / Results / Export, Saved steps / Recipes, Settings, Help), `/privacy`, `/terms`, `/security`, `/help`, `/formats`, `/limitations`, `/changelog`, `/sign-in`, and `*` (404).  
Audited breakpoints: `360px`, `390px`, `768px`, `1024px`, `1440px`, `1920px`.

> **Environment Note**: No headless Chromium/Chrome binary is installed inside this container (`which chromium google-chrome` returned not found). Audit findings below combine full source/DOM/CSS inspection across every component and breakpoint rule.

---

## Summary of Defects Found

| ID | Category | Severity | Affected Files & Lines | Status |
|---|---|---|---|---|
| A-01 | Floating Navigation Smear & Z-Index | High | `LandingNav.tsx`, `MarketingLayout.tsx`, `tokens.css` | Fixed |
| A-02 | Hero & VeilStage 3D Overflow / Clipping / Glow Smear | Critical | `HeroSection.tsx`, `VeilStage.tsx`, `motion/Tilt.tsx` | Fixed |
| A-03 | Bento Grid & Fixed-Height Card Overlaps | High | `FeaturesBentoSection.tsx`, `ProblemSection.tsx`, `WorkflowSection.tsx` | Fixed |
| A-04 | Tables Clipped on Mobile Without Scroll Fade & Truncated Headers | High | `LiveDemoSection.tsx`, `PricingSection.tsx`, `ImportWizardModal.tsx`, `CleanModals.tsx` | Fixed |
| A-05 | Carousel Cut-Off Card & Dead Trailing Gap | High | `UseCasesSection.tsx` | Fixed |
| A-06 | Legacy Cobalt/Citron Tokens & Broken CSS Vars (`--cat-diff-*`) | Critical | `tokens.css`, `index.css`, `index.html`, `OperationConfigForm.tsx`, `PreviewPanel.tsx`, all UI/app files | Fixed |
| A-07 | `vh` Units, Inconsistent Z-Index Scale & Missing `min-width: 0` | Medium | `WorkflowSection.tsx`, `CommandPalette.tsx`, `DataExplorerView.tsx`, `CleanWorkspaceView.tsx`, grids | Fixed |
| A-08 | Mobile Tap Targets `< 44px` & UI/Body Text `< 14px` | High | `Button.tsx`, `IconButton.tsx`, `Segmented.tsx`, `WorkspaceShell.tsx`, `DataExplorerView.tsx`, `LandingFooter.tsx` | Fixed |
| A-09 | Copy Law Violations (Numbered Labels, Uppercase Eyebrows, Repeated Disclaimers, Jargon) | High | `HeroSection.tsx`, `ProblemSection.tsx`, `WorkflowSection.tsx`, `FeaturesBentoSection.tsx`, `LiveDemoSection.tsx`, `UseCasesSection.tsx`, `PricingSection.tsx`, `DocLayout.tsx`, `StageViews.tsx`, `SignIn.tsx`, `NotFound.tsx`, all doc pages | Fixed |
| A-10 | App Shell Light Rail Theme Mismatch & Legacy Pipeline Names | High | `WorkspaceShell.tsx`, `CommandPalette.tsx`, `CleanWorkspaceView.tsx`, `DataExplorerView.tsx`, `ImportView.tsx` | Fixed |

---

## Detailed Defect Log

### 1. Navigation & Header Backdrop (`360–1920px`)
- **`src/components/landing/LandingNav.tsx:107`, `src/components/layout/MarketingLayout.tsx:36`, `src/design/tokens.css:65-67`**:
  - `--glass-bg` is `rgba(255, 255, 255, 0.7)` (`70%` opacity). At `360–1920px` when scrolling over dark ink headlines, charts, or badge pills, text shows dimly/smears through the nav bar. Fix: raise nav background to near-opaque `rgba(255, 255, 255, 0.92)` with `backdrop-filter: blur(24px)` (`--glass-blur: 24px`) and a clean `1px solid var(--line)` border, with zero blue tint or `Spotlight`.
- **`src/components/landing/LandingNav.tsx:95`, `src/components/layout/MarketingLayout.tsx:34`**:
  - Uses hardcoded `z-40` instead of a centralized `--z-nav: 50` token. Mobile sheet menu items (`LandingNav.tsx:217-219`) render numbered indices (`01..06`).
- **`src/components/landing/LandingNav.tsx:188`**:
  - Scroll progress bar uses `--cobalt-600`; should use `--ink` inside `z-[var(--z-nav)]`.

### 2. Hero & VeilStage (`360px`, `390px`, `768px`, `1024px+`)
- **`src/components/landing/HeroSection.tsx:47-53`**:
  - Top eyebrow `<Pill>` `"BUSINESS DATA OPERATIONS WORKBENCH · BY ARKVOID"` enforces `whitespace-nowrap` (`Pill.tsx`) with uppercase mono styling, overflowing viewport width at `360px` and `390px`.
  - Headline `.text-display-xl` (`clamp(3rem, 9vw, 8.5rem)`) renders `"spreadsheets"` at `48px` at `360px` width without `overflow-wrap: anywhere`, risking tight right-edge pressure.
  - SVG underline on `"agree."` (`line 109`) uses removed `--citron`; status caption (`line 170`) uses `12px` uppercase mono.
- **`src/components/landing/VeilStage.tsx:137-145`**:
  - Renders a `radial-gradient(..., var(--cobalt-100), transparent 76%)` radial smear behind the stage.
- **`src/components/landing/VeilStage.tsx:181-281`**:
  - Applies `style={{ perspective: '1200px' }}` and `rotateY: +/-14`, `x: +/-24`, `z: -40` unconditionally across all viewport sizes (including `< 1024px` and touch devices), causing Sheet A and Sheet B to clip or overlap vertically/horizontally on mobile and `768px` tablet. Must disable 3D transforms and horizontal offsets on `< 1024px` or touch pointers, and scale clean 2D cards smoothly using `min-w-0` + responsive aspect/container proportions.
- **`src/components/landing/VeilStage.tsx:164, 210, 288`**:
  - Repeats `"Illustrative sample"` three times inside one illustration and labels sheets `"Sheet A"` / `"Sheet B"` instead of plain language (`"First file"`, `"Second file"`, and a single `"Sample data. Nothing is uploaded."` caption).
  - Row badge overrides `!text-[12px]` fail the `>= 14px` mobile text floor.

### 3. Bento Grids, Problem Cards & Workflow (`360–1920px`)
- **`src/components/landing/FeaturesBentoSection.tsx:19-28, 79-85`**:
  - Wraps every bento card in `<Tilt>` (`perspective: 1000px`, `preserve-3d` active even on tablets `< 1024px` if pointer matches fine) and `<Spotlight>` (legacy radial cobalt glow).
  - `BentoCard` omits `min-w-0`, and Grid uses `lg:row-span-2` + `h-full` which causes asymmetric card stretching/clipping risks when text wraps on narrow columns (`1024px`).
  - Copy violations: `03 / CAPABILITIES`, `01 · RECONCILE`..`07 · PROVENANCE`, `"Every record gets a disposition and a reason"`, `"Illustrative sample"`, `"Disposition breakdown"`.
- **`src/components/landing/ProblemSection.tsx:92, 170, 230`**:
  - Fixed `h-24` illustration boxes (`min-h-[96px]` with responsive `aspect-[220/64]` SVG preferred), `Reveal` grid children missing `min-w-0`, `01 / THE PROBLEM` numbered eyebrow.
- **`src/components/landing/WorkflowSection.tsx:340`**:
  - Desktop pinned grid uses `lg:min-h-[220vh]` (`vh` instead of `dvh`).
  - Repeated `"02 / WORKFLOW"`, `"STAGE 01 / 07"`, and `"Illustrative sample"` across every step card; mobile card headers use `text-mono-label` (`12px` uppercase).

### 4. Tables & Scroll Containers (`360px`, `390px`, `768px`)
- **`src/components/landing/LiveDemoSection.tsx:351-446`**:
  - Table container uses plain `overflow-x-auto` with no visible horizontal-scroll fade edge cue on narrow screens (`360–768px`) and lacks `min-w-0` on grid parents; mobile `th` headers use `text-mono-label` (`12px` uppercase) and jargon `"Disposition"`.
  - `"Illustrative sample"` repeated 4 times (`lines 295, 309, 409, 410`).
- **`src/components/landing/PricingSection.tsx:183-212`**:
  - Puts `overflow-x-auto` directly on `<Card>` with `min-w-[600px]` table inside, which clips rounded border corners on horizontal scroll without a scroll fade edge. Grid `<Reveal>` cards also omit `min-w-0`.
- **`src/components/app/DataExplorerView.tsx:646-812` & `src/components/app/clean/CleanWorkspaceView.tsx:554-668`**:
  - Explorer grid sets fixed `h-[520px]` and Clean grid sets `h-[440px] xl:h-[560px]` without viewport-adaptive `dvh` sizing or horizontal fade-edge cues.

### 5. Carousel Cut-Off & Dead Empty Gap (`360–1440px`)
- **`src/components/landing/UseCasesSection.tsx:236-288`**:
  - Cards use `w-[82vw] max-w-[380px] sm:w-[380px]` paired with `scale: 0.94` on non-active cards, right padding `pr-6`, and a `hidden sm:block` right fade mask. At `360/390px`, the inactive neighbor card is clipped mid-column, while scrolling to card #6 leaves an empty gap. Replacing with responsive flex widths (`w-[86%] sm:w-[calc(50%-10px)] lg:w-[calc(33.333%-14px)]`), removing shrink distortion (`scale: 0.94`), adding `min-w-0`, and keeping a crisp scroll-fade edge visible on all viewports eliminates both the cut-off clip and trailing gap.
  - Navigation dot buttons (`h-6` = `24px`) are below the `44px` minimum tap target.

### 6. Broken CSS Variables & Legacy Cobalt/Citron References
- **`src/components/app/clean/OperationConfigForm.tsx:390, 744` & `src/components/app/clean/PreviewPanel.tsx:183-199, 296`**:
  - Reference non-existent tokens `--cat-diff-bg` and `--cat-diff-ink` (actual defined tokens are `--cat-differs-bg` and `--cat-differs-ink`), leaving the warning box and 4th stat tile unstyled/transparent.
- **`src/design/tokens.css`, `src/index.css`, `index.html`**:
  - Entire project still uses `ALVEIL PAPER` warm beige `--canvas #F4F3EF`, Cobalt (`#2B3FF0`), Citron (`#D8F25C`), and Bricolage Grotesque + Inter fonts instead of `ALVEIL MONO` (`#F7F7F1`, `#FFFFFF`, `#C9D0D6`, `#6F7780`, `#0A0A0A`, `#C7FF2E`, `#121212`, Geist + Geist Mono).
- **Direct CSS/SVG hex or legacy var occurrences** across `AlveilMark.tsx`, `HeroSection.tsx`, `VeilStage.tsx`, `PreviewPanel.tsx`, `WorkspaceShell.tsx`, `DataExplorerView.tsx`, `CleanWorkspaceView.tsx`, `ImportView.tsx`, `ImportWizardModal.tsx`, `CommandPalette.tsx`, `ColumnProfilePanel.tsx`, `RecipesView.tsx`, `CleanModals.tsx`, `StageViews.tsx`, `WaitlistModal.tsx`, and all doc pages.

### 7. Z-Index Scale, Viewport Units & Text Wrapping
- **`tokens.css`, `MarketingLayout.tsx`, `AppLayout.tsx`, `LandingNav.tsx`, `WorkspaceShell.tsx`, `Modal.tsx`, `Sheet.tsx`, `Tooltip.tsx`, `Toast.tsx`, `CommandPalette.tsx`**:
  - Arbitrary z-indices (`z-10`, `z-20`, `z-30`, `z-40`, `z-50`, `z-[60]`, `z-[70]`, `z-[80]`) with no token governance. Consolidate onto `--z-base: 0`, `--z-raised: 10`, `--z-nav: 50`, `--z-overlay: 80`, `--z-modal: 90`, `--z-toast: 100`.
- **`WorkflowSection.tsx:340` (`lg:min-h-[220vh]`) & `CommandPalette.tsx:331` (`pt-[12vh] sm:pt-[15vh]`)**:
  - Use `vh` instead of `dvh`.

### 8. Mobile Tap Targets (`< 44px`) & Typography Floor (`< 14px` on Mobile)
- **Sub-44px controls**: `LandingNav.tsx` (`min-h-[36px]`), `UseCasesSection.tsx` dots (`h-6`), `LandingFooter.tsx` (`min-h-[32px]`), `Button.tsx` (`size="sm"` `min-h-[36px]`), `IconButton.tsx` (`size="sm"` `h-9 w-9`), `WorkspaceShell.tsx` rail collapse/rename buttons (`h-9 w-9`, `min-h-[36px]`), `DataExplorerView.tsx` close/clear buttons (`h-6 w-6`, `h-7 w-7`), `ImportView.tsx` dismiss/delete (`h-8 w-8`, `h-9 w-9`), `OperationConfigForm.tsx` chips/reorder buttons (`min-h-[32px]`, `h-8 w-8`, `min-h-[30px]`). Ensure interactive controls hit `>= 44px` touch areas on mobile viewports.
- **Mobile `< 14px` body/UI labels**: Multiple UI labels and descriptions use `text-[10px]`, `text-[11px]`, `text-[12px]`, or `text-[13px]` without `sm:` upscale, making mobile (`360–767px`) copy smaller than `14px`.

### 9. Copy Law Violations Across Marketing, Docs, Auth, 404 & App
- Numbered section/stage tags (`01 / ...` through `09 / ...`, `404 / NOT FOUND`, `STAGE 01..06`, `00 · Original`), uppercase mono eyebrows (`text-mono-label`), repeated `"Illustrative sample"` tags, and technical jargon (`"disposition"`, `"provenance"`) appear across:
  - `HeroSection.tsx`, `ProblemSection.tsx`, `WorkflowSection.tsx`, `FeaturesBentoSection.tsx`, `LiveDemoSection.tsx`, `UseCasesSection.tsx`, `PrivacySection.tsx`, `PricingSection.tsx`, `FaqSection.tsx`, `FinalCtaSection.tsx`, `LandingFooter.tsx`
  - `DocLayout.tsx`, `Privacy.tsx`, `Terms.tsx`, `Security.tsx`, `Help.tsx`, `Formats.tsx`, `Limitations.tsx`, `Changelog.tsx`, `SignIn.tsx`, `NotFound.tsx`, `AppLayout.tsx`, `MarketingLayout.tsx`
  - `StageViews.tsx`, `ImportView.tsx`, `DataExplorerView.tsx`, `ColumnProfilePanel.tsx`, `CleanWorkspaceView.tsx`, `OperationConfigForm.tsx`, `PreviewPanel.tsx`, `RecipesView.tsx`, `CleanModals.tsx`

### 10. App Shell Framing & Navigation Labels (`/app`)
- **`src/components/app/WorkspaceShell.tsx`**:
  - Left rail and top bar currently render on warm light `--canvas` / `--glass-bg` instead of solid `--ink` (`#0A0A0A`) outer framing with `--text-on-dark` (`#F7F7F1`), `--slate` icons, `--graphite-2` + `3px solid var(--lime)` active rail/tab indicator, and rounded `24px` `--paper` content panel inside `8px` dark shell padding.
  - Mobile bottom tab bar uses light translucent glass (`11px` labels) instead of solid `--ink` (`64px + safe-area-bottom`, `14px` readable labels or crisp `>= 12px` icon labels, active `3px --lime` top bar).
  - Top bar pipeline indicator renders uppercase mono pills (`IMPORT / UNDERSTAND / PREPARE / RECONCILE / EXPORT`) instead of plain sentence-case words (`Add files`, `Review`, `Clean`, `Compare`, `Export`) with `--lime` progress dots.
  - Sidebar labels use `Import`, `Reconcile`, `Merge`, `Validate`, `Recipes` instead of `Add files`, `Compare`, `Combine`, `Check`, `Saved steps` (internal IDs in `workbenchStore.ts` remain untouched).
  - Changed-cell flash timer in `CleanWorkspaceView.tsx:140` is `1100ms` cobalt instead of `600ms` `--lime-soft`.
