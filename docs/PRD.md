# Niptaara: Product Requirements Document (PRD)

## 1. Product Definition & User Persona

### Core Problem
Indian households and salaried professionals routinely delay high-friction administrative tasks for weeks: disputing erroneous broadband or utility bills, contesting unauthorized bank charges, resolving health insurance reimbursement queries, and replying to housing society or service notices. These tasks stall because source documents arrive as dense English or regional-language PDFs and photos, regulatory escalation hierarchies (TRAI, RBI, IRDAI, Consumer Protection Act 2019) are fragmented, and drafting accurate formal correspondence requires cross-checking exact account numbers, dates, and statutory clauses without errors.

### Primary User Persona
- **Profile:** Urban and Tier-2 Indian working professional (ages 24 to 45) managing personal and family household bills, banking, telecom, and insurance paperwork across English and one or more Indian languages.
- **Technical Context:** Uses desktop or mobile browser; prefers speaking short instructions in Hindi, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Punjabi, Odia, or code-mixed Hinglish rather than typing long formal emails.

### Core Job-To-Be-Done
When an administrative issue or billing discrepancy arrives as a document or notice, the user uploads the file and speaks their complaint in their native language. Niptaara extracts verified structured fields, flags cross-modal contradictions between voice and document, retrieves applicable Indian statutory clauses, computes a calibrated execution-risk gate, generates a factual, audited escalation packet (email draft, downloadable `.eml`, portal submission checklist, `.ics` follow-up reminder), and delivers a concise spoken approval briefing in the user's chosen Indian language.

---

## 2. Functional Scope (P0 Must-Ship vs. Cut List)

### P0 Must-Ship User Flows

