<div align="center">
  <img src="public/assets/logo.webp" alt="Niptaara" width="84" height="84" />
  <h1>Niptaara — Less “Later.” More “Done.”</h1>
  <p>
    <strong>An India-first voice, document, and action workspace built to end procrastination — safely.</strong>
  </p>
  <p>
    Speak naturally in 10 Indian languages or English, talk live with Niptaara Voice AI, split a tangled backlog into clear next steps, draft exact rupee quotations, challenge unfair bills with statutory backing, rehearse difficult conversations, and share individual responsibilities privately.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-15-0F172A?style=flat-square&logo=nextdotjs" alt="Next.js 15" />
    <img src="https://img.shields.io/badge/Sarvam_AI-11_Live_Engines-1D4ED8?style=flat-square" alt="11 Live Sarvam Engines" />
    <img src="https://img.shields.io/badge/Indian_Languages-10_%2B_English-059669?style=flat-square" alt="10 Indian Languages + English" />
    <img src="https://img.shields.io/badge/Field_Fidelity_F1-99.28%25-6D28D9?style=flat-square" alt="Field Fidelity F1 99.28%" />
    <img src="https://img.shields.io/badge/Tier_C_False_Auto--Send-0.00%25-047857?style=flat-square" alt="0% Tier C False Auto-Send" />
    <img src="https://img.shields.io/badge/E2E_Tests-31%2F31_Passing-0D9488?style=flat-square" alt="31/31 E2E Passing" />
  </p>
</div>

---

## Why Niptaara Exists

Most people don't procrastinate because they forget what needs doing. They stall because every avoided task carries real-world friction:

- **Tangled backlogs**: One messy thought holds five completely different jobs — a presentation due tomorrow, a client quotation to calculate, a broadband overcharge to dispute, an internship to apply for, and an appointment to book.
- **Reckless automation**: Generic chatbots hallucinate GST rates, fabricate recipient email addresses, confuse a disputed charge (`₹2,644.07`) with the bill total (`₹4,299`), or pretend an email was sent when it wasn't.
- **All-or-nothing privacy**: Speaking a personal voice dump shouldn't expose your private errands just because you want to delegate one meeting agenda to a teammate or family member.

**Niptaara turns avoided work into reviewed, verifiable progress — without ever sending anything behind your back.**

---

## Live Capabilities & Differentiators

### 1. Continuous Hands-Free Live Voice AI
- **Start Live Call** opens a real-time duplex voice session right inside the workspace — no clicking record-and-send on every sentence.
- Uses **Web Audio RMS Voice Activity Detection (VAD)** to detect when you start and finish speaking automatically, supports **instant barge-in interruption** if you talk over Niptaara, and loops continuously back into listening after every spoken response.
- Powered by **Saaras v4** (code-mixed Indic speech recognition) → **`sarvam-105b-conversations`** (low-latency conversational intelligence) → **Bulbul v4 Flash** (natural Indian voice synthesis), with one-click conversion from conversation to structured tasks.

### 2. Three Ways to Work (Switch Anytime Without Losing Context)
| Mode | Built For | What Niptaara Does |
| --- | --- | --- |
| **Do it for me** | Quotations, bill disputes, structured emails | Calculates exact integer-paise totals, verifies bill facts against TRAI/RBI/IRDAI rules, and prepares reviewed drafts with zero auto-send. |
| **Do it with me** | Tough calls, interviews, client pushback | Runs live voice or 3-turn rehearsals, quotes your exact words to suggest one sharp improvement (zero accent/personality judgment), and saves your opening line. |
| **Help me start** | Blank-page paralysis & stalled assignments | Generates an editable 5-slide outline, one tiny concrete first step, a persistent timestamp-backed 5-minute start timer (that never auto-completes the task), and Markdown export. |

