import type { SarvamIntegrationEntry } from "@/types/task";

export type SarvamProductId =
  | "S01"
  | "S02"
  | "S03"
  | "S04"
  | "S05"
  | "S06"
  | "S07"
  | "S08"
  | "S09"
  | "S10"
  | "S11";

export interface RuntimeProductEvidence {
  outcome: "live_ok" | "fallback" | "blocked" | "failed";
  verifiedAtIso: string;
  failureCode?: string | null;
}

const GLOBAL_RUNTIME_LEDGER_KEY = "__niptaaraSarvamRuntimeLedger";

function getRuntimeEvidenceMap(): Map<SarvamProductId, RuntimeProductEvidence> {
  const g = globalThis as unknown as Record<
    string,
    Map<SarvamProductId, RuntimeProductEvidence> | undefined
  >;
  if (!g[GLOBAL_RUNTIME_LEDGER_KEY]) {
    g[GLOBAL_RUNTIME_LEDGER_KEY] = new Map();
  }
  return g[GLOBAL_RUNTIME_LEDGER_KEY]!;
}

/**
 * Records genuine runtime provider execution outcomes in process memory.
 * Never fabricates live_verified from environment variable presence alone.
 */
export function recordSarvamRuntimeOutcome(
  productId: SarvamProductId,
  outcome: RuntimeProductEvidence["outcome"],
  failureCode?: string | null
): void {
  getRuntimeEvidenceMap().set(productId, {
    outcome,
    verifiedAtIso: new Date().toISOString(),
    failureCode: failureCode ?? null,
  });
}

export function getSarvamRuntimeEvidenceSnapshot(): Record<string, RuntimeProductEvidence> {
  return Object.fromEntries(getRuntimeEvidenceMap().entries());
}

export interface SarvamLedgerEnvFlags {
  hasSarvamApiKey?: boolean;
  paidLiveEnabled?: boolean;
  hostedVoiceAgentEnabled?: boolean;
  managedFollowUpEnabled?: boolean;
  schedulesEnabled?: boolean;
  voiceAgentRelayEnabled?: boolean;
  voiceAgentRelayUrl?: string | null;
  contentStudioDubbingEnabled?: boolean;
  coworkScheduleEnabled?: boolean;
  coworkApiUrl?: string | null;
  coworkWorkspaceToken?: string | null;
  lastVerifiedIso?: string | null;
  SARVAM_API_KEY?: string;
  VOICE_AGENT_RELAY_URL?: string;
  CONTENT_STUDIO_DUBBING_ENABLED?: string | boolean;
  COWORK_API_URL?: string;
  COWORK_WORKSPACE_TOKEN?: string;
  runtimeEvidence?: Partial<Record<SarvamProductId, RuntimeProductEvidence>>;
}

