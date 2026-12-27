# Niptaara Release Verification Report

## Day 3 release checks

The public site reported PostgreSQL storage after deployment of `18adb6a`. A test account created a study space, signed out, signed in again and retrieved the same space. A separate three-browser test covered selective sharing, invite acceptance, outsider isolation and removal. It passed on retry after an initial navigation timeout.

The hosted voice test used generated audio in a browser with a virtual microphone. The recorded reply asked who the client was. An independent transcription matched the reply. This checks the audio path without measuring physical microphone echo or noisy rooms.

A single authorized Content Studio job exported Hindi audio and subtitles. A transcription rendered “quote” as “code”, so check the wording before publishing a translation. The export check measures delivery, not language quality.

In the live browser run, eight of nine checks passed on the first attempt. The study flow stalled with the sort button disabled and passed in a fresh browser. The bill example triggered clarification after retrieval and Prism. The app kept copy disabled. Separate provider tests exercised drafting and audit. Follow-ups remain on demand.

The initial engineering checks below began at `27e3266`. Their timings are individual observations. The later patch limits relational writes to changed records and retries failed startup scripts without refreshing over typed input. The runtime state still uses a single locked row for writes. Benchmark contention before expanding to high concurrent traffic.

## 1. Executive Summary of Engineering Fixes

1. **Cold-start input loss and disabled `Sort my tasks` button**:
   - Separated one-time `sessionStorage` draft restoration from `refreshAll()` in `src/components/v2/V2WorkspaceProvider.tsx`, scoped draft keys by active user/guest identity, cleared drafts on sign-out, and added 8s `AbortController` timeouts plus monotonic request sequencing.
   - Added mount-time DOM value rescue, Indic IME composition guards, and rapid double-click locking in `src/components/v2/TaskComposer.tsx`.
   - Added request cancellation and monotonic sequence guards in `src/app/(app)/assistant/page.tsx`.
   - Verified with **20 consecutive clean-context cold-start browser trials** (10 mobile `390x844` + 10 desktop `1440x900`, including simulated 503 capabilities and delayed session responses): **20/20 PASS**.
2. **Reliable live `sarvam-105b` task split refinement**:
   - Diagnosed silent fallback to `deterministic_local`: base `sarvam-105b` defaulted to reasoning mode and returned `message.content = null`.
   - Added `src/lib/tasks/live-interpret.ts` calling base `sarvam-105b` with `reasoning_effort: null`, consuming final `message.content` only (never `reasoning_content`), enforcing verbatim code-point span grounding, emitting explicit `providerDiagnostics.reasonCode`, deduplicating identical repeat requests (90s TTL), and releasing quota on every non-live/error path.
   - Verified with 6 unit failure-mode tests (**6/6 PASS**) and 3 live `sarvam-105b` runs across Hinglish, English self-correction, and Hindi (**3/3 `live_ok`**, 1,480ms total).
3. **Connected Retrieve, Prism, Execute, and Audit directly to the bill dispute journey**:
   - Built unified server orchestration in `src/lib/sarvam/bill-verification-service.ts` and `POST /api/v2/bills/verify`, wired nonvisually to the existing `Verify facts & update draft` button in `src/components/v2/skills/BillWorkbench.tsx`.
   - Enforced deterministic local hard blocks before and after `sarvam-prism`, PII-minimized retrieval queries (`embeddinggemma-2`), grounded `sarvam-105b` drafting, independent `deepseekv4.1-flash-1017` auditing, and deterministic numerical/reference auditing (including exact undisputed remainder math while rejecting invented amounts).
   - Verified with 6 unit tests (**6/6 PASS**) and live 4-stage execution on an unseen synthetic ACT Fibernet bill (clean audit passed; injected unsupported Rs. 9,999 claim rejected).