#### Flow 1: Multimodal Case Intake (Document + Voice)
- **Inputs:**
  - User uploads a PDF, PNG, or JPEG document (up to 20 pages / 100 MiB) OR loads a verified Indian utility/insurance test file from `/public/samples`.
  - User records a short voice instruction (capped at 28 seconds via browser MediaRecorder) OR a long spoken explanation (30 seconds to 10 minutes), OR enters text directly.
  - User selects preferred output language from 10 supported Indian languages (`hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `pa-IN`, `od-IN`) plus `en-IN`.
- **System Actions:**
  1. `POST /api/sarvam/doc/start` initiates an async `sarvam-vision-v1` Extract job (`basic` mode) using a strict JSON extraction schema (`provider_name`, `document_type`, `account_or_policy_id`, `invoice_or_ref_no`, `billed_amount_inr`, `due_date`, `billing_period`, `line_items`, `customer_name`, `escalation_contacts`).
  2. Client polls `GET /api/sarvam/doc/status?jobId=...` every 3 seconds until completion, rendering incremental status.
  3. Voice clip (at most 28s) hits `POST /api/sarvam/stt` (`saaras:v4`, `mode: "codemix"`, domain keyterms). Longer audio hits `POST /api/sarvam/dictate` (`dictate-v1-2026-11-05`) with structured `output_rules`.
- **Expected Outputs:** Normalized `CaseIntakeRecord` persisted to browser IndexedDB/localStorage with extracted document JSON, page provenance, raw transcript, and detected language code.

#### Flow 2: Deterministic Cross-Modal Verification & Statutory Retrieval
- **Inputs:** `CaseIntakeRecord` (extracted document fields + spoken intent).
- **System Actions:**
  1. Deterministic TypeScript verifier compares numeric amounts, dates, and IDs stated in voice transcript against Document AI extracted values, producing explicit `DiscrepancyFlag[]` objects (`AMOUNT_MISMATCH`, `MISSING_ACCOUNT_ID`, `MISSING_INVOICE_NO`, `DATE_CONFLICT`).
  2. `POST /api/sarvam/retrieve` embeds the normalized complaint summary using `embeddinggemma-2` (768-dim via Token Factory `/v2/embeddings`) and computes cosine similarity against pre-indexed statutory chunks in `data/rules_vectors.json` (covering TRAI, RBI Ombudsman, IRDAI Policyholder Protection, and Consumer Protection Act 2019).
- **Expected Outputs:** Top 3 matching statutory clauses with citation IDs, required evidence checklists, and deterministic discrepancy flags.

#### Flow 3: Calibrated Execution-Risk Gating (`Sarvam Prism`)
- **Inputs:** Unified JSON payload `{ extractedDoc, voiceIntent, discrepancyFlags, matchedRules }`.
- **System Actions:**
  - `POST /api/sarvam/prism-gate` calls `POST /v2/systemone` (`sarvam-prism`) with 4 structured decision questions in one call:
    1. `evidence_complete`: yes/no
    2. `execution_risk_level`: ordered score `1` to `5`
    3. `escalation_tier`: choice (`Customer Support`, `Nodal Officer`, `Regulatory Ombudsman`, `Consumer Portal`)
    4. `ready_for_dispatch`: yes/no
  - Deterministic routing policy applies thresholds:
    - `AUTO_READY`: `evidence_complete >= 0.75` AND `ready_for_dispatch >= 0.75` AND `discrepancyFlags.length === 0`.
    - `CLARIFY_REQUIRED`: missing mandatory field or `evidence_complete < 0.75`.
    - `HUMAN_ESCALATION_HOLD`: any high-severity discrepancy flag OR `execution_risk_level >= 4`.
- **Expected Outputs:** Routing verdict, calibrated probability bars for all 4 questions, and targeted micro-clarification inputs if status is `CLARIFY_REQUIRED` or `HUMAN_ESCALATION_HOLD`.

#### Flow 4: Grounded Execution Packet Generation & Cross-Model Audit
- **Inputs:** Verified case state (after user confirms or resolves any clarification prompt) + retrieved statutory clauses.
- **System Actions:**
  1. `POST /api/sarvam/execute` calls `sarvam-105b` (`/v2/chat/completions`, structured JSON output) to generate: formal dispute email (`subject`, `to_guidance`, `body`), grievance portal submission payload (field-by-field copy blocks), escalation timeline (Day 0, Day 7, Day 15 statutory triggers), and `.ics` calendar reminder metadata.
  2. `POST /api/sarvam/audit` sends `{ extractedDoc, matchedRules, generatedPacket }` to an independent Token Factory model (`deepseekv4.1-flash-1017` with `glm5.3-flash` fallback) strictly enforcing a factual audit: verifies every rupee figure, date, account number, and statutory citation in the draft appears verbatim in `extractedDoc` or `matchedRules`.
- **Expected Outputs:** Audited `ExecutionPacket` displaying explicit `AUDIT_PASS` or itemized `AUDIT_WARNINGS`, with 1-click `mailto:` launch, `.eml` file download, `.ics` calendar file download, and clipboard copy controls.

#### Flow 5: Native-Script 10-Language Briefing & Spoken Approval
- **Inputs:** Audited `ExecutionPacket` summary + user's selected Indian language (`hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `pa-IN`, `od-IN`, or `en-IN`).
- **System Actions:**
  1. `POST /api/sarvam/localize` calls `mayura:v1` (or `sarvam-translate:v1`) to produce a crisp 3-sentence executive summary strictly in native script (never romanized Indic).
  2. `POST /api/sarvam/tts` calls `bulbul:v4-flash` (`output_audio_codec: "mp3"`, `speech_sample_rate: 22050`) to synthesize spoken audio from the verified native-script text.
- **Expected Outputs:** Rendered native-script briefing card paired with an HTML5 audio player showing duration, play/pause, and replay controls.

#### Flow 6: Automated Evaluation Suite (`/evals`)
- **Inputs:** User clicks `Run Benchmark Suite` or runs CLI `npm run eval:all`.
- **System Actions:** Executes deterministic checks over `evals/cases.json` (30 stratified Tier A/B/C cases) and live 10-language smoke verification.
- **Expected Outputs:** Reproducible metrics table displaying Exact Field Fidelity (F1), False-Auto-Send Rate, Cross-Modal Contradiction Catch Rate, and 10-Language Script/Audio Pass Matrix.

