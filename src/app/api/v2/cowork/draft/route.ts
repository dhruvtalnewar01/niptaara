import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  createSarvamClient,
  createSarvamOpenAIClient,
  mapErrorToNextResponse,
  SarvamGatewayError,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import { enforceMutationOrigin, getSessionUser } from "@/lib/server/auth";
import {
  resolveAuthorizedReminderForDraft,
  saveFollowUpDraftCacheEntry,
  StoreApiError,
} from "@/lib/server/store";
import type { IndicLangCode } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MANAGED_AGENTS_BASE_URL = "https://chat.sarvamclaw.sarvam.ai";

const GLOBAL_INFLIGHT_KEY = "__niptaaraFollowUpInflight";

function getInFlightDraftMap(): Map<string, Promise<Record<string, unknown>>> {
  const g = globalThis as unknown as Record<
    string,
    Map<string, Promise<Record<string, unknown>>> | undefined
  >;
  if (!g[GLOBAL_INFLIGHT_KEY]) {
    g[GLOBAL_INFLIGHT_KEY] = new Map();
  }
  return g[GLOBAL_INFLIGHT_KEY]!;
}

const coworkDraftSchema = z.object({
  reminderId: z.string().trim().min(1).max(120).optional(),
  expectedRevision: z.number().int().min(1).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
  taskTitle: z.string().trim().min(1).max(240),
  taskDescription: z.string().max(3000).optional().default(""),
  taskState: z.string().max(40).optional(),
  followUpDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ticketRef: z.string().max(80).nullable().optional(),
  recipientName: z.string().max(120).nullable().optional(),
  targetLanguage: indicLangEnum.default("en-IN"),
  tone: z
    .enum(["polite_reminder", "firm_escalation", "client_checkin"])
    .default("polite_reminder"),
});

function extractStatusSignal(text: string): "SKIP" | "NEEDS_REVIEW" | null {
  const cleaned = text.trim();
  if (/^SKIP[.!]?$/i.test(cleaned)) return "SKIP";
  if (/^NEEDS_REVIEW[.!]?$/i.test(cleaned)) return "NEEDS_REVIEW";
  return null;
}