4. **Durable PostgreSQL storage adapter and production session secret enforcement**:
   - Added additive migration `db/migrations/002_niptaara_durable_runtime.sql`, transactional PostgreSQL adapter `src/lib/server/postgres-store.ts` (row-locked `SELECT ... FOR UPDATE` compare-and-set transactions + normalized relational sync), idempotent migration runner `scripts/migrate-postgres.mjs`, and backup/dry-run/restore tool `scripts/backup-restore-postgres.mjs`.
   - Hardened `src/lib/server/auth.ts` to refuse missing or fallback session secrets in deployed Vercel environments (`500 SESSION_SECRET_MISSING`), scrub DSNs/tokens from error messages, and emit `Cache-Control: no-store, private` on session and profile responses.
   - Zero silent fallback to `/tmp` when `NIPTAARA_DURABLE_STORE_ENABLED=true`: outages fail closed with `503 STORAGE_UNAVAILABLE` and recover intact.
   - Verified with **9/9 PASS** against an isolated PostgreSQL 16 wire-protocol server (`tests/postgres-durability.test.ts`). Vercel now uses managed PostgreSQL in production.
5. **Voice Agents console hygiene, Content Studio Dubbing guardrails, and Managed Follow-ups post-stream recheck**:
   - Suppressed `@sarvam/voice-agents-sdk` browser console printing of signed `wss://` URLs during `agent.start()` / `waitForConnect()` and added `pagehide` microphone track cleanup in `src/components/v2/VoiceAiStudio.tsx`.
   - Added in-flight request coalescing and post-stream authorization/closure re-verification in `src/app/api/v2/cowork/draft/route.ts` so tasks closed or edited mid-stream return `SKIP` / `409` instead of caching stale drafts.
   - Added upload/SRT timeouts in `src/app/api/v2/dubbing/route.ts` and verified 8/8 dubbing guardrails (`tests/content-studio-dubbing.test.ts`), including Odia `od-IN -> or-IN` mapping, consent enforcement, <= 15s / <= 4 MB limits, and paid opt-out behavior.
6. **Truthful 11-product runtime ledger and dynamic quote discount recalculation**:
   - Refactored `src/lib/sarvam/ledger.ts` so `SARVAM_API_KEY` presence or saved eval snapshots are never equated with `live_verified`; only real runtime executions record `live_verified`.
   - Added dynamic `percent` and `per_unit` discount recalculation on quantity edits in `src/lib/tasks/quote-engine.ts` and `src/components/v2/skills/QuoteWorkbench.tsx`.

## 2. Eleven Sarvam AI Products Verification Table

These checks combine the gated provider script, a separate hosted voice session, one production dubbing job and offline tests. The script alone skips paid exports. The table records integration evidence, not leaderboard credit.