### P1 Controlled Stretch (Only After All P0 Flows Pass Verification)
- **Interactive Voice Rehearsal & Approval:** `POST /api/sarvam/voice-agent` launching a Samvaad Web SDK voice session loaded with the verified case dossier so users can rehearse a support call or approve dispatch hands-free.

### Explicit Cut List (Out of Scope)
- User authentication, OAuth login flows, and password management (app must run immediately with local browser persistence).
- External managed vector databases or cloud SQL databases (use build-time static `data/rules_vectors.json` + client IndexedDB/localStorage).
- Automated unattended SMTP email sending or PSTN phone dialing (use `mailto:`, `.eml`, and `.ics` exports to eliminate spam/telephony compliance risk).
- Video dubbing or instant voice cloning (`Content Studio` excluded due to credit burn and zero accuracy gain).
- Third-party payment gateways or subscription billing UI.

---

## 3. System Architecture & Data Contracts

### Exact Directory Tree

```text
niptaara/
├── docs/
│   ├── PRD.md
│   ├── FRONTEND_PRD.md
│   └── ANTIGRAVITY_PROMPTS.md
├── .agent/
│   └── rules/
│       └── ui-design-system.md
├── data/
│   ├── rules_source.json
│   └── rules_vectors.json
├── evals/
│   ├── cases.json
│   ├── run-evals.ts
│   └── check-languages.ts
├── public/
│   ├── assets/
│   │   └── logo.webp
│   ├── fonts/
│   │   └── GeistPixel-Circle.woff2
│   └── samples/
│       ├── sample-telecom-bill.pdf
│       ├── sample-insurance-query.pdf
│       └── sample-bank-dispute.pdf
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   ├── (landing)/
│   │   │   ├── page.tsx
│   │   │   └── landing.css
│   │   ├── (app)/
│   │   │   ├── layout.tsx
│   │   │   ├── workspace/
│   │   │   │   └── page.tsx
│   │   │   ├── cases/
│   │   │   │   └── page.tsx
│   │   │   └── evals/
│   │   │       └── page.tsx
│   │   └── api/
│   │       └── sarvam/
│   │           ├── doc/
│   │           │   ├── start/route.ts
│   │           │   └── status/route.ts
│   │           ├── stt/route.ts
│   │           ├── dictate/route.ts
│   │           ├── retrieve/route.ts
│   │           ├── prism-gate/route.ts
│   │           ├── execute/route.ts
│   │           ├── audit/route.ts
│   │           ├── localize/route.ts
│   │           ├── tts/route.ts
│   │           └── evals/route.ts
│   ├── components/
│   │   ├── landing/
│   │   │   └── HeroLanding.tsx
│   │   ├── layout/
│   │   │   ├── AppHeader.tsx
│   │   │   └── LanguageSelector.tsx
│   │   ├── workspace/
│   │   │   ├── IntakePanel.tsx
│   │   │   ├── VerificationPanel.tsx
│   │   │   ├── PrismGateCard.tsx
│   │   │   ├── ExecutionPacketPanel.tsx
│   │   │   ├── AuditLogPanel.tsx
│   │   │   └── NativeAudioBrief.tsx
│   │   ├── cases/
│   │   │   └── CaseLedgerTable.tsx
│   │   └── evals/
│   │       └── BenchmarkDashboard.tsx
│   ├── lib/
│   │   ├── sarvam/
│   │   │   ├── client.ts
│   │   │   ├── rate-limit.ts
│   │   │   └── schemas.ts
│   │   ├── domain/
│   │   │   ├── diff-verifier.ts
│   │   │   ├── vector-search.ts
│   │   │   ├── routing-policy.ts
│   │   │   └── exporters.ts
│   │   └── storage/
│   │       └── case-store.ts
│   └── types/
│       └── case.ts
├── scripts/
│   └── build-rule-vectors.ts
├── package.json
├── tsconfig.json
├── tailwind.config.ts
└── next.config.ts
```

