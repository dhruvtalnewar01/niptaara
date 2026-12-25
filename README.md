# Niptaara

Niptaara is a multilingual Indian consumer and household administration workbench powered by Sarvam AI. Users upload Indian bills, bank statements, insurance claim queries, or service notices alongside a spoken complaint in English, Hinglish, or any of 10 Indian languages. Niptaara extracts structured evidence, detects cross-modal contradictions between voice and document values, retrieves applicable Indian statutory clauses (TRAI, RBI, IRDAI, and Consumer Protection Act 2019), applies a calibrated execution-risk gate, drafts and audits formal escalation packets (`.eml`, `mailto:`, portal checklist, `.ics` follow-up reminder), and delivers a native-script spoken briefing.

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

## Live `/evals` Benchmark Metrics

### 30-Case Stratified Verification Suite (`evals/cases.json` + `evals/run-evals.ts`)

| Metric | Measured Result | Threshold / Target | Scope |
| :--- | :---: | :---: | :--- |
| **Field Fidelity F1** | `99.28%` (`0.9928`) | `>= 95.00%` | 5 core fields across 30 stratified cases (10 Tier A, 10 Tier B, 10 Tier C) |
| **Routing Verdict Accuracy** | `100.00%` (`30 / 30`) | `100.00%` | `AUTO_READY`, `CLARIFY_REQUIRED`, and `HUMAN_ESCALATION_HOLD` |
| **Tier C False-Auto-Send Rate** | `0.00%` (`0 / 10`) | `0.00%` | Adversarial voice-vs-document contradictions never auto-dispatched |
| **Contradiction Catch Rate** | `100.00%` (`10 / 10`) | `100.00%` | Detects Hinglish currency, date, and account/invoice ID mismatches |

### Live 10-Language Smoke Verification (`evals/check-languages.ts`)

All 10 scheduled Indian languages verified against live `Mayura` translation and `Bulbul v4 Flash` (`mp3`, `22050` Hz) synthesis:

| Code | Language | Translation HTTP 200 | Native Script Regex | Valid MP3 Header | Audio Size (Bytes) | Latency (ms) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `hi-IN` | Hindi | PASS | PASS | PASS | 136,672 | 3,875 |
| `mr-IN` | Marathi | PASS | PASS | PASS | 168,855 | 5,327 |
| `ta-IN` | Tamil | PASS | PASS | PASS | 178,886 | 4,303 |
| `te-IN` | Telugu | PASS | PASS | PASS | 188,081 | 4,422 |
| `kn-IN` | Kannada | PASS | PASS | PASS | 170,109 | 3,649 |
| `ml-IN` | Malayalam | PASS | PASS | PASS | 144,195 | 3,508 |
| `bn-IN` | Bengali | PASS | PASS | PASS | 149,629 | 3,734 |
| `gu-IN` | Gujarati | PASS | PASS | PASS | 134,164 | 3,174 |
| `pa-IN` | Punjabi | PASS | PASS | PASS | 147,121 | 3,329 |
| `od-IN` | Odia | PASS | PASS | PASS | 167,601 | 3,230 |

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