### 3. Six Production Workflows
1. **Multilingual Backlog Split (`/assistant`)** — Splits code-mixed Hinglish or English voice/text captures into individual tasks with exact Unicode source highlighting, assigning due dates **only** when explicitly stated, with merge, split, duplicate warning, and undo.
2. **Guided Assignment Starter (`/tasks/[id]`)** — Editable 5-slide outline, first 5-minute action, pause/resume wall-clock timer, persistent learner notes, and `.md` export.
3. **Exact Integer-Paise Client Quotations (`/tasks/[id]`)** — Arithmetic in integer paise (`3 × ₹1,250 − ₹250 = ₹3,500`; updating quantity to `4` recalculates `₹4,750` and automatically invalidates prior approval). Blocks finalizing unspecified tax as zero without explicit user confirmation. Includes printable HTML/PDF and honest `mailto:` handoff.
4. **Bill Investigation & Reply Tracker (`/tasks/[id]`)** — Suspected UPI/OTP/card fraud immediately triggers the **National Cybercrime Helpline (1930 / cybercrime.gov.in)** fast-path before AI work. Sentence-scoped amount-role diff verification (`9/9` counterexamples, `30/30` deterministic suite) blocks export on conflicts, parses provider ticket acknowledgements (`DEMO-8421` + promised response date), and exports stable-UID `.ics` calendar reminders.
5. **Difficult Conversation Rehearsal & Content Studio (`/tasks/[id]`)** — 3-turn voice/text practice with word-referenced coaching, Bulbul v4 audio playback, live **Sarvam Dubbing** (`<= 15s`, `<= 4 MB` consented clips), and downloadable `.srt` captions.
6. **Private-by-Default Collaborative Spaces (`/spaces`, `/invite/[token]`)** — Four Space types (**Personal**, **Family**, **Study**, **Work**). Captures always start private in Personal; sharing copies only chosen fields into a sanitised task, generates a 48-hour single-use invite link, returns neutral `404` responses to outsiders, and revokes access immediately upon member removal.

---

## System Architecture

```mermaid
flowchart TB
  subgraph Client["Browser Client (Next.js App Router)"]
    Hero["Landing Page (/)\nHero Geometry & Video"]
    Shell["White Liquid Glass Workspace\n(/workspace, /assistant, /cases, /tasks, /spaces, /library, /follow-ups, /activity, /settings, /evals)"]
    LiveVoice["Hands-Free Live Voice AI\nWeb Audio VAD + Barge-In + Fast 16 kHz WAV"]
    GuestDB["Guest Mode\nEphemeral Memory / Opt-In IndexedDB"]
  end

  subgraph Server["Next.js Server API Gateway (Server-Only SARVAM_API_KEY)"]
    VoiceAPI["/api/v2/voice-agent/turn\nSaaras v4 -> sarvam-105b-conversations -> Bulbul v4"]
    TaskAPI["/api/v2/{tasks,spaces,invites,assignments,reminders,activity,me}\nHttpOnly Cookie Auth · RBAC · Optimistic Revision Concurrency"]
    SarvamAPI["/api/sarvam/{stt,tts,dictate,localize,doc,retrieve,prism-gate,execute,audit}\nRate Limits · 4 MB Upload Guards · Retries"]
    CoworkAPI["/api/v2/cowork/draft & /api/v2/dubbing\nScheduled Follow-Up Drafts & Consented Clip Dubbing"]
  end

  subgraph Sarvam["Sarvam AI Cloud (11 Active Engines)"]
    S1["Sarvam 105B & 105B-Conversations"]
    S2["Token Factory (embeddinggemma-2 + Audit)"]
    S3["Sarvam Prism (SystemOne Risk Gate)"]
    S4["Saaras v4 STT · Sarvam Dictate"]
    S5["Bulbul v4 Flash TTS · Mayura Translate"]
    S6["Sarvam Document AI · Sarvam Dubbing"]
  end

  Shell --> LiveVoice --> VoiceAPI --> Sarvam
  Shell --> TaskAPI
  Shell --> SarvamAPI --> Sarvam
  Shell --> CoworkAPI --> Sarvam
  Shell --> GuestDB
```

---

## Complete Sarvam AI Engine Matrix (11 / 11 Active)

| ID | Engine | Server Route / Module | User-Facing Capability |
| --- | --- | --- | --- |
| **S01** | **Sarvam 105B** | `src/app/api/v2/captures/interpret/route.ts`, `src/app/api/sarvam/execute/route.ts` | Multilingual backlog splitting with Unicode spans & structured grievance/task drafting |
| **S02** | **Token Factory** | `src/app/api/sarvam/retrieve/route.ts`, `src/app/api/sarvam/audit/route.ts` | 768-dim `embeddinggemma-2` statutory retrieval (TRAI/RBI/IRDAI/CPA) & factual claim audit |
| **S03** | **Sarvam Prism** | `src/app/api/sarvam/prism-gate/route.ts` | Typed `noul` / `choice` / `score` ambiguity & risk gates (`POST /v2/systemone`) |
| **S04** | **Saaras v4 STT** | `src/app/api/sarvam/stt/route.ts`, `src/lib/audio/wav-encoder.ts` | Silence-trimmed 16 kHz mono WAV code-mixed Indic speech recognition (`<= 4.0 MB`) |
| **S05** | **Bulbul v4 Flash TTS** | `src/app/api/sarvam/tts/route.ts`, `src/components/v2/VoiceCaptureBar.tsx` | Natural spoken audio summaries & live voice replies across 10 Indian languages + English |
| **S06** | **Sarvam Dictate** | `src/app/api/sarvam/dictate/route.ts` | Long voice note cleanup & audio file transcription (`<= 4.0 MB`) |
| **S07** | **Mayura Translate** | `src/app/api/sarvam/localize/route.ts`, `src/lib/i18n/messages.ts` | 10-language Indian script localization with numeric/ID fidelity verification |
| **S08** | **Sarvam Document AI** | `src/app/api/sarvam/doc/start/route.ts`, `status/route.ts` | PDF/PNG/JPEG bill & claim extraction with line items and page provenance |
| **S09** | **Conversational Voice AI** | `src/app/api/v2/voice-agent/turn/route.ts`, `src/components/v2/VoiceAiStudio.tsx` | Continuous hands-free live duplex voice conversation (`sarvam-105b-conversations` + VAD + barge-in) |
| **S10** | **Sarvam Dubbing** | `src/app/api/v2/dubbing/route.ts`, `src/components/v2/skills/RehearsalWorkbench.tsx` | Consented `<= 15s` clip dubbing (Odia `or-IN` mapped) + editable `.srt` captions |
| **S11** | **Sarvam Cowork Follow-Ups** | `src/app/api/v2/cowork/draft/route.ts`, `src/app/api/v2/reminders/route.ts` | Multilingual draft-only follow-up check-in preparation & stable-UID `.ics` export |