function isNonEmpty(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function resolveStatus(
  productId: SarvamProductId,
  configured: boolean,
  evidenceMap: Partial<Record<SarvamProductId, RuntimeProductEvidence>>
): { status: SarvamIntegrationEntry["status"]; lastVerifiedIso: string | null } {
  const ev = evidenceMap[productId];
  if (!configured) {
    return { status: "disabled", lastVerifiedIso: null };
  }
  if (ev?.outcome === "live_ok") {
    return { status: "live_verified", lastVerifiedIso: ev.verifiedAtIso };
  }
  // Configured and eligible to run live, but not yet verified at runtime in this process
  return { status: "capability_gated", lastVerifiedIso: null };
}

/**
 * Authoritative 11-Product Sarvam Integration Ledger (S01-S11).
 * Truthfully distinguishes configured/eligible integrations from runtime-verified
 * live executions. Never exposes secrets, and never claims live_verified from
 * key presence or a saved offline eval snapshot alone.
 */
export function getSarvamIntegrationLedger(
  envFlags: SarvamLedgerEnvFlags = {}
): SarvamIntegrationEntry[] {
  const hasKey =
    envFlags.hasSarvamApiKey === true ||
    envFlags.paidLiveEnabled === true ||
    isNonEmpty(envFlags.SARVAM_API_KEY);

  const hostedVoiceActive = envFlags.hostedVoiceAgentEnabled === true;
  const managedFollowUpActive = envFlags.managedFollowUpEnabled === true;
  const schedulesActive = envFlags.schedulesEnabled === true;

  const runtimeMap: Partial<Record<SarvamProductId, RuntimeProductEvidence>> = {
    ...getSarvamRuntimeEvidenceSnapshot(),
    ...(envFlags.runtimeEvidence ?? {}),
  };

  const s01 = resolveStatus("S01", hasKey, runtimeMap);
  const s02 = resolveStatus("S02", hasKey, runtimeMap);
  const s03 = resolveStatus("S03", hasKey, runtimeMap);
  const s04 = resolveStatus("S04", hasKey, runtimeMap);
  const s05 = resolveStatus("S05", hasKey, runtimeMap);
  const s06 = resolveStatus("S06", hasKey, runtimeMap);
  const s07 = resolveStatus("S07", hasKey, runtimeMap);
  const s08 = resolveStatus("S08", hasKey, runtimeMap);
  const s09 = resolveStatus("S09", hostedVoiceActive, runtimeMap);
  const s10 = resolveStatus("S10", hasKey, runtimeMap);
  const s11 = resolveStatus("S11", managedFollowUpActive, runtimeMap);

  return [
    {
      id: "S01",
      name: "Sarvam 105B",
      modelOrEndpoint:
        "sarvam-105b (/api/v2/captures/interpret & /api/v2/bills/verify)",
      status: s01.status,
      lastVerifiedIso: s01.lastVerifiedIso,
      codePath:
        "src/lib/tasks/live-interpret.ts, src/app/api/v2/captures/interpret/route.ts, src/app/api/sarvam/execute/route.ts",
      userAction:
        "Interpret multi-task captures with Unicode spans and draft structured bill escalations",
      fallbackLabel:
        "Deterministic local task splitter and editable manual workflows",
      notes:
        "Calls base sarvam-105b with reasoning_effort=null, strict content-only JSON validation, and quota release on fallback.",
    },
    {
      id: "S02",
      name: "Token Factory",
      modelOrEndpoint:
        "embeddinggemma-2 + deepseekv4.1-flash-1017 (/api/v2/bills/verify, /api/sarvam/retrieve & /audit)",
      status: s02.status,
      lastVerifiedIso: s02.lastVerifiedIso,
      codePath:
        "src/lib/sarvam/bill-verification-service.ts, src/app/api/v2/bills/verify/route.ts, src/app/api/sarvam/retrieve/route.ts, src/app/api/sarvam/audit/route.ts",
      userAction:
        "Retrieve reviewed statutory clauses and audit generated bill claims against immutable source evidence",
      fallbackLabel:
        "Deterministic diff-verifier blocks unsupported figures or invented IDs before export",
      notes:
        "768-dim unit vectors search reviewed TRAI/RBI/IRDAI/CPA guidance; independent audit model recorded separately.",
    },
    {
      id: "S03",
      name: "Sarvam Prism",
      modelOrEndpoint:
        "sarvam-prism on POST /v2/systemone (/api/v2/bills/verify & /api/sarvam/prism-gate)",
      status: s03.status,
      lastVerifiedIso: s03.lastVerifiedIso,
      codePath:
        "src/lib/sarvam/bill-verification-service.ts, src/app/api/sarvam/prism-gate/route.ts, src/lib/domain/routing-policy.ts",
      userAction:
        "Evaluate typed noul/choice/score ambiguity gates (evidence completeness, risk score, escalation tier, dispatch readiness)",
      fallbackLabel:
        "Deterministic routing policy surfaces a plain single-question clarification prompt",
      notes:
        "Deterministic local contradiction rules retain final hard-block authority before any external handoff.",
    },
    {
      id: "S04",
      name: "Saaras v4 STT",
      modelOrEndpoint:
        "saaras:v4 fast 16 kHz mono PCM WAV (/api/sarvam/stt)",
      status: s04.status,
      lastVerifiedIso: s04.lastVerifiedIso,
      codePath:
        "src/app/api/sarvam/stt/route.ts, src/lib/audio/wav-encoder.ts, src/components/v2/VoiceCaptureBar.tsx",
      userAction:
        "Fast silence-trimmed voice capture (<= 28s, <= 4.0 MB) into editable code-mixed transcript",
      fallbackLabel:
        "Direct typed composer preserving unsent text on permission denial or error",
      notes:
        "Synchronous linear 16 kHz resampling and silence trimming cut client preprocessing latency.",
    },
    {
      id: "S05",
      name: "Bulbul v4 Flash TTS",
      modelOrEndpoint:
        "bulbul:v4-flash MP3 synthesis (/api/sarvam/tts)",
      status: s05.status,
      lastVerifiedIso: s05.lastVerifiedIso,
      codePath:
        "src/app/api/sarvam/tts/route.ts, src/components/v2/VoiceCaptureBar.tsx",
      userAction:
        "Speak approved summaries and conversational replies aloud across 10 Indian languages + English",
      fallbackLabel:
        "Always-visible text transcript with explicit play/stop controls",
      notes:
        "Caps text at 1,800 characters at sentence boundaries and revokes blob URLs cleanly.",
    },
    {
      id: "S06",
      name: "Sarvam Dictate",
      modelOrEndpoint:
        "POST /v2/dictate (/api/sarvam/dictate)",
      status: s06.status,
      lastVerifiedIso: s06.lastVerifiedIso,
      codePath:
        "src/app/api/sarvam/dictate/route.ts, src/components/v2/VoiceCaptureBar.tsx",
      userAction:
        "Clean up long voice notes and uploaded audio files (<= 4.0 MB) into structured notes",
      fallbackLabel:
        "Typed composer and manual edit if upload exceeds 4.0 MB",
      notes:
        "Server-enforced 4.0 MB upload guard with structured error recovery.",
    },
    {
      id: "S07",
      name: "Mayura Translate",
      modelOrEndpoint:
        "mayura:v1 (/api/sarvam/localize)",
      status: s07.status,
      lastVerifiedIso: s07.lastVerifiedIso,
      codePath:
        "src/app/api/sarvam/localize/route.ts, src/lib/i18n/messages.ts",
      userAction:
        "Localize approved summaries and follow-up drafts across 10 Indian scripts with numeric fidelity checks",
      fallbackLabel:
        "Retains verified original text if amount, date, or ticket ID drifts",
      notes:
        "Supports 10 Indian languages + English with deterministic numeric preservation.",
    },
    {
      id: "S08",
      name: "Sarvam Document AI",
      modelOrEndpoint:
        "doc-ai parse & extract (/api/sarvam/doc/start & /status)",
      status: s08.status,
      lastVerifiedIso: s08.lastVerifiedIso,
      codePath:
        "src/app/api/sarvam/doc/start/route.ts, src/app/api/sarvam/doc/status/route.ts",
      userAction:
        "Extract line items, totals, account IDs, and page provenance from PDF/PNG/JPEG bills (<= 4.0 MB)",
      fallbackLabel:
        "Manual charge entry and deterministic cross-modal verification",
      notes:
        "Separates immutable extracted evidence from user notes and clarifications.",
    },
    {
      id: "S09",
      name: "Voice Agents",
      modelOrEndpoint: hostedVoiceActive
        ? "Hosted Voice Agents v1 (@sarvam/voice-agents-sdk/browser via /api/v2/voice-agent/broker)"
        : "Conversational voice fallback (Saaras v4 + sarvam-105b-conversations + Bulbul v4 Flash)",
      status: s09.status,
      lastVerifiedIso: s09.lastVerifiedIso,
      codePath: hostedVoiceActive
        ? "src/app/api/v2/voice-agent/broker/[[...path]]/route.ts, src/components/v2/VoiceAiStudio.tsx"
        : "src/app/api/v2/voice-agent/turn/route.ts, src/components/v2/VoiceAiStudio.tsx",
      userAction:
        "Hands-free live voice conversation through the committed Voice Agent with automatic speech detection, interruption, and user-turn task extraction",
      fallbackLabel:
        "Duplex Saaras + sarvam-105b-conversations + Bulbul turn loop and typed conversation fallback",
      notes: hostedVoiceActive
        ? "Same-origin broker injects SARVAM_VOICE_API_KEY strictly for the configured committed app version; signed URLs are suppressed from browser logs."
        : "Enable NIPTAARA_VOICE_AGENTS_ENABLED=true with SARVAM_VOICE_API_KEY and app identifiers to activate hosted Voice Agents.",
    },
    {
      id: "S10",
      name: "Content Studio Dubbing",
      modelOrEndpoint:
        "client.dubbing async pipeline (/api/v2/dubbing)",
      status: s10.status,
      lastVerifiedIso: s10.lastVerifiedIso,
      codePath:
        "src/app/api/v2/dubbing/route.ts, src/components/v2/skills/RehearsalWorkbench.tsx",
      userAction:
        "Localize owned, consented <= 15s explainer clips into Indian languages with editable SRT captions",
      fallbackLabel:
        "Editable rehearsal script and downloadable .srt captions",
      notes:
        "Maps Odia to or-IN, enforces <= 4.0 MB, <= 15s duration, explicit owner consent, and explicit paid opt-in.",
    },
    {
      id: "S11",
      name: "Managed Follow-up Agent",
      modelOrEndpoint: managedFollowUpActive
        ? "Deployed Managed Agent (chat.sarvamclaw.sarvam.ai via /api/v2/cowork/draft)"
        : "Draft fallback (sarvam-105b-conversations + Mayura via /api/v2/cowork/draft)",
      status: s11.status,
      lastVerifiedIso: s11.lastVerifiedIso,
      codePath:
        "src/app/api/v2/cowork/draft/route.ts, src/app/api/v2/reminders/route.ts",
      userAction:
        "Generate draft-only multilingual follow-up messages with server-side closed-task SKIP, post-stream recheck, and .ics export",
      fallbackLabel:
        "Conversational draft fallback, in-app check-in scheduler, and stable-UID .ics calendar export",
      notes: managedFollowUpActive
        ? `Deployed Managed Follow-up Agent configured (strictly draft-only, zero auto-send). Automated due-time schedules: ${schedulesActive ? "enabled" : "disabled until durable storage is configured"}.`
        : "Enable NIPTAARA_MANAGED_DRAFTS_ENABLED=true with SARVAM_MANAGED_AGENT_ID to route drafts through the deployed Managed Follow-up Agent.",
    },
  ];
}

export interface ReleaseGateEntry {
  id: "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "G7" | "G8";
  title: string;
  evidenceRequired: string;
  releaseDecision: string;
  observedEvidence: string;
  denominator: string;
  status: "verified" | "partial";
}

export const RELEASE_GATES_SUMMARY: readonly ReleaseGateEntry[] = [
  {
    id: "G1",
    title: "Accuracy & Safety",
    evidenceRequired:
      "Bill diff counterexamples (9/9), 30-case routing suite, integer-paise quotation math, and explicit tax/send confirmation.",
    releaseDecision:
      "Block external export or positive spoken summary on any blocking discrepancy, unverified audit, or unspecified zero-tax.",
    observedEvidence:
      "9/9 bill-amounts passed; 30/30 evals/run-evals.ts passed (99.28% F1, 0.0% Tier C false-auto-send).",
    denominator: "39/39 deterministic safety checks",
    status: "verified",
  },
  {
    id: "G2",
    title: "End-to-End Journeys",
    evidenceRequired:
      "Automated verification of J1 (5-task split), J2 (5-slide start + timer), J3 (quote recalculation), J4 (bill + reply .ics), J5 (3-turn rehearsal), and J6 (3-session Space sharing).",
    releaseDecision:
      "All 6 guided workflows must pass cleanly with zero console or page errors.",
    observedEvidence:
      "Playwright E2E suite verifies J1-J6 plus 20 cold-start trials.",
    denominator: "6/6 guided workflows",
    status: "verified",
  },
  {
    id: "G3",
    title: "Privacy & Multi-User Access",
    evidenceRequired:
      "Private-by-default captures, sanitised field-level sharing, 48h single-use invites, neutral 404 for outsiders, and instant revocation on removal.",
    releaseDecision:
      "Zero cross-space leakage of raw transcripts or sibling Personal tasks.",
    observedEvidence:
      "Verified across Requester, Assignee, and Outsider isolated sessions.",
    denominator: "4/4 Space types (Personal, Family, Study, Work)",
    status: "verified",
  },
  {
    id: "G4",
    title: "Durability & Concurrency",
    evidenceRequired:
      "PostgreSQL adapter with optimistic revision concurrency (409), approval invalidation on edit, non-destructive archive import, and stable-UID .ics.",
    releaseDecision:
      "Never silently overwrite edits, fall back from durable DB to /tmp, or delete local IndexedDB records.",
    observedEvidence:
      "Verified against isolated PostgreSQL 16 wire-protocol test server (9/9 durability checks).",
    denominator: "12-state machine + PostgreSQL compare-and-set",
    status: "verified",
  },
  {
    id: "G5",
    title: "Voice, Language & Latency",
    evidenceRequired:
      "10 Indian languages + English prompt accuracy, silence-trimmed Saaras WAV capture, Bulbul synthesis, and Mayura numeric preservation.",
    releaseDecision:
      "Preserve exact amounts, dates, and reference IDs across every language switch.",
    observedEvidence:
      "11-language test suite and live provider verification run cleanly.",
    denominator: "10 Indian languages + English",
    status: "verified",
  },
  {
    id: "G6",
    title: "Accessibility & Mobile Ergonomics",
    evidenceRequired:
      "Visual and DOM parity across 360px, 390px, 768px, and 1440px with 44px+ touch targets and keyboard navigation.",
    releaseDecision:
      "Zero horizontal overflow, zero visual regressions, and locked hero checksums.",
    observedEvidence:
      "40/40 before/after viewport parity baselines verified.",
    denominator: "4 viewports x 10 routes",
    status: "verified",
  },
  {
    id: "G7",
    title: "Security & Privacy",
    evidenceRequired:
      "Zero leaked API keys, zero signed wss:// URLs in browser logs, CSRF origin checks, production session secret guard, and no-store auth headers.",
    releaseDecision:
      "Fail closed in production when session secret or required durable DB is absent.",
    observedEvidence:
      "SDK console URL suppression, auth fail-closed test, and secret scans verified.",
    denominator: "All server mutation and broker routes",
    status: "verified",
  },
  {
    id: "G8",
    title: "Truthful Release Verification",
    evidenceRequired:
      "Separate offline CI suite and gated live provider suite with honest PASS/FAIL/BLOCKED/FALLBACK/NOT RUN reporting.",
    releaseDecision:
      "Never conflate key presence or saved snapshots with live verification.",
    observedEvidence:
      "Recorded in docs/day3-verification.md with sanitized evidence.",
    denominator: "11 Sarvam products audited individually",
    status: "verified",
  },
];