### API Endpoints & Data Contracts

All `/api/sarvam/*` routes execute server-side only using `process.env.SARVAM_API_KEY`, validate input with Zod, apply per-IP sliding-window rate limiting (`lib/sarvam/rate-limit.ts`), and map upstream errors consistently:
- `400 BAD_REQUEST`: Zod schema validation failure or invalid file MIME/duration.
- `402 INSUFFICIENT_CREDITS`: Upstream `insufficient_quota_error` (never retried; UI renders explicit credit exhaustion banner).
- `429 RATE_LIMITED`: Upstream throttle after 3 exponential backoff retries respecting `Retry-After` header.
- `502 UPSTREAM_ERROR`: Sarvam API 5xx or malformed payload, returning `{ error: { code, message, retryable } }`.

| Endpoint | Method | Request Schema | Response Schema (200 OK) | Upstream Sarvam Call |
| :--- | :--- | :--- | :--- | :--- |
| `/api/sarvam/doc/start` | `POST` | `multipart/form-data`: `file` (PDF/PNG/JPG, max 100 MiB) | `{ jobId: string, status: "queued" \| "processing" }` | `POST /doc-ai/v1/job` (`sarvam-vision-v1`, Extract basic) |
| `/api/sarvam/doc/status` | `GET` | Query: `jobId` | `{ status: "processing" \| "completed" \| "failed", extracted?: ExtractedDoc, pageCount?: number, latencyMs: number }` | `GET /doc-ai/v1/job/{jobId}` |
| `/api/sarvam/stt` | `POST` | `multipart/form-data`: `audio` (max 28s), `languageCode` (`unknown` or `*-IN`) | `{ transcript: string, detectedLanguage: string, latencyMs: number }` | `POST /speech-to-text` (`saaras:v4`, `mode: "codemix"`, keyterms) |
| `/api/sarvam/dictate` | `POST` | `multipart/form-data`: `audio`, `languageCode` | `{ cleanedText: string, jobId?: string, latencyMs: number }` | `POST /v2/dictate` (`dictate-v1-2026-11-05`) |
| `/api/sarvam/retrieve` | `POST` | `{ queryText: string, categoryHint?: string }` | `{ rules: StatutoryRuleMatch[], latencyMs: number }` | `POST /v2/embeddings` (`embeddinggemma-2`) + local cosine |
| `/api/sarvam/prism-gate` | `POST` | `{ extractedDoc, voiceIntent, discrepancyFlags, matchedRules }` | `{ verdict: "AUTO_READY" \| "CLARIFY_REQUIRED" \| "HUMAN_ESCALATION_HOLD", decisions: PrismDecision[], missingFields: string[], latencyMs: number }` | `POST /v2/systemone` (`sarvam-prism`) |
| `/api/sarvam/execute` | `POST` | `{ caseRecord, matchedRules, clarifications? }` | `{ packet: ExecutionPacket, latencyMs: number }` | `POST /v2/chat/completions` (`sarvam-105b`) |
| `/api/sarvam/audit` | `POST` | `{ extractedDoc, matchedRules, packet }` | `{ passed: boolean, modelUsed: string, checks: AuditCheck[], latencyMs: number }` | `POST /v2/chat/completions` (`deepseekv4.1-flash-1017`, fallback `glm5.3-flash`) |
| `/api/sarvam/localize` | `POST` | `{ sourceText: string, targetLanguage: IndicLangCode }` | `{ translatedText: string, targetLanguage: IndicLangCode, latencyMs: number }` | `POST /translate` (`mayura:v1` / `sarvam-translate:v1`) |
| `/api/sarvam/tts` | `POST` | `{ nativeText: string, languageCode: IndicLangCode, speaker?: string }` | `{ audioBase64: string, mimeType: "audio/mpeg", latencyMs: number }` | `POST /text-to-speech` (`bulbul:v4-flash`, `mp3`, `22050`) |
| `/api/sarvam/evals` | `POST` | `{ mode: "deterministic" \| "languages" }` | `{ summary: EvalSummary, results: EvalCaseResult[] }` | Local harness + live 10-lang smoke verification |

