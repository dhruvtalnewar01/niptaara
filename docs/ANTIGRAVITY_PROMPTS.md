# Antigravity IDE Rules & Phased Execution Prompts

## Step 1: Workspace Rule File
Save the block below as `.agent/rules/ui-design-system.md` inside your repository root so Antigravity IDE enforces it automatically on every frontend edit.

```markdown
---
trigger: glob
globs: "**/*.tsx, **/*.jsx, **/*.css, **/*.html, tailwind.config.*"
description: "Enforces Niptaara dual-surface architecture: verbatim dark video hero on /, strict light-mode anti-slop editorial UI on all app routes."
---

# Niptaara Frontend & Anti-Slop Governance Rules

## 1. Route Isolation
- Route `/` (`src/app/(landing)/page.tsx` and `src/app/(landing)/landing.css`) MUST strictly preserve the full-viewport dark video hero layout, CloudFront MP4 source, OnlineWebFonts `BubbledotICG-FinePos`, `Inter`, `Font Awesome 6.5.2`, CSS variables, and mobile drawer behavior specified in `docs/FRONTEND_PRD.md`. Scope all dark-hero CSS inside `.niptaara-landing`.
- Routes `/workspace`, `/cases`, `/evals` (`src/app/(app)/**`) MUST strictly use the light-mode editorial design system below.

## 2. Application Surface Tokens (`/workspace`, `/cases`, `/evals`)
- Background `#FFFFFF`, secondary `#F8FAFC`, primary ink `#0F172A`, secondary ink `#334155`, borders `1px solid #E2E8F0`.
- Single functional accent `#0F4C81` (Deep Cobalt).
- Typography: `Inter` for UI/body, `JetBrains Mono` with `tabular-nums` for IDs, amounts, latencies, and probabilities.
- Corners: `6px` buttons/inputs (`--radius-field: 0.375rem`), `8px` cards (`--radius-box: 0.5rem`).
- Translucent glass (`backdrop-blur-md bg-white/80`) allowed ONLY on sticky header and slide-over drawers.

## 3. Hard Zero-Slop Ban List (Zero Exceptions)
- NEVER use purple, violet, neon, or pink gradients.
- NEVER use pill buttons (`rounded-full`) inside `/workspace`, `/cases`, or `/evals`.
- NEVER use emoji icons anywhere in UI chrome; use `lucide-react` monochrome icons (`strokeWidth={1.75}`) in app routes and Font Awesome 6.5.2 strictly in `/` hero trust rings.
- NEVER use em dashes in copy, headings, labels, or comments rendered to users.
- NEVER fabricate mock API responses, fake testimonials, fake customer counts, or invented KPI metrics.
- NEVER include hackathon, AI-generation, or prototype badges anywhere in the UI.
```

---

## Step 2: Prompt 1 (Paste First — Foundation & Live Sarvam Backend)

```text
Read `docs/PRD.md`, `docs/FRONTEND_PRD.md`, and `.agent/rules/ui-design-system.md` completely before writing code.
Also consult the installed Sarvam AI skills in this workspace for exact SDK/REST payloads.

MILESTONE 1 (Foundation & Live Sarvam API Layer):
1. Initialize the Next.js 15 App Router + strict TypeScript + Tailwind CSS + daisyUI v5 + Zod + lucide-react + sarvamai (>= 1.1.15) project matching the exact directory tree in `docs/PRD.md`.
2. Implement `src/lib/sarvam/client.ts` (shared retry handler respecting `Retry-After` on 429, fail-fast on 402 `insufficient_quota_error`), `src/lib/sarvam/rate-limit.ts`, and `src/lib/sarvam/schemas.ts`.
3. Implement all server-side API routes under `src/app/api/sarvam/*` using ONLY real live calls to `process.env.SARVAM_API_KEY`:
   - `doc/start` + `doc/status` (`sarvam-vision-v1`, Extract basic, split async polling)
   - `stt` (`saaras:v4`, `codemix`, Indian billing/insurance keyterms)
   - `dictate` (`dictate-v1-2026-11-05`)
   - `retrieve` (`embeddinggemma-2` + cosine search over `data/rules_vectors.json`)
   - `prism-gate` (`sarvam-prism` via `/v2/systemone` or `client.decisions.create`)
   - `execute` (`sarvam-105b`)
   - `audit` (`deepseekv4.1-flash-1017` on Token Factory with `glm5.3-flash` fallback)
   - `localize` (`mayura:v1` / `sarvam-translate:v1`)
   - `tts` (`bulbul:v4-flash`, `mp3`, `22050` Hz)
4. Create `data/rules_source.json` (curated real TRAI, RBI Ombudsman, IRDAI, and Consumer Protection Act 2019 escalation rules) and `scripts/build-rule-vectors.ts` to generate `data/rules_vectors.json`.
5. Implement `src/lib/domain/diff-verifier.ts`, `routing-policy.ts`, `exporters.ts` (`.eml` and `.ics` generators), and `src/lib/storage/case-store.ts`.
6. Create 3 realistic redacted sample Indian dispute PDFs in `public/samples/` using a Node PDF generation script so real binary files exist for testing.

Do NOT write placeholder stubs or fake fallbacks. Run `npx tsc --noEmit` and `npx tsx scripts/build-rule-vectors.ts` and fix any errors before finishing.
```

---

## Step 3: Prompt 2 (Paste Second — Verbatim `/` Hero + Light-Mode Workbench)

```text
Read `docs/FRONTEND_PRD.md` and `.agent/rules/ui-design-system.md` strictly.

MILESTONE 2 (Complete Frontend Implementation):
1. Build Route `/` (`src/app/(landing)/page.tsx`, `src/components/landing/HeroLanding.tsx`, `src/app/(landing)/landing.css`) matching Section 2 of `docs/FRONTEND_PRD.md` pixel-for-pixel:
   - Exact CloudFront background video URL, OnlineWebFonts `BubbledotICG-FinePos`, Google Fonts `Inter`, local `GeistPixel-Circle.woff2` fallback, Font Awesome 6.5.2 CDN with exact integrity hash, and local `/assets/logo.webp`.
   - Exact CSS variables, overlapping padded icon rings, 2-line solid white headline (`Admin Tasks` / `Cleared In Minutes`), CTA (`Open Workspace` -> `/workspace`), 4-column count-up footer stats (`10`, `8`, `30`, `4`), and mobile <= 720px sheet drawer.
2. Build the light-mode application layout (`src/app/(app)/layout.tsx`) with custom `daisyUI v5` theme `niptaara-light` (`#FFFFFF` canvas, `#F8FAFC` surfaces, `#0F172A` ink, `#0F4C81` accent, `6px`/`8px` corners) and `AppHeader.tsx` with the 10-Indian-language native-script selector.
3. Build `/workspace` (`IntakePanel`, `VerificationPanel`, `PrismGateCard`, `ExecutionPacketPanel`, `AuditLogPanel`, `NativeAudioBrief`) wired end-to-end to the live `/api/sarvam/*` routes with real loading skeletons, 28s voice recording countdown, async Document AI 3-second polling, and zero hardcoded mock data.
4. Build `/cases` (`CaseLedgerTable` + slide-over detail drawer) wired to IndexedDB/localStorage.
5. Build `/evals` (`BenchmarkDashboard`) wired to `/api/sarvam/evals`.

Verify with `npx tsc --noEmit`, `npm run lint`, and `npm run build`. Fix all issues until build passes cleanly.
```

---

## Step 4: Prompt 3 (Paste Third — Benchmarks, Playwright & README)

```text
MILESTONE 3 (Verification Harness & Documentation):
1. Create `evals/cases.json` with 30 stratified Indian life-admin test cases (10 Tier A complete, 10 Tier B missing mandatory fields, 10 Tier C adversarial voice-vs-document mismatches).
2. Implement `evals/run-evals.ts` and `evals/check-languages.ts` to verify:
   - Exact Field Fidelity F1
   - 0.0% False-Auto-Send rate on Tier C cases
   - Cross-modal contradiction catch rate
   - Live HTTP 200 + native-script + valid MP3 audio across all 10 Indian languages
3. Add `tests/smoke.spec.ts` (Playwright) checking desktop (`1440x900`) and mobile (`390x844`) across `/`, `/workspace`, `/cases`, and `/evals` for zero console errors, zero horizontal overflow, and verified video element render on `/`.
4. Write a clean `README.md` containing:
   - Project overview & live link
   - Exact "Sarvam AI Product Matrix" table mapping all 8 integrated Sarvam products directly to their exact `src/app/api/sarvam/*/route.ts` file paths
   - Live `/evals` benchmark output table
   - Step-by-step local setup (`npm install`, `.env.local`, `npm run dev`).

Run all 7 verification commands from Section 6 of `docs/PRD.md` and report the exact pass/fail output.
```