# Niptaara: Frontend & UI/UX Engineering PRD

## 1. Dual-Surface Architecture & Isolation Contract

Niptaara uses two strictly separated visual surfaces routed cleanly in Next.js App Router:

1. **Entry Surface (`/` via `src/app/(landing)/page.tsx` + `landing.css`):**
   - Preserves the exact single-viewport (`100vh` / `100dvh`, `overflow: hidden`) full-bleed dark video landing page specification without altering geometry, animation timing, CSS variables, typography stack, or mobile drawer mechanics.
   - Replaces only copy, brand mark, links, and honest system telemetry to represent Niptaara.
   - Zero landing CSS rules may leak globally; wrap landing root in `.niptaara-landing` scope.
2. **Application Surface (`/workspace`, `/cases`, `/evals` via `src/app/(app)/layout.tsx` + Tailwind + daisyUI v5 light theme):**
   - High-contrast light-mode editorial engineering interface (`#FFFFFF` canvas, `#F8FAFC` secondary surface, `#0F172A` primary ink, `#334155` secondary ink, `1px solid #E2E8F0` structural hairlines).
   - Strictly anti-slop, zero fake data, crisp geometric radii (`4px` to `8px`), monochrome `lucide-react` icons, and disciplined typographic hierarchy.

---

## 2. Route `/` Exact Specification (Immutable Hero Geometry)

### Required External Assets & CDNs
- **Background Video (Exact CloudFront URL, unchanged):**
  - `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260809_012548_ef22562c-c0ae-4816-ad9d-f8922af4e6a7.mp4`
  - Element: `<video class="bg-video" autoplay muted loop playsinline>` inside `.bg` (`background: #000; position: absolute; inset: 0; overflow: hidden; z-index: 0; pointer-events: none;`).
- **Fonts (Exact):**
  - `Inter` (400, 500, 600): `https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap`
  - `BubbledotICG-FinePos` (CDN only, never local): `https://db.onlinewebfonts.com/c/8cb707a9b8a73f8a7403336b861c3074?family=BubbledotICG-FinePos`
  - `Geist Pixel Circle` fallback (`@font-face` pointing to `/fonts/GeistPixel-Circle.woff2`, weight 400, `font-display: swap`).
  - `Font Awesome 6.5.2`: `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css` with exact `integrity="sha512-SnH5WK+bZxgPHs44uWIX+LLJAJ9/2PkPKZ5QiAj6Ta86w+fsb2TkcmfRyVX3pBnMFcV7oQPJkl9QevSCWr3W6A=="` and `crossorigin="anonymous"`.
- **Brand Mark:** Local `/assets/logo.webp` (crisp monochrome geometric mark rendered at `72%` inside the circular white logo button, `object-fit: contain`).

### Exact CSS Variables (Scoped to `.niptaara-landing`)
```css
--bg: #000000;
--text: #ffffff;
--muted: #8e8e8e;
--nav-text: #2e2e2e;
--pill-dark: #28282a;
--sign-in-text: #c8c8c8;
--nav-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
--trust-bg: #28282a;
--trust-border: rgba(255, 255, 255, 0.4);
--trust-text: #c4c2c3;
--font-sans: "Inter", "Segoe UI", system-ui, sans-serif;
--font-display: "BubbledotICG-FinePos", "Geist Pixel Circle", monospace;
```

### Content Mapping (Exact Layout Slots, Niptaara Domain Copy, Zero Fake Claims)
1. **Document Title (`/`):** `Niptaara | Admin Tasks Cleared In Minutes`
2. **Header Row (Desktop `max-width: 720px`, `slideDown 0.7s cubic-bezier(0.22, 1, 0.36, 1) both`):**
   - Left circular white logo button (`clamp(40px, 4.4vw, 46px)`): links to `/`, renders `/assets/logo.webp` at `72%` scale.
   - Center white nav pill (`max-width: 430px`, `border-radius: 999px`, active 3-dot `3x3px` indicator under active link):
     - `Home` (`/`, active)
     - `Workspace` (`/workspace`)
     - `Cases` (`/cases`)
     - `Benchmarks` (`/evals`)
   - Right dark pill (`#28282a`, text `#c8c8c8`, hover `#323234` / `#fff`): `Launch App` -> navigates directly to `/workspace`.