### State & Persistence Schema

Client storage uses IndexedDB (via lightweight typed wrapper in `src/lib/storage/case-store.ts`, falling back to `localStorage` if IndexedDB is blocked) storing `NiptaaraCaseRecord`:

```typescript
export type IndicLangCode =
  | "hi-IN" | "mr-IN" | "ta-IN" | "te-IN" | "kn-IN"
  | "ml-IN" | "bn-IN" | "gu-IN" | "pa-IN" | "od-IN" | "en-IN";

export type RoutingVerdict =
  | "AUTO_READY"
  | "CLARIFY_REQUIRED"
  | "HUMAN_ESCALATION_HOLD";

export interface ExtractedDoc {
  providerName: string | null;
  documentType: "telecom_bill" | "utility_bill" | "bank_statement" | "insurance_claim" | "notice" | "other";
  accountOrPolicyId: string | null;
  invoiceOrRefNo: string | null;
  billedAmountInr: number | null;
  dueDateIso: string | null;
  billingPeriod: string | null;
  escalationEmails: string[];
  lineItems: Array<{ description: string; amountInr: number }>;
  rawProvenancePages: number[];
}

export interface DiscrepancyFlag {
  code: "AMOUNT_MISMATCH" | "MISSING_ACCOUNT_ID" | "MISSING_INVOICE_NO" | "DATE_CONFLICT";
  severity: "warning" | "blocking";
  field: string;
  voiceValue: string | null;
  documentValue: string | null;
  explanation: string;
}

export interface NiptaaraCaseRecord {
  id: string; // UUID v4, primary key
  createdAtIso: string; // Indexed descending
  updatedAtIso: string;
  languageCode: IndicLangCode;
  status: "intake" | "gated" | "packet_ready" | "exported";
  sourceFileName: string;
  extractedDoc: ExtractedDoc | null;
  voiceTranscript: string;
  discrepancyFlags: DiscrepancyFlag[];
  matchedRules: Array<{
    ruleId: string;
    authority: "TRAI" | "RBI" | "IRDAI" | "CPA_2019";
    title: string;
    clauseText: string;
    similarityScore: number;
  }>;
  prismResult: {
    verdict: RoutingVerdict;
    evidenceCompleteProb: number;
    executionRiskScore: number;
    escalationTier: string;
    readyForDispatchProb: number;
  } | null;
  executionPacket: {
    emailSubject: string;
    recipientGuidance: string;
    emailBody: string;
    portalFields: Array<{ label: string; value: string }>;
    escalationSchedule: Array<{ dayOffset: number; action: string; authority: string }>;
  } | null;
  auditResult: {
    passed: boolean;
    modelUsed: string;
    checks: Array<{ claim: string; verified: boolean; sourceRef: string }>;
  } | null;
  nativeBriefing: {
    languageCode: IndicLangCode;
    text: string;
    audioBase64: string | null;
  } | null;
  telemetryMs: Record<string, number>;
}
```

Static build-time vector store (`data/rules_vectors.json`):
- Schema: `Array<{ ruleId: string; authority: "TRAI" | "RBI" | "IRDAI" | "CPA_2019"; title: string; clauseText: string; requiredFields: string[]; embedding: number[] }>`.
- Generated once via `npx tsx scripts/build-rule-vectors.ts` using `embeddinggemma-2` (768 floats per rule) so runtime retrieval costs only 1 query embedding call and executes cosine similarity in under 5 ms.

---

## 4. Real-Data & Empty-State Policy