---

## Verified Quality & Benchmark Results

All metrics are reproducible locally via automated suites and published read-only on `/evals`:

- **Deterministic Grievance & Contradiction Suite**: **30 / 30 PASS** — `99.28%` Field Fidelity F1 · `100.00%` Verdict Accuracy · `0.00%` Tier C False-Auto-Send · `100.00%` Contradiction Catch Rate.
- **Bill Amount-Role Counterexamples**: **9 / 9 PASS** (`0 of 9 need review` across Devanagari numerals, ₹1 discrepancies, prior-month totals, and disputed subsets).
- **10 Indian Languages Live Smoke Snapshot**: **10 / 10 PASS** (`hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `pa-IN`, `od-IN`) verified for native script validity + valid MP3 audio bytes.
- **End-to-End Playwright Suite**: **31 / 31 PASS** covering 7 landing viewport widths (`320px`–`1920px`), 9 app routes on desktop & mobile (zero console/page errors, zero horizontal overflow), all 6 guided workflows, optimistic revision invalidation, and 3-session Space isolation/revocation.

---

## Local Development

### Prerequisites
- Node.js 20+
- A server-side Sarvam AI API key (`SARVAM_API_KEY`)

### Setup
```bash
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara
npm install
cp .env.example .env.local
```

Add your server-only key inside `.env.local` (never expose it via `NEXT_PUBLIC_*`):
```env
SARVAM_API_KEY=your_sarvam_api_key_here
```

Start the development server:
```bash
npm run dev
```

Visit:
- `http://localhost:3000` — Landing Page
- `http://localhost:3000/workspace` — Today Workspace & Live Voice AI
- `http://localhost:3000/evals` — Public Read-Only Benchmarks & Sarvam Engine Ledger

---

## One-Click Vercel Deployment

Niptaara is configured out of the box for Vercel Serverless deployment:
- `export const maxDuration = 60` on all Sarvam AI and workflow API handlers.
- Strict `4.0 MB` upload guards on audio, PDF, and media routes matching Vercel Serverless body limits.
- `outputFileTracingIncludes` in `next.config.ts` bundles `./data/**/*` and `./evals/**/*` cleanly into Serverless Functions so runtime dataset reads never fail with `ENOENT`.
- Self-hosted variable fonts (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`) eliminate Google Fonts build flakiness.

To deploy on Vercel:
1. Import `dhruvtalnewar01/niptaara` in Vercel.
2. Add `SARVAM_API_KEY` under **Project Settings → Environment Variables**.
3. Click **Deploy** — zero extra build configuration needed.

---

## Verification Commands

```bash
npm run typecheck          # TypeScript strict check
npm run lint               # ESLint (0 warnings, 0 errors)
npm run eval:all           # 30-case deterministic grievance & contradiction suite
npm run build              # Production Next.js build
npm run test:e2e           # 31 Playwright tests (smoke + all 6 end-to-end workflows)
```

---

## Security & Privacy Commitments

- **Server-Only Secrets**: `SARVAM_API_KEY` is read exclusively in Node.js route handlers and never serialized into client bundles, logs, or snapshots.
- **No Silent Sending**: Every external handoff (`mailto:`, download, copy, Cowork draft) clearly states `"Draft ready. Nothing has been sent."` until you explicitly confirm.
- **Private-by-Default Guest Mode**: Guest captures stay in memory unless you opt into `"Keep on this device"`, and signing in never merges guest items without your explicit per-item selection.
- **Neutral Authorization Boundaries**: Unauthorized Space or Task URLs return identical neutral `404` responses without leaking existence.