3. **Hero Center Column (`max-width: 900px`, zero cards):**
   - **Capability Row (Exact overlapping padded ring + pill geometry):**
     - Three overlapping padded outer rings (`--trust-size`, bg `#28282a`, border `1px solid rgba(255,255,255,0.4)`, padding `5px`, inner white `#fff` circle with black `#111` Font Awesome 6.5.2 icons, overlap `-0.42 * --trust-size`, z-index `1 / 2 / 4`, hover lifts `-2px / -4px / -2px`):
       1. `fa-solid fa-file-shield` (Document verification)
       2. `fa-solid fa-microphone-lines` (Multilingual voice capture)
       3. `fa-solid fa-scale-balanced` (Statutory rule checks)
     - Overlapping dark pill text: `10 Indian Languages · TRAI, RBI & IRDAI`
   - **Headline (Exact 2 `<span>` block lines, solid `#FFFFFF`, NO gradient, NO shimmer):**
     - Line 1 (`delay 0.12s`): `Admin Tasks`
     - Line 2 (`delay 0.3s`): `Cleared In Minutes`
     - Desktop size `clamp(28px, 6.2vw, 80px)`, letter-spacing `-0.04em` desktop / `-0.08em` up to 720px / `-0.09em` up to 420px, `white-space: nowrap`.
   - **Subhead (`max-width: min(500px, 92%)`, `color: #d0d0d0`, `opacity: 0.8`, `delay 0.28s`):**
     - `Upload Indian bills, notices, or claims and speak in your language to verify facts, check rules, and generate ready-to-send escalations.`
   - **Primary CTA (Exact white glowing pill, `revealPulse`, `delay 0.4s`):**
     - Text: `Open Workspace` -> routes to `/workspace`.
4. **Stats Footer (Exact 4-col grid, 2x2 at 720px or below, `max-width: 920px`, easeOutCubic count-up via IntersectionObserver threshold `0.25`):**

| Icon Glyph (`BubbledotICG-FinePos`) | Target | Suffix | Decimals | Label | Verifiable Basis |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `<` | `10` | `` | `0` | Indian Languages | Supported Indic codes in `Mayura` + `Bulbul` |
| `%` | `8` | `` | `0` | Sarvam AI Engines | Live integrated APIs in `src/app/api/sarvam` |
| `*` | `30` | `` | `0` | Verified Eval Cases | Stratified test suite in `evals/cases.json` |
| `#` | `4` | `` | `0` | Regulatory Frameworks | TRAI, RBI, IRDAI, CPA 2019 in `data/rules_source.json` |

5. **Mobile Behavior (Viewport width 720px or below):**
   - Exact preservation of spec: hide desktop nav and desktop right pill; render 48x48 circular logo left and 48x48 `#28282a` circular burger button right (transforms to white circle + black X when open); full-screen `rgba(0,0,0,0.62)` backdrop blur overlay + centered white `28px`-radius sheet menu containing `Home`, `Workspace`, `Cases`, `Benchmarks`, and full-width `Launch App` button; close on overlay click, Escape key, link click, or resize above 720px; 2-column stats grid; `prefers-reduced-motion: reduce` disables all entrance animations and displays final static state immediately.

---

## 3. Application Workbench Design System (`/workspace`, `/cases`, `/evals`)

Governed by `.agent/rules/ui-design-system.md` plus visual discipline derived from `daisyUI v5` (custom light theme), `unslop`, `taste-skill`, and `ui-ux-pro-max-skill`:

### Color & Surface Tokens
- **Primary Canvas:** `#FFFFFF`
- **Secondary Panel Surface:** `#F8FAFC`
- **Structural Hairlines:** `1px solid #E2E8F0` (hover border `#CBD5E1`)
- **Primary Ink:** `#0F172A` (WCAG AAA on `#FFFFFF`)
- **Secondary Ink:** `#334155` (WCAG AA+ on `#FFFFFF` and `#F8FAFC`)
- **Muted Technical Metadata:** `#64748B`
- **Single Functional Brand Accent:** Deep Cobalt `#0F4C81` (hover `#0B3A63`, subtle tint surface `#EFF6FF` reserved strictly for active navigation indicators, primary action buttons, and active step markers)
- **Semantic Status Tokens (Flat, Non-Neon):**
  - `AUTO_READY` / Pass: `#065F46` ink on `#ECFDF5` surface, `1px solid #A7F3D0`
  - `CLARIFY_REQUIRED` / Warning: `#92400E` ink on `#FFFBEB` surface, `1px solid #FDE68A`
  - `HUMAN_ESCALATION_HOLD` / Blocking Error: `#991B1B` ink on `#FEF2F2` surface, `1px solid #FECACA`