| ID | Sarvam Product | Primary App Path | Status | Observed Evidence (Sanitized) |
| :--- | :--- | :--- | :--- | :--- |
| S01 | Sarvam 105B | `POST /api/v2/captures/interpret`, `POST /api/v2/bills/verify` | **PASS** | 3/3 live `sarvam-105b` (`reasoning_effort=null`) splits returned `live_ok` in 1,480ms across Hinglish, English self-correction, and Hindi; 6/6 offline failure-mode tests passed. |
| S02 | Token Factory (Retrieve + Audit) | `POST /api/v2/bills/verify`, `/api/sarvam/retrieve`, `/api/sarvam/audit` | **PASS** | Live `embeddinggemma-2` retrieved 3 TRAI rules (top `TRAI-VAS-DOUBLE-CONSENT-2013`); live `deepseekv4.1-flash-1017` verified clean draft (`passed=true`) and rejected injected unsupported Rs. 9,999 claim (`passed=false`). |
| S03 | Sarvam Prism | `POST /api/v2/bills/verify`, `/api/sarvam/prism-gate` | **PASS** | Live `sarvam-prism` returned 4 typed decisions (`noul`, `score`, `choice`, `noul`) and `AUTO_READY` on complete unseen ACT Fibernet bill; 30/30 routing eval cases passed (0.0% Tier C false-auto-send). |
| S04 | Saaras v4 STT | `POST /api/sarvam/stt` | **PASS** | Live `saaras:v4` transcribed synthetic 16 kHz WAV (279ms) preserving Indian names and rupee figure (`"मीरा को quotation भेजना है for four posters at ₹1200 each. Call Ravi tomorrow."`). |
| S05 | Bulbul v4 Flash TTS | `POST /api/sarvam/tts` | **PASS** | Live `bulbul:v4-flash` (`ishita_en_customer`) generated valid 189,484-byte 16 kHz RIFF WAV audio in 845ms. |
| S06 | Sarvam Dictate | `POST /api/sarvam/dictate` | **PASS** | Live `dictate-v1-2026-11-05` cleaned synthetic WAV in 634ms to `"Meera को quotation भेजना है for 4 posters at ₹1,200 each. Call Ravi tomorrow."`. |
| S07 | Mayura Translate | `POST /api/sarvam/localize` | **PASS** | Live `mayura:v1` translated invoice summary across Hindi, Tamil, and Bengali (2,543ms total) with 3/3 numeric preservation (`2,849`). |
| S08 | Sarvam Document AI | `POST /api/sarvam/doc/start`, `GET /api/sarvam/doc/status` | **PASS** | Live Document AI processed an unseen synthetic ACT Fibernet PDF end-to-end in 3,000ms (`job_state=Completed`). |
| S09 | Voice Agents | `GET /api/v2/voice-agent/broker/[[...path]]`, `VoiceAiStudio.tsx` | **PASS** | Committed Voice Agent v1 returned signed `wss://` session and `reference_id` in 275ms (URL redacted); SDK console URL printing suppressed. Physical microphone hardware remains unverified in headless CI (`NOT RUN` on physical mic). |
| S10 | Content Studio Dubbing | `POST /api/v2/dubbing`, `GET /api/v2/dubbing` | **PASS** | One 4.86-second generated recording returned completed audio and SRT exports. The request uses the Ishita preset with cloning disabled. Eight offline checks cover consent, input limits and fallback behavior. |
| S11 | Managed Follow-up Agent | `POST /api/v2/cowork/draft` | **PASS** | Deployed Managed Agent generated a 243-char open draft and returned exact `SKIP` on a closed task (5,445ms total). Post-stream state recheck and concurrent request coalescing verified. Automated unattended due-time schedules remain disabled (`NIPTAARA_SCHEDULES_ENABLED=false`) by design. |

## 3. Automated Test Suite Summary

| Suite | Command | Result |
| :--- | :--- | :--- |
| Lint | `npm run lint` | PASS (0 warnings, 0 errors) |
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Hero Lock Checksums | `node scripts/verify-hero-lock.mjs` | PASS (4/4 files match baseline `27e3266`) |
| Domain Accuracy | `node --import tsx tests/domain-accuracy.test.ts` | PASS (13/13) |
| Bill Amounts | `node --import tsx evals/bill-amounts.test.ts` | PASS (9/9) |
| Live 105B Interpret Failure Modes | `node --import tsx tests/live-interpret.test.ts` | PASS (6/6) |
| Bill Verification Pipeline | `node --import tsx tests/bill-verification.test.ts` | PASS (6/6) |
| Content Studio Dubbing Guardrails | `node --import tsx tests/content-studio-dubbing.test.ts` | PASS (8/8) |
| Multilingual (10 Indic + EN) & Dynamic Quotes | `node --import tsx tests/multilingual-accuracy.test.ts` | PASS (16/16) |
| PostgreSQL 16 Durability & Auth Hardening | `node --import tsx tests/postgres-durability.test.ts` | PASS (9/9) |
| Deterministic 30-Case Routing Evals | `npm run eval:all` | PASS (30/30, 99.28% F1, 100% Verdict, 0.0% Tier C false-auto-send) |
| Production Build | `npm run build` | PASS |
| Playwright E2E (Smoke + J1-J6 + 20 Cold-Start Trials) | `npm run test:e2e` | PASS (36/36, including early typing and a failed script download) |
| 40-Screen Visual & DOM Parity (4 viewports x 10 routes) | Before vs After baseline comparison | PASS (40/40, 0 mismatches, 0 overflow, 0 console errors) |