async function runDeployedManagedFollowUpAgent(params: {
  apiKey: string;
  agentId: string;
  prompt: string;
}): Promise<string> {
  const authHeaders = {
    Authorization: `Bearer ${params.apiKey}`,
    "X-Panja-Origin": "managed_agents",
    "Content-Type": "application/json",
  };

  // 1. Create Managed Agent conversation session
  const convRes = await fetch(`${MANAGED_AGENTS_BASE_URL}/v1/conversations`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ agentId: params.agentId }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!convRes.ok) {
    throw new SarvamGatewayError(
      convRes.status === 429 ? 429 : 502,
      "MANAGED_AGENT_SESSION_FAILED",
      convRes.status === 429
        ? "Managed follow-up agent is rate-limited. Wait briefly and retry."
        : "Could not start a managed follow-up drafting session. Please retry.",
      true
    );
  }

  const convBody = (await convRes.json().catch(() => null)) as {
    id?: string;
    conversationId?: string;
  } | null;
  const conversationId = convBody?.id || convBody?.conversationId;
  if (!conversationId) {
    throw new SarvamGatewayError(
      502,
      "MANAGED_AGENT_NO_SESSION",
      "Managed follow-up agent did not return a valid session ID.",
      true
    );
  }

  // 2. Request streamed SSE response and buffer completely before returning
  const respRes = await fetch(`${MANAGED_AGENTS_BASE_URL}/v1/responses`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      agentId: params.agentId,
      id: conversationId,
      message: {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: params.prompt }],
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(40_000),
  });

  if (!respRes.ok) {
    throw new SarvamGatewayError(
      respRes.status === 429 ? 429 : 502,
      "MANAGED_AGENT_RESPONSE_FAILED",
      respRes.status === 429
        ? "Managed follow-up agent is temporarily rate-limited. Wait briefly and retry."
        : "Managed follow-up agent failed to prepare the draft. Please retry.",
      true
    );
  }

  if (!respRes.body) {
    throw new SarvamGatewayError(
      502,
      "MANAGED_AGENT_EMPTY_STREAM",
      "Managed follow-up agent returned an empty stream.",
      true
    );
  }

  const reader = respRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = "";
  let textOut = "";
  let sawAnyDataEvent = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      let newlineIdx = sseBuffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = sseBuffer.slice(0, newlineIdx).trim();
        sseBuffer = sseBuffer.slice(newlineIdx + 1);
        newlineIdx = sseBuffer.indexOf("\n");

        if (!line.startsWith("data:")) continue;
        const payloadStr = line.slice(5).trim();
        if (!payloadStr || payloadStr === "[DONE]") continue;
        sawAnyDataEvent = true;

        let ev: { type?: string; delta?: string; text?: string; error?: string; message?: string };
        try {
          ev = JSON.parse(payloadStr) as typeof ev;
        } catch {
          continue;
        }

        if (ev.type === "error") {
          throw new SarvamGatewayError(
            502,
            "MANAGED_AGENT_STREAM_ERROR",
            "Managed follow-up agent reported an upstream error while drafting. Please retry.",
            true
          );
        }
        if (ev.type === "text-delta" && typeof ev.delta === "string") {
          textOut += ev.delta;
        } else if (ev.type === "text" && typeof ev.text === "string" && !textOut) {
          textOut = ev.text;
        }
      }
    }

    // Process any trailing line remaining after stream close
    const trailing = (sseBuffer + decoder.decode()).trim();
    if (trailing.startsWith("data:")) {
      const payloadStr = trailing.slice(5).trim();
      if (payloadStr && payloadStr !== "[DONE]") {
        sawAnyDataEvent = true;
        try {
          const ev = JSON.parse(payloadStr) as { type?: string; delta?: string; text?: string };
          if (ev.type === "error") {
            throw new SarvamGatewayError(
              502,
              "MANAGED_AGENT_STREAM_ERROR",
              "Managed follow-up agent terminated with an error.",
              true
            );
          }
          if (ev.type === "text-delta" && typeof ev.delta === "string") {
            textOut += ev.delta;
          } else if (ev.type === "text" && typeof ev.text === "string" && !textOut) {
            textOut = ev.text;
          }
        } catch (parseErr) {
          if (parseErr instanceof SarvamGatewayError) throw parseErr;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  const trimmed = textOut.trim();
  if (!sawAnyDataEvent || !trimmed) {
    throw new SarvamGatewayError(
      502,
      "EMPTY_DRAFT",
      "Managed follow-up agent returned an empty response. Please retry.",
      true
    );
  }

  return trimmed;
}

/**
 * S11 · Follow-up Draft Engine (`POST /api/v2/cowork/draft`)
 * Uses the deployed Sarvam Managed Follow-up Agent when `NIPTAARA_MANAGED_DRAFTS_ENABLED=true`,
 * with server-side scope checks, closed-task/cancelled-reminder guards, idempotency cache,
 * and strict SKIP/NEEDS_REVIEW signal interception. Strictly draft-only: never sends externally.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    enforceMutationOrigin(req);

    const rl = checkRateLimit(getRateLimitKey(req, "cowork-draft"), 20, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Follow-up draft rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = coworkDraftSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid follow-up draft request.",
        false
      );
    }

    const input = parsed.data;
    const sessionUser = await getSessionUser(req);

    let effectiveTitle = input.taskTitle;
    let effectiveDescription = input.taskDescription;
    let effectiveDateIso = input.followUpDateIso;
    let effectiveTicketRef = input.ticketRef ?? null;
    let effectiveTargetLang: IndicLangCode = input.targetLanguage as IndicLangCode;
    let effectiveTaskState = input.taskState ?? "open";
    let authorizedScope: Awaited<ReturnType<typeof resolveAuthorizedReminderForDraft>> | null = null;

    // Authenticated reminder scope check: ownership, closed-task guard, revision check & idempotency
    if (sessionUser && input.reminderId) {
      authorizedScope = await resolveAuthorizedReminderForDraft(sessionUser.id, input.reminderId, {
        expectedRevision: input.expectedRevision,
        idempotencyKey: input.idempotencyKey,
      });

      if (authorizedScope.skipReason) {
        return NextResponse.json({
          draftBody: "",
          englishDraft: "",
          statusSignal: "SKIP" as const,
          skipped: true,
          targetLanguage: authorizedScope.task.outputLanguage,
          translatedByMayura: false,
          followUpDateIso: authorizedScope.reminder.localDateIso,
          providerUsed: "policy_guard" as const,
          statusNotice: authorizedScope.skipReason,
          latencyMs: Date.now() - startedAt,
        });
      }

      if (authorizedScope.cachedPayload) {
        return NextResponse.json({
          ...authorizedScope.cachedPayload,
          idempotentHit: true,
          latencyMs: Date.now() - startedAt,
        });
      }

      effectiveTitle = authorizedScope.task.title;
      effectiveDescription = authorizedScope.task.description;
      effectiveDateIso = authorizedScope.reminder.localDateIso;
      effectiveTicketRef =
        authorizedScope.task.billData?.replyRecord?.ticketRef ?? input.ticketRef ?? null;
      effectiveTargetLang = input.targetLanguage || authorizedScope.task.outputLanguage;
      effectiveTaskState = authorizedScope.task.state;
    } else if (
      input.taskState === "completed" ||
      input.taskState === "cancelled"
    ) {
      return NextResponse.json({
        draftBody: "",
        englishDraft: "",
        statusSignal: "SKIP" as const,
        skipped: true,
        targetLanguage: effectiveTargetLang,
        translatedByMayura: false,
        followUpDateIso: effectiveDateIso,
        providerUsed: "policy_guard" as const,
        statusNotice: `Task is already ${input.taskState}; no follow-up draft is needed.`,
        latencyMs: Date.now() - startedAt,
      });
    }

    const prompt = [
      `Status: ${effectiveTaskState}`,
      `Task: ${effectiveTitle}`,
      input.recipientName ? `Recipient: ${input.recipientName}` : "",
      `Scheduled follow-up date: ${effectiveDateIso}`,
      effectiveDescription ? `Context: ${effectiveDescription}` : "",
      effectiveTicketRef ? `Reference / Ticket ID: ${effectiveTicketRef}` : "",
      `Tone: ${input.tone.replace(/_/g, " ")}`,
      "Prepare a concise, polite, ready-to-review follow-up draft under 90 words. Never invent amounts, phone numbers, or email addresses. If the task is closed/completed/cancelled, reply with exact word SKIP. If essential context is missing to draft a safe message, reply with exact word NEEDS_REVIEW. Never claim anything was sent automatically.",
    ]
      .filter(Boolean)
      .join("\n");

    const apiKey = process.env.SARVAM_API_KEY?.trim();
    const managedAgentId = process.env.SARVAM_MANAGED_AGENT_ID?.trim();
    const useManagedAgent =
      process.env.NIPTAARA_MANAGED_DRAFTS_ENABLED === "true" &&
      Boolean(apiKey) &&
      Boolean(managedAgentId);

    const executeDraftGeneration = async (): Promise<Record<string, unknown>> => {
      let rawModelOutput = "";
      let providerUsed: "managed_agents" | "sarvam_105b_conversations" = "sarvam_105b_conversations";

      if (useManagedAgent && apiKey && managedAgentId) {
        rawModelOutput = await runDeployedManagedFollowUpAgent({
          apiKey,
          agentId: managedAgentId,
          prompt,
        });
        providerUsed = "managed_agents";
      } else {
        const openaiClient = createSarvamOpenAIClient();
        const chatRes = await withSarvamRetry(() =>
          openaiClient.chat.completions.create({
            model: "sarvam-105b-conversations",
            messages: [
              {
                role: "system",
                content:
                  "You draft concise, respectful follow-up check-in messages for Niptaara. Never claim anything was sent automatically. Reply with exact word SKIP if the task is completed or cancelled, or exact word NEEDS_REVIEW if context is insufficient.",
              },
              { role: "user", content: prompt },
            ],
            temperature: 0.2,
            max_tokens: 450,
          })
        );

        rawModelOutput = (chatRes.choices?.[0]?.message?.content ?? "").trim();
        if (!rawModelOutput) {
          throw new SarvamGatewayError(
            502,
            "EMPTY_DRAFT",
            "Sarvam model returned an empty follow-up draft. Please retry.",
            true
          );
        }
        providerUsed = "sarvam_105b_conversations";
      }

      // Post-stream authorization & state re-check: catch tasks closed, edited, or revoked while stream ran
      if (sessionUser && input.reminderId && authorizedScope) {
        const freshScope = await resolveAuthorizedReminderForDraft(
          sessionUser.id,
          input.reminderId,
          {
            expectedRevision: authorizedScope.task.revision,
            idempotencyKey: input.idempotencyKey,
          }
        );
        if (freshScope.skipReason) {
          return {
            draftBody: "",
            englishDraft: "",
            statusSignal: "SKIP" as const,
            skipped: true,
            targetLanguage: freshScope.task.outputLanguage,
            translatedByMayura: false,
            followUpDateIso: freshScope.reminder.localDateIso,
            providerUsed: "policy_guard" as const,
            statusNotice: freshScope.skipReason,
            latencyMs: Date.now() - startedAt,
          };
        }
      }

      // Intercept structured SKIP / NEEDS_REVIEW signals before returning to UI
      const signal = extractStatusSignal(rawModelOutput);
      if (signal === "SKIP") {
        const skipPayload = {
          draftBody: "",
          englishDraft: "",
          statusSignal: "SKIP" as const,
          skipped: true,
          targetLanguage: effectiveTargetLang,
          translatedByMayura: false,
          followUpDateIso: effectiveDateIso,
          providerUsed,
          statusNotice: "Follow-up skipped: this task is already closed or cancelled.",
          latencyMs: Date.now() - startedAt,
        };
        if (sessionUser && authorizedScope) {
          await saveFollowUpDraftCacheEntry(sessionUser.id, {
            cacheKey: authorizedScope.cacheKey,
            taskId: authorizedScope.task.id,
            reminderId: authorizedScope.reminder.id,
            contentRevision: authorizedScope.task.revision,
            occurrenceKey: authorizedScope.reminder.occurrenceKey,
            payload: skipPayload,
          });
        }
        return skipPayload;
      }

      if (signal === "NEEDS_REVIEW") {
        return {
          draftBody: "",
          englishDraft: "",
          statusSignal: "NEEDS_REVIEW" as const,
          needsReview: true,
          targetLanguage: effectiveTargetLang,
          translatedByMayura: false,
          followUpDateIso: effectiveDateIso,
          providerUsed,
          statusNotice:
            "More details are needed before preparing a follow-up draft. Add the recipient or context on the task first.",
          latencyMs: Date.now() - startedAt,
        };
      }

      const englishDraft = rawModelOutput;
      let localizedDraft = englishDraft;
      let translatedByMayura = false;

      if (effectiveTargetLang !== "en-IN") {
        try {
          const client = createSarvamClient();
          const transRes = await withSarvamRetry(() =>
            client.text.translate({
              input: englishDraft,
              source_language_code: "en-IN",
              target_language_code: effectiveTargetLang as SarvamAI.TranslateTargetLanguage,
              model: "mayura:v1",
              mode: "formal",
            })
          );
          if (transRes.translated_text?.trim()) {
            localizedDraft = transRes.translated_text.trim();
            translatedByMayura = true;
          }
        } catch {
          localizedDraft = englishDraft;
        }
      }

      const responsePayload = {
        draftBody: localizedDraft,
        englishDraft,
        statusSignal: null,
        targetLanguage: effectiveTargetLang,
        translatedByMayura,
        followUpDateIso: effectiveDateIso,
        providerUsed,
        statusNotice: "Draft ready. Nothing has been sent.",
        latencyMs: Date.now() - startedAt,
      };

      if (sessionUser && authorizedScope) {
        await saveFollowUpDraftCacheEntry(sessionUser.id, {
          cacheKey: authorizedScope.cacheKey,
          taskId: authorizedScope.task.id,
          reminderId: authorizedScope.reminder.id,
          contentRevision: authorizedScope.task.revision,
          occurrenceKey: authorizedScope.reminder.occurrenceKey,
          payload: responsePayload,
          draftPreview: localizedDraft,
        });
      }

      return responsePayload;
    };

    if (sessionUser && authorizedScope) {
      const inflight = getInFlightDraftMap();
      const existingPromise = inflight.get(authorizedScope.cacheKey);
      if (existingPromise) {
        const sharedPayload = await existingPromise;
        return NextResponse.json({
          ...sharedPayload,
          idempotentHit: true,
          latencyMs: Date.now() - startedAt,
        });
      }
      const promise = executeDraftGeneration();
      inflight.set(authorizedScope.cacheKey, promise);
      try {
        const resultPayload = await promise;
        return NextResponse.json(resultPayload);
      } finally {
        inflight.delete(authorizedScope.cacheKey);
      }
    }

    const resultPayload = await executeDraftGeneration();
    return NextResponse.json(resultPayload);
  } catch (err) {
    if (err instanceof StoreApiError) {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        },
        { status: err.status }
      );
    }
    return mapErrorToNextResponse(err);
  }
}