### Typography Scale
- **UI & Editorial Sans:** `Inter` (`--font-inter`)
- **Technical / Numeric Mono:** `JetBrains Mono` (`--font-mono`, `font-variant-numeric: tabular-nums`) for rupee amounts, invoice IDs, latency ms, Prism probability scores, and API status codes.
- **Hierarchy:**
  - Page Title (H1): `clamp(1.75rem, 2.5vw, 2.25rem)`, weight `700`, tracking `-0.025em`, line-height `1.15`
  - Section Title (H2): `1.125rem` (`18px`), weight `600`, tracking `-0.015em`
  - Body Copy: `16px`, weight `400`, line-height `1.6`, max measure `65ch`
  - Dense Table / Field Labels: `13px` to `14px`, weight `500`, uppercase tracking `0.04em` strictly on table headers

### Component Primitives & daisyUI v5 Theme Configuration
Configure a custom `daisyUI v5` light theme (`niptaara-light`) in `src/app/globals.css`:
- `--radius-field: 0.375rem` (`6px`)
- `--radius-box: 0.5rem` (`8px`)
- `--radius-selector: 0.375rem` (`6px`)
- `--border: 1px`
- All workspace buttons use sharp-to-subtle `6px` corners (zero `rounded-full` pill buttons inside `/workspace`, `/cases`, or `/evals`).
- Translucent surface (`backdrop-blur-md bg-white/80 border-b border-slate-200`) is permitted **exclusively** on the sticky `56px` top application header and floating slide-over drawers. All dense data cards and forms remain crisp opaque `#FFFFFF` or `#F8FAFC`.
- Icons: strictly monochrome `lucide-react` (`strokeWidth={1.75}`, `16px` to `20px`). Zero emojis anywhere.

### Strict Anti-Slop Enforcement Checklist (Workspace Routes)
- Zero purple, violet, neon, or pink gradients anywhere.
- Zero floating marketing eyebrow badges or pill tags above section headings.
- Zero em dashes anywhere in headings, tooltips, button labels, or empty-state copy.
- Zero decorative blobs, abstract SVG illustrations, or stock photos.
- Zero bouncy spring animations; all state transitions strictly `150ms` to `220ms ease-out`.
- Zero fake pre-filled form values or fabricated demo stats.

---

## 4. Workspace Component Architecture & User Flows