## 4. Strict Frontend Preservation Audit

The original parity check covered the existing design. Subsequent startup handling adds a nonvisual script to the app layout. The following `.tsx` files received strictly nonvisual event, state, or API logic wiring only, verified by 40/40 identical DOM signatures (title, headings, buttons, links, overflow):

- `src/components/v2/V2WorkspaceProvider.tsx`: one-time scoped draft restore, `AbortController` refresh timeout, monotonic sequencing.
- `src/components/v2/TaskComposer.tsx`: pre-hydration textarea rescue, Indic IME composition guard, submit lock.
- `src/app/(app)/assistant/page.tsx`: live split request cancellation and monotonic sequencing.
- `src/components/v2/skills/BillWorkbench.tsx`: connected existing `Verify facts & update draft` handler to `POST /api/v2/bills/verify`.
- `src/components/v2/VoiceAiStudio.tsx`: suppressed SDK signed-URL console logging and added `pagehide` track cleanup.
- `src/components/v2/skills/QuoteWorkbench.tsx`: switched discount mode to `fixed_order` on manual flat discount override.

## 5. PostgreSQL Provisioning, Migration, and Rollback Guide

To activate durable PostgreSQL storage in Vercel production:

1. Provision a managed PostgreSQL database (Neon, Supabase, or RDS) and copy the pooled connection string into `DATABASE_URL` in Vercel Environment Variables.
2. Generate a private 32+ character random string and set `NIPTAARA_SESSION_SECRET` in Vercel Environment Variables.
3. Set `NIPTAARA_DURABLE_STORE_ENABLED=true` in Vercel Environment Variables.
4. Production prebuild applies migrations under a database lock. Set `DATABASE_URL_UNPOOLED` for a direct connection to the same database when available. For a manual migration, use a shell with the target connection configured and run:
   ```sh
   node scripts/migrate-postgres.mjs
   ```
5. Backup and restore commands (dry-run supported):
   ```sh
   node scripts/backup-restore-postgres.mjs backup ./backup.json
   node scripts/backup-restore-postgres.mjs restore ./backup.json --dry-run
   node scripts/backup-restore-postgres.mjs restore ./backup.json
   ```
6. **Rollback**: All schema additions in `002_niptaara_durable_runtime.sql` are strictly additive. To roll back app code without data loss, redeploy the previous release commit while preserving the PostgreSQL tables.

## 6. 60-Second Reviewer Walkthrough

1. Open `https://niptaara.vercel.app/workspace` in a fresh browser window and immediately type:
   `Kal presentation deni hai. Mira ko quotation bhejna hai for 3 posters at ₹1,250 each with ₹250 off the whole order.`
2. Click **Sort my tasks**: verify two separated tasks with the deadline attached only to the presentation, and optionally run **Refine split** (`sarvam-105b`).
3. Save and open Mira's quotation: verify a ₹3,750 subtotal and **₹3,500** after the whole-order discount, change quantity from `3` to `4` to observe **₹4,750**, and verify tax confirmation is required before external handoff.
4. Open a bill dispute task, upload a sample PDF (`public/samples/sample-telecom-bill.pdf`), enter a conflicting total to confirm deterministic hard-block protection, then correct the total and run **Verify facts & update draft** to retrieve rules and check completeness. A clarification request stops the flow. Only an eligible claim proceeds to drafting and audit.
5. Visit **Follow-ups** (`/follow-ups`) to test draft-only preparation with zero auto-send, and confirm `/evals` redirects cleanly away from internal diagnostics.