1. **Zero Hardcoded Mock Results:** Every API route executes live requests against `https://api.sarvam.ai` using `process.env.SARVAM_API_KEY`. No fake delays, no hardcoded AI responses, no fabricated metrics.
2. **Real Sample Test Files:** Provide 3 authentic, redacted Indian dispute PDFs in `public/samples/` (`sample-telecom-bill.pdf`, `sample-insurance-query.pdf`, `sample-bank-dispute.pdf`) labeled explicitly as **Test Documents** so first-time users can load a real binary file into the live `Document AI` pipeline in 1 click without hunting for a personal bill.
3. **Empty States:**
   - `/workspace` initial load: Renders a direct drag-and-drop file input zone, voice recorder button, and test document loader. Right-hand inspection column displays a clean empty-state prompt instructing the user to upload a document or record a complaint.
   - `/cases` when no cases exist in IndexedDB: Displays an empty table state with a direct button (`Start New Case`) routing to `/workspace`. Zero placeholder rows.
   - `/evals` before first run: Displays the 30-case benchmark specification and a `Run Live Evaluation` action button. Zero pre-populated fake benchmark percentages.
4. **Loading & Error States:**
   - Async Document AI extraction displays explicit step progress (`Uploading document -> Running Sarvam Vision Extract -> Parsing structured fields`) with skeleton rows matching final table geometry.
   - Rate limit (`429`) renders an inline countdown retry notice; credit exhaustion (`402`) renders a clear, non-retrying diagnostic banner naming the exact error code.

---

## 5. Frontend Screen Inventory & Interaction Map

| Route | Purpose | Primary Layout Structure | Interactive States |
| :--- | :--- | :--- | :--- |
| `/` | Product entry landing page | Exact single-viewport (`100dvh`, `overflow: hidden`) full-bleed dark video composition: top header bar (logo + nav pill + Launch App), centered hero block (capability ring row + 2-line display headline + subhead + CTA), bottom 4-metric footer. | `idle` (video autoplay, IntersectionObserver count-up), `mobile-menu-open` (sheet drawer <= 720px), `reduced-motion` (static final state). |
| `/workspace` | Primary case execution workbench | Light-mode 2-column asymmetric split (Desktop: `420px` left intake/controls rail + fluid right pipeline canvas; Mobile: single-column stacked tabs). Sticky translucent top header with global 10-language switcher. | `empty` (upload/record prompt), `extracting` (Document AI polling), `recording` (28s countdown + waveform meter), `gating` (Prism scoring), `clarify_hold` (inline missing-field form), `generating` (105B + Auditor running), `ready` (exports + Bulbul audio player), `error` (typed HTTP error recovery). |
| `/cases` | Local saved case ledger | Single-column max-width `1200px` container: filter bar (by verdict/authority) + dense high-contrast ledger table (`tabular-nums`) + slide-over detail drawer to re-open or re-export any saved case. | `empty`, `populated`, `filtered-empty`, `drawer-open`. |
| `/evals` | Reproducible benchmark runner | Top summary metric strip (4 KPI tiles populated only after run) + 2-tab view: (1) 30-Case Stratified Benchmark Matrix, (2) 10-Language Script & Audio Health Grid. | `idle` (unrun), `running` (live per-case progress bar), `completed` (exportable JSON report), `error`. |

---

## 6. Acceptance Criteria & Verification Commands

Every milestone is incomplete until all commands below exit with status code `0`:

```bash
# 1. Type safety & strict TypeScript check (zero errors, zero implicit any)
npx tsc --noEmit

# 2. ESLint & formatting verification
npm run lint

# 3. Build static rule vectors from official Sarvam embeddinggemma-2 endpoint
npx tsx scripts/build-rule-vectors.ts

# 4. Production Next.js build verification
npm run build

# 5. Live 10-language Mayura + Bulbul smoke test (verifies HTTP 200, native script, valid MP3 bytes)
npx tsx evals/check-languages.ts

# 6. Deterministic 30-case benchmark verification (F1 >= 0.95, Tier C False-Auto-Send = 0.0%)
npx tsx evals/run-evals.ts

# 7. Headless viewport & console check (desktop 1440x900 and mobile 390x844 across /, /workspace, /cases, /evals)
npx playwright test tests/smoke.spec.ts
```