### Sticky App Header (`src/components/layout/AppHeader.tsx`)
- Height `56px`, sticky top, `backdrop-blur-md bg-white/80 border-b border-slate-200`.
- Left: Brand wordmark (`Niptaara`) + clean text links (`Workspace`, `Cases`, `Benchmarks`) with `2px` bottom border `#0F4C81` on active route.
- Right: Global **Language Selector** dropdown (`hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `pa-IN`, `od-IN`, `en-IN`) displaying native script alongside English name (e.g., `हिन्दी · Hindi`) + link back to `/` overview.

### Primary Screen: `/workspace` (`src/app/(app)/workspace/page.tsx`)
Desktop 2-column grid (`grid-cols-1 lg:grid-cols-[420px_1fr] gap-6 max-w-[1440px] mx-auto px-6 py-6`):

1. **Left Column: Case Intake Rail (`IntakePanel.tsx`)**
   - **Block A: Document Upload Zone**
     - Drag-and-drop file box (`1px dashed #CBD5E1`, `#F8FAFC` background) accepting PDF, PNG, JPEG.
     - Directly underneath: compact `Load Test Document` button row for the 3 real binary PDFs in `/public/samples/` (Telecom Bill, Insurance Query, Bank Dispute).
     - Uploaded state displays filename, byte size, page count, and Document AI polling progress bar with live latency (`ms`).
   - **Block B: Voice / Text Complaint Capture**
     - Primary button: `Record Voice (28s max)` calling `saaras:v4` (`codemix` mode) with live `MM:SS` countdown timer and minimal flat horizontal audio level bar.
     - Secondary toggle: `Long Voice Note (Dictate)` calling `dictate-v1-2026-11-05` for explanations longer than 28 seconds.
     - Editable `<textarea>` displaying the live transcript (allows direct keyboard editing or typing if no mic is attached).
   - **Block C: Primary Action Trigger**
     - Full-width solid `#0F4C81` button (`6px` radius): `Verify & Run Risk Gate`. Disabled until either a document is extracted or complaint text is non-empty.

2. **Right Column: Verification & Execution Pipeline Canvas**
   Rendered progressively as live pipeline steps complete (clean numbered 4-stage vertical flow with `1px solid #E2E8F0` cards):
   - **Stage 1: Extracted Evidence & Cross-Modal Diff (`VerificationPanel.tsx`)**
     - Two-column key-value grid showing `Document AI` extracted fields in `JetBrains Mono` (`Provider`, `Account / Policy ID`, `Invoice / Ref`, `Amount INR`, `Due Date`, `Escalation Email`).
     - If `discrepancyFlags.length > 0`: renders an explicit flat red/amber alert strip pinpointing exact voice-vs-document mismatch.
     - Collapsible `Matched Statutory Clauses` accordion showing retrieved TRAI/RBI/IRDAI clauses and cosine similarity score.
   - **Stage 2: Calibrated Execution-Risk Gate (`PrismGateCard.tsx`)**
     - Top verdict bar (`AUTO_READY`, `CLARIFY_REQUIRED`, or `HUMAN_ESCALATION_HOLD`) with semantic color token.
     - 4 horizontal thin (`6px` height) probability bars in `tabular-nums`: `Evidence Complete`, `Execution Risk (1-5)`, `Escalation Tier`, `Dispatch Readiness`.
     - If `CLARIFY_REQUIRED` or `HUMAN_ESCALATION_HOLD`: renders inline input fields strictly for the missing/conflicting fields plus a `Confirm Corrections & Generate Packet` button.
     - If `AUTO_READY`: enables `Generate Audited Execution Packet`.
   - **Stage 3: Audited Execution Packet (`ExecutionPacketPanel.tsx` + `AuditLogPanel.tsx`)**
     - Tabbed output card (`Formal Email`, `Portal Checklist`, `Escalation Timeline`) with crisp bottom-border tabs.
     - Action strip (`6px` sharp buttons): `Open in Email App (mailto:)`, `Download .eml`, `Download .ics Reminder`, `Copy Body`.
     - Inline **Cross-Model Audit Panel**: displays `Token Factory` verifier model name (`deepseekv4.1-flash-1017`), `AUDIT_PASS` / `AUDIT_WARNING` status, and itemized field-by-field verification checklist.
   - **Stage 4: Native-Script Approval Briefing (`NativeAudioBrief.tsx`)**
     - Displays the 3-sentence summary translated by `Mayura` in the selected Indian language's native script.
     - Integrated clean light-mode HTML5 audio bar powered by `Bulbul v4 Flash` (`Play Briefing`, progress scrub bar, duration, `Regenerate in Current Language`).
     - Footer telemetry line in `12px JetBrains Mono`: exact per-engine latency breakdown (`Doc AI`, `Saaras`, `Prism`, `105B`, `Audit`, `Bulbul`).

### Secondary Screen: `/cases` (`src/app/(app)/cases/page.tsx`)
- Full-width ledger table (`Case ID`, `Provider`, `Amount INR`, `Language`, `Prism Verdict`, `Audit Status`, `Created`, `Actions`).
- Clicking any row opens a clean right-hand detail drawer (`backdrop-blur-md bg-white/95 border-l border-slate-200`) to inspect or re-export the packet.

### Secondary Screen: `/evals` (`src/app/(app)/evals/page.tsx`)
- Header with two action buttons: `Run 30-Case Deterministic Eval` and `Run 10-Language Live Smoke Test`.
- 4 monochrome metric cards (`--` placeholder until executed): `Field Fidelity F1`, `False-Auto-Send Rate`, `Contradiction Catch Rate`, `Languages Passing`.
- Expandable table showing per-case expected vs. predicted verdict and per-language script + audio byte verification.