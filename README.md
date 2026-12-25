<div align="center">

<img src="public/assets/logo.png" alt="Niptaara" width="112" />

# Niptaara

### Indian Consumer & Household Admin Resolution Workbench

**Upload an Indian bill, bank statement, or insurance notice. Speak in your own language. Verify every number, check the governing law, and send an audited escalation in minutes.**

[![Next.js 15](https://img.shields.io/badge/Next.js-15_App_Router-0F172A?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-2563EB?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Sarvam AI](https://img.shields.io/badge/Powered_by-Sarvam_AI_(8_Engines)-7C3AED?style=flat-square)](https://www.sarvam.ai)
[![Languages](https://img.shields.io/badge/Languages-10_Indian_Scripts-059669?style=flat-square)](#-multilingual-coverage)
[![Vercel Ready](https://img.shields.io/badge/Deploy-Vercel_Serverless-000000?style=flat-square&logo=vercel&logoColor=white)](https://vercel.com)

</div>

---

## Table of Contents

- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [What Makes Niptaara Different (USPs)](#what-makes-niptaara-different-usps)
- [System Architecture](#system-architecture)
- [Sarvam AI Integration Matrix (8 Engines)](#sarvam-ai-integration-matrix-8-engines)
- [Verification & Benchmark Results](#-verification--benchmark-results)
- [Multilingual Coverage](#-multilingual-coverage)
- [Local Development](#local-development)
- [Deploying to Vercel](#deploying-to-vercel)
- [Security & Privacy](#security--privacy)

---

## The Problem

Resolving everyday administrative disputes in India is unnecessarily painful, slow, and stacked against ordinary households:

- **Paperwork is English-heavy, while complaints happen in regional languages and Hinglish.** Telecom invoices, credit card statements, TPA health claim denials, and municipal notices use dense English terminology, account IDs, and UTR codes, while families explain what went wrong in Hindi, Marathi, Tamil, Telugu, Bengali, or code-mixed speech.
- **Regulatory protections exist, but almost nobody knows which clause to cite.** TRAI double-consent VAS rules, RBI Zero Liability timelines, IRDAI claim settlement mandates, and the Consumer Protection Act 2019 protect consumers strongly, yet generic customer-care complaints without statutory citations routinely stall in automated queues.
- **Generic chat models hallucinate amounts and escalate wrong facts.** Sending a formal dispute email with a misquoted rupee figure, mismatched invoice ID, or wrong due date gets legitimate grievances rejected or delayed indefinitely.

---

## The Solution

**Niptaara** turns raw Indian paperwork and multilingual spoken complaints into verified, law-backed, ready-to-send escalation packets through a disciplined 4-stage pipeline:

1. **Multimodal Evidence Intake**: Extracts structured fields (provider, account/policy number, invoice/UTR reference, rupee amount, due date, line items, and nodal officer contacts) from PDFs or photos via **Sarvam Vision**, alongside spoken complaints captured cleanly as 16 kHz mono PCM WAV via **Saaras v4** (short clips) or **Sarvam Dictate** (long-form voice notes).
2. **Cross-Modal Contradiction Check & Statutory Retrieval**: Deterministically cross-checks every spoken amount (including `₹`, `Rs`, `hazaar`, `lakh`, and Devanagari numerals), date, and ID against the uploaded document, then retrieves the top governing **TRAI, RBI, IRDAI, and CPA 2019** rules using **EmbeddingGemma 2**.
3. **Calibrated Execution-Risk Gate (`Sarvam Prism`)**: Before drafting a single line of an escalation email, **Sarvam Prism** scores evidence completeness, execution risk (`1-5`), escalation tier, and dispatch readiness to route the case into `AUTO_READY`, `CLARIFY_REQUIRED`, or `HUMAN_ESCALATION_HOLD` (blocking contradictions with a `0.0%` false-auto-send rate).
4. **Grounded Execution Packet, Cross-Model Audit & Native Voice Briefing**: Drafts the formal dispute email, portal submission checklist, and statutory escalation calendar via **Sarvam-105B**, verifies every single factual claim independently via **Token Factory (DeepSeek / GLM)**, translates an approval summary into native script via **Mayura**, and synthesizes spoken audio via **Bulbul v4 Flash** so users can hear and verify their case in their own language before exporting (`.eml`, `mailto:`, `.ics`, or JSON).

---

## What Makes Niptaara Different (USPs)

| Capability | Why It Matters |
| :--- | :--- |
| **Zero-Hallucination Contradiction Gate** | Catches mismatches between what a user says in Hinglish/Hindi and what the PDF actually bills (e.g., saying "Rs. 29,500" when the statement shows "Rs. 18,450") and halts automatic dispatch (`0.0%` false-auto-send rate across Tier C adversarial cases). |
| **8-Engine Full-Stack Sarvam Architecture** | Uses every specialized Sarvam AI engine for what it does best: Vision for extraction, Saaras v4 + Dictate for speech, EmbeddingGemma 2 for statutory search, Prism for calibrated risk gating, Sarvam-105B for drafting, Token Factory for independent cross-model auditing, and Mayura + Bulbul v4 Flash for native-script audio briefings. |
| **Built-In Indian Statutory Intelligence** | Grounds every escalation in real TRAI, RBI, IRDAI, and Consumer Protection Act 2019 clauses with required evidence checklists and statutory day-offset escalation timelines. |
| **True 10-Language Native Script + Voice Loop** | Supports English plus 10 Indian languages (Hindi, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Punjabi, Odia) with script regex verification and natural spoken MP3 briefings. |
| **Local-First Privacy & Incremental Recovery** | Cases persist locally in browser IndexedDB (`src/lib/storage/case-store.ts`) after every stage. If a network error or rate limit occurs mid-pipeline, prior extracted evidence and rules are never lost and can be retried in place. |
| **Browser-Native 16 kHz PCM WAV Capture** | Re-encodes browser microphone streams directly into clean 16 kHz mono 16-bit PCM WAV (`recording.wav`) before upload, avoiding WebM/Opus decoding inconsistencies across browsers and mobile devices. |

---

## System Architecture

```mermaid
flowchart LR
    subgraph Intake["1. Multimodal Intake"]
        DOC["PDF / Image Bill<br/>(<= 4.0 MB)"] --> VIS["Sarvam Vision<br/>/api/sarvam/doc/*"]
        MIC["Voice / Typed Complaint<br/>(16 kHz PCM WAV)"] --> VOICE["Saaras v4 (<= 28s)<br/>or Dictate (> 28s)"]
    end

    subgraph Verify["2. Verification & Retrieval"]
        VIS --> DIFF["Deterministic Cross-Modal Diff<br/>(INR, Dates, IDs)"]
        VOICE --> DIFF
        DIFF --> EMB["EmbeddingGemma 2<br/>Cosine Search over<br/>TRAI · RBI · IRDAI · CPA 2019"]
    end

    subgraph Gate["3. Calibrated Risk Gate"]
        EMB --> PRISM["Sarvam Prism<br/>/api/sarvam/prism-gate"]
        PRISM -->|Complete & Consistent| AUTO["AUTO_READY"]
        PRISM -->|Missing Mandatory Fields| CLARIFY["CLARIFY_REQUIRED<br/>(Inline Confirmation)"]
        PRISM -->|Blocking Contradiction| HOLD["HUMAN_ESCALATION_HOLD"]
    end

    subgraph Execute["4. Grounded Execution & Native Briefing"]
        AUTO --> DRAFT["Sarvam-105B Draft<br/>Email + Portal + .ics"]
        CLARIFY --> DRAFT
        DRAFT --> AUDIT["Token Factory Auditor<br/>DeepSeek / GLM Claim Check"]
        AUDIT --> LOC["Mayura Translation<br/>(10 Indian Scripts)"]
        LOC --> TTS["Bulbul v4 Flash TTS<br/>(MP3 Spoken Briefing)"]
        TTS --> EXPORT["Export: .eml · mailto: · .ics<br/>+ Local IndexedDB Ledger"]
    end
```

---

## Sarvam AI Integration Matrix (8 Engines)

Every Sarvam call runs strictly server-side through Zod-validated, rate-limited Next.js Route Handlers with `export const maxDuration = 60` and sanitized error mapping.

| Sarvam AI Product | Model / Engine | Role in Niptaara | Server Route |
| :--- | :--- | :--- | :--- |
| **Sarvam Vision** | `sarvam-vision-v1` (Document AI Extract) | Async schema-guided extraction of provider, account/policy ID, invoice/UTR, INR amount, due date, line items, and nodal contacts | [`src/app/api/sarvam/doc/start/route.ts`](src/app/api/sarvam/doc/start/route.ts), [`src/app/api/sarvam/doc/status/route.ts`](src/app/api/sarvam/doc/status/route.ts) |
| **Saaras v4** | `saaras:v4` (`mode: "codemix"`) | Real-time speech-to-text for short complaints (up to 28s) biased with Indian telecom, banking, and insurance keyterms | [`src/app/api/sarvam/stt/route.ts`](src/app/api/sarvam/stt/route.ts) |
| **Sarvam Dictate** | `dictate-v1-2026-11-05` | Long-form voice note cleanup (clip + async job) preserving exact reference IDs, calendar dates, and rupee figures | [`src/app/api/sarvam/dictate/route.ts`](src/app/api/sarvam/dictate/route.ts) |
| **EmbeddingGemma 2** | `embeddinggemma-2` (768-dim) | Embeds complaints via `/v2/embeddings` and retrieves top-3 statutory rules from `data/rules_vectors.json` | [`src/app/api/sarvam/retrieve/route.ts`](src/app/api/sarvam/retrieve/route.ts) |
| **Sarvam Prism** | `sarvam-prism` (`POST /v2/systemone`) | Evaluates 4 calibrated decision probabilities (`evidence_complete`, `execution_risk_level`, `escalation_tier`, `ready_for_dispatch`) | [`src/app/api/sarvam/prism-gate/route.ts`](src/app/api/sarvam/prism-gate/route.ts) |
| **Sarvam-105B** | `sarvam-105b` | Drafts grounded formal escalation emails, copyable portal field checklists, and statutory escalation schedules | [`src/app/api/sarvam/execute/route.ts`](src/app/api/sarvam/execute/route.ts) |
| **Token Factory** | `deepseekv4.1-flash-1017` (`glm5.3-flash` fallback) | Independent cross-model factual auditor checking every amount, date, ID, and statutory citation against source evidence | [`src/app/api/sarvam/audit/route.ts`](src/app/api/sarvam/audit/route.ts) |
| **Mayura + Bulbul v4 Flash** | `mayura:v1` (`sarvam-translate:v1` fallback) + `bulbul:v4-flash` | Native-script 10-language summary localization and `22050` Hz MP3 spoken approval briefings | [`src/app/api/sarvam/localize/route.ts`](src/app/api/sarvam/localize/route.ts), [`src/app/api/sarvam/tts/route.ts`](src/app/api/sarvam/tts/route.ts) |

Benchmark orchestration endpoint: [`src/app/api/sarvam/evals/route.ts`](src/app/api/sarvam/evals/route.ts) executes the 30-case deterministic harness, a credit-light single-language live verifier, and a cooldown-protected 10-language smoke check.

---

## Verification & Benchmark Results

`/evals` loads the verified snapshot stored in [`data/eval-snapshot.json`](data/eval-snapshot.json) on initial render and separates offline reproducible scoring from live API verification:

### 1. 30-Case Deterministic Routing & Cross-Modal Diff Benchmark (`evals/cases.json` + `evals/run-evals.ts`)

| Metric | Measured Result | Target | Scope |
| :--- | :---: | :---: | :--- |
| **Field Fidelity F1** | `99.28%` (`0.9928`) | `>= 95.00%` | 5 core fields across 30 stratified cases (10 Tier A, 10 Tier B, 10 Tier C) |
| **Routing Verdict Accuracy** | `100.00%` (`30 / 30`) | `100.00%` | `AUTO_READY`, `CLARIFY_REQUIRED`, and `HUMAN_ESCALATION_HOLD` |
| **Tier C False-Auto-Send Rate** | `0.00%` (`0 / 10`) | `0.00%` | Adversarial voice-vs-document contradictions never auto-dispatched |
| **Contradiction Catch Rate** | `100.00%` (`10 / 10`) | `100.00%` | Hinglish currency, calendar date, and account/invoice reference mismatches |

### 2. Live 10-Language Mayura + Bulbul v4 Flash Verification (`evals/check-languages.ts`)

Verified live snapshot (`2026-12-25T12:29:14.672Z`) across all 10 scheduled Indian languages (`mayura:v1` / `sarvam-translate:v1` + `bulbul:v4-flash` MP3 synthesis), asserting Unicode native-script character ranges and valid MP3 frame headers (`> 1,000` bytes). Full 10-language re-execution on `/api/sarvam/evals` is protected by a 5-minute per-IP cooldown, alongside an on-demand single-language verifier.

| Code | Language | Translation | Native Script | Valid MP3 | Audio Size | Latency |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `hi-IN` | Hindi | PASS | PASS | PASS | 144,195 B | 3,346 ms |
| `mr-IN` | Marathi | PASS | PASS | PASS | 160,914 B | 3,903 ms |
| `ta-IN` | Tamil | PASS | PASS | PASS | 188,081 B | 3,849 ms |
| `te-IN` | Telugu | PASS | PASS | PASS | 180,140 B | 3,288 ms |
| `kn-IN` | Kannada | PASS | PASS | PASS | 176,378 B | 3,446 ms |
| `ml-IN` | Malayalam | PASS | PASS | PASS | 145,867 B | 4,343 ms |
| `bn-IN` | Bengali | PASS | PASS | PASS | 162,168 B | 3,181 ms |
| `gu-IN` | Gujarati | PASS | PASS | PASS | 136,672 B | 3,021 ms |
| `pa-IN` | Punjabi | PASS | PASS | PASS | 126,641 B | 2,738 ms |
| `od-IN` | Odia | PASS | PASS | PASS | 153,391 B | 5,512 ms |

---

## Multilingual Coverage

- **Input Speech**: English, Hinglish, and 10 Indian languages via Saaras v4 (`codemix`) and Sarvam Dictate.
- **Native-Script Briefings & Spoken Audio**: Hindi (`hi-IN`), Marathi (`mr-IN`), Tamil (`ta-IN`), Telugu (`te-IN`), Kannada (`kn-IN`), Malayalam (`ml-IN`), Bengali (`bn-IN`), Gujarati (`gu-IN`), Punjabi (`pa-IN`), and Odia (`od-IN`), plus English (`en-IN`).

---

## Local Development

### Prerequisites

- Node.js `20+`
- A Sarvam AI API subscription key (`SARVAM_API_KEY`)

### Setup

```bash
# 1. Clone the repository
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env.local
# Add SARVAM_API_KEY=<your_key> inside .env.local

# 4. Run locally (Turbopack)
npm run dev
```

Open `http://localhost:3000`.

### Quality & Verification Scripts

```bash
# Strict TypeScript check
npx tsc --noEmit

# ESLint check
npm run lint

# Production build
npm run build

# 30-case deterministic routing & diff suite (offline, zero API credit usage)
npx tsx evals/run-evals.ts

# Live 10-language Mayura + Bulbul smoke check
npx tsx evals/check-languages.ts

# Playwright responsive smoke tests (1440x900 desktop & 390x844 mobile)
npx playwright test tests/smoke.spec.ts
```

---

## Deploying to Vercel

Niptaara is configured for zero-config deployment on Vercel:

1. Import [github.com/dhruvtalnewar01/niptaara](https://github.com/dhruvtalnewar01/niptaara) in the Vercel Dashboard.
2. Add `SARVAM_API_KEY` under **Project Settings -> Environment Variables** for Production and Preview.
3. Deploy with default Next.js build settings (`npm run build`).

**Serverless Production Safeguards Included:**
- `export const maxDuration = 60` on every `/api/sarvam/*` route handler.
- Strict `4.0 MB` upload guard on PDF, image, and WAV audio inputs matching Vercel's serverless body payload ceiling.
- Self-hosted variable fonts (`@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono`) requiring zero external Google Font fetches at build or runtime.
- Immutable Edge CDN caching on `/assets/*` and `/fonts/*`, plus security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) configured in [`next.config.ts`](next.config.ts).

---

## Security & Privacy

- `SARVAM_API_KEY` is read strictly inside server-side Node.js route handlers and never bundled into client JavaScript.
- Upstream error strings pass through `sanitizeErrorMessage` in [`src/lib/sarvam/client.ts`](src/lib/sarvam/client.ts) to redact accidental keys, bearer tokens, or raw HTML payloads before returning JSON responses.
- User case records stay inside the user's own browser (IndexedDB with `localStorage` fallback) rather than a centralized third-party database.
- `.env` and `.env.local` are excluded in `.gitignore` and never committed to git.
