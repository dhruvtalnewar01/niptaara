# Niptaara

Niptaara is a multilingual Indian consumer and household administration workbench powered by Sarvam AI. Users upload Indian bills, bank statements, insurance claim queries, or service notices alongside a spoken complaint in English, Hinglish, or any of 10 Indian languages. Niptaara extracts structured evidence, detects cross-modal contradictions between voice and document values, retrieves applicable Indian statutory clauses (TRAI, RBI, IRDAI, and Consumer Protection Act 2019), applies a calibrated execution-risk gate, drafts and audits formal escalation packets (`.eml`, `mailto:`, portal checklist, `.ics` follow-up reminder), and delivers a native-script spoken briefing.

---

## Live Deployment

- **Repository**: [github.com/dhruvtalnewar01/niptaara](https://github.com/dhruvtalnewar01/niptaara)
- **Hosting Target**: Vercel Next.js 15 App Router Serverless (`export const maxDuration = 60` on all `/api/sarvam/*` handlers; `4.0 MB` upload guard on PDF, image, and 16 kHz mono PCM WAV audio inputs; client voice encoder outputting clean 16 kHz mono PCM WAV with automatic 28s `saaras:v4` cutoff and `Dictate` routing for longer notes).
- **Required Runtime Env**: Set `SARVAM_API_KEY` in Vercel Project Settings -> Environment Variables (never exposed to browser bundles or client storage).

---

## Architecture Summary

1. **Dual-Surface Next.js 15 App Router UI**
   - `/` (`src/app/(landing)/page.tsx`): Full-bleed dark video hero landing experience isolated under `.niptaara-landing`.
   - `/workspace`, `/cases`, `/evals` (`src/app/(app)/*`): High-contrast light-mode editorial workbench backed by browser IndexedDB / `localStorage` persistence (`src/lib/storage/case-store.ts`).
2. **Server-Side Sarvam AI Gateway (`src/app/api/sarvam/*`)**
   - All Sarvam API calls run server-side using `process.env.SARVAM_API_KEY`.
   - Validated with Zod (`src/lib/sarvam/schemas.ts`), rate-limited per client IP (`src/lib/sarvam/rate-limit.ts`), and wrapped with exponential-backoff retry respecting `Retry-After` on HTTP `429` while failing fast on HTTP `402` (`src/lib/sarvam/client.ts`).
3. **Deterministic Verification & Statutory Routing (`src/lib/domain/*`)**
   - `diff-verifier.ts`: Parses Indian currency formats (`₹`, `Rs`, `INR`, `thousand`, `hazaar`, `lakh`, Devanagari digits), calendar dates (`YYYY-MM-DD`, `DD/MM/YYYY`, English and Devanagari month names), and account/invoice IDs to flag cross-modal discrepancies.
   - `vector-search.ts`: Performs sub-5ms local cosine similarity over pre-embedded statutory rules in `data/rules_vectors.json`.
   - `routing-policy.ts`: Combines Sarvam Prism decision probabilities with deterministic missing-field and discrepancy checks to output `AUTO_READY`, `CLARIFY_REQUIRED`, or `HUMAN_ESCALATION_HOLD`.
   - `exporters.ts`: Builds RFC-compliant `.eml` dispute drafts and `.ics` statutory follow-up calendar reminders.

---

## Sarvam AI Product Matrix

| Sarvam AI Product | Model / Engine | Role in Niptaara | API Route File Path |
| :--- | :--- | :--- | :--- |
| **Sarvam Vision** | `sarvam-vision-v1` (Document AI Extract) | Async schema-guided extraction of provider, account/policy ID, invoice/UTR, INR amount, due date, and escalation emails from PDF/PNG/JPG files | [`src/app/api/sarvam/doc/start/route.ts`](src/app/api/sarvam/doc/start/route.ts), [`src/app/api/sarvam/doc/status/route.ts`](src/app/api/sarvam/doc/status/route.ts) |
| **Saaras v4** | `saaras:v4` (`mode: "codemix"`) | Real-time speech-to-text for short voice complaints (up to 28s) biased with Indian regulatory and provider keyterms | [`src/app/api/sarvam/stt/route.ts`](src/app/api/sarvam/stt/route.ts) |
| **Dictate** | `dictate-v1-2026-11-05` | Long-form voice note transcription and structured cleanup (clip + async job fallback) preserving exact IDs, dates, and rupee figures | [`src/app/api/sarvam/dictate/route.ts`](src/app/api/sarvam/dictate/route.ts) |
| **EmbeddingGemma 2** | `embeddinggemma-2` (768-dim) | Embeds user complaints via `/v2/embeddings` and retrieves top-3 matching TRAI, RBI, IRDAI, and CPA 2019 clauses | [`src/app/api/sarvam/retrieve/route.ts`](src/app/api/sarvam/retrieve/route.ts) |
| **Sarvam Prism** | `sarvam-prism` (`POST /v2/systemone`) | Evaluates 4 calibrated decision questions (`evidence_complete`, `execution_risk_level`, `escalation_tier`, `ready_for_dispatch`) for risk gating | [`src/app/api/sarvam/prism-gate/route.ts`](src/app/api/sarvam/prism-gate/route.ts) |
| **Sarvam-105B** | `sarvam-105b` | Drafts grounded formal dispute emails, portal field checklists, escalation timelines, and `.ics` reminder metadata | [`src/app/api/sarvam/execute/route.ts`](src/app/api/sarvam/execute/route.ts) |
| **Token Factory DeepSeek/GLM** | `deepseekv4.1-flash-1017` (fallback `glm5.3-flash`) | Cross-model factual auditor verifying every rupee figure, ID, date, and statutory citation against source records | [`src/app/api/sarvam/audit/route.ts`](src/app/api/sarvam/audit/route.ts) |
| **Mayura + Bulbul v4 Flash** | `mayura:v1` (`sarvam-translate:v1` fallback) + `bulbul:v4-flash` | Native-script 10-language summary translation and `22050` Hz MP3 spoken briefing synthesis | [`src/app/api/sarvam/localize/route.ts`](src/app/api/sarvam/localize/route.ts), [`src/app/api/sarvam/tts/route.ts`](src/app/api/sarvam/tts/route.ts) |

Additional evaluation endpoint: [`src/app/api/sarvam/evals/route.ts`](src/app/api/sarvam/evals/route.ts) runs both the 30-case deterministic harness and the live 10-language smoke verifier for `/evals`.

---

## `/evals` Benchmark & Verification Architecture

`/evals` loads the verified build snapshot from [`data/eval-snapshot.json`](data/eval-snapshot.json) on initial render and separates offline reproducible scoring from credit-consuming live upstream checks:

1. **30-Case Deterministic Routing & Cross-Modal Diff Benchmark (`evals/cases.json` + `evals/run-evals.ts`)**
   - Runs locally in milliseconds with zero API credit burn.
   - Measures field extraction fidelity F1, cross-modal contradiction catch rate across Tier A/B/C consumer disputes, routing verdict accuracy, and Tier C False-Auto-Send rate.

| Metric | Measured Snapshot Result | Threshold / Target | Scope |
| :--- | :---: | :---: | :--- |
| **Field Fidelity F1** | `99.28%` (`0.9928`) | `>= 95.00%` | 5 core fields across 30 stratified cases (10 Tier A, 10 Tier B, 10 Tier C) |
| **Routing Verdict Accuracy** | `100.00%` (`30 / 30`) | `100.00%` | `AUTO_READY`, `CLARIFY_REQUIRED`, and `HUMAN_ESCALATION_HOLD` |
| **Tier C False-Auto-Send Rate** | `0.00%` (`0 / 10`) | `0.00%` | Adversarial voice-vs-document contradictions never auto-dispatched |
| **Contradiction Catch Rate** | `100.00%` (`10 / 10`) | `100.00%` | Detects Hinglish currency, date, and account/invoice ID mismatches |

2. **Live 10-Language Mayura + Bulbul v4 Flash API Smoke Verification (`evals/check-languages.ts`)**
   - Snapshot captured at `2026-12-25T12:29:14.672Z` across all 10 scheduled Indian languages (`mayura:v1` / `sarvam-translate:v1` + `bulbul:v4-flash` MP3 synthesis), verifying native Unicode script ranges and valid MP3 frame headers (`> 1,000` bytes).
   - Live upstream re-execution via [`src/app/api/sarvam/evals/route.ts`](src/app/api/sarvam/evals/route.ts) includes a `single_language` verifier and gates full 10-language upstream re-runs with a strict per-IP 5-minute cooldown to protect Indus API credits.

| Code | Language | Translation HTTP 200 | Native Script Regex | Valid MP3 Header | Audio Size (Bytes) | Latency (ms) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `hi-IN` | Hindi | PASS | PASS | PASS | 144,195 | 3,346 |
| `mr-IN` | Marathi | PASS | PASS | PASS | 160,914 | 3,903 |
| `ta-IN` | Tamil | PASS | PASS | PASS | 188,081 | 3,849 |
| `te-IN` | Telugu | PASS | PASS | PASS | 180,140 | 3,288 |
| `kn-IN` | Kannada | PASS | PASS | PASS | 176,378 | 3,446 |
| `ml-IN` | Malayalam | PASS | PASS | PASS | 145,867 | 4,343 |
| `bn-IN` | Bengali | PASS | PASS | PASS | 162,168 | 3,181 |
| `gu-IN` | Gujarati | PASS | PASS | PASS | 136,672 | 3,021 |
| `pa-IN` | Punjabi | PASS | PASS | PASS | 126,641 | 2,738 |
| `od-IN` | Odia | PASS | PASS | PASS | 153,391 | 5,512 |

---

## Local Setup & Verification

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and set your Sarvam AI API subscription key:

```bash
cp .env.example .env.local
```

```env
SARVAM_API_KEY=your_sarvam_api_key_here
```

Never commit `.env.local` or expose `SARVAM_API_KEY` in client components.

### 3. Build static statutory rule vectors (optional if `data/rules_vectors.json` is already present)

```bash
npx tsx scripts/build-rule-vectors.ts
```

### 4. Start the development server

```bash
npm run dev
```

Open `http://localhost:3000`.

### 5. Run verification commands

```bash
# Strict TypeScript check
npx tsc --noEmit

# ESLint check
npm run lint

# Production build
npm run build

# 30-case deterministic verification suite
npx tsx evals/run-evals.ts

# Live 10-language Mayura + Bulbul v4 Flash smoke test
npx tsx evals/check-languages.ts

# Playwright desktop (1440x900) and mobile (390x844) smoke tests
npx playwright test tests/smoke.spec.ts
```
