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
import type { IndicLangCode } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const coworkDraftSchema = z.object({
  taskTitle: z.string().trim().min(1).max(240),
  taskDescription: z.string().max(3000).optional().default(""),
  followUpDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ticketRef: z.string().max(80).nullable().optional(),
  targetLanguage: indicLangEnum.default("en-IN"),
  tone: z.enum(["polite_reminder", "firm_escalation", "client_checkin"]).default("polite_reminder"),
});

/**
 * S11 · Sarvam Cowork Follow-Up Draft Engine (`POST /api/v2/cowork/draft`)
 * Prepares a ready-to-review follow-up check-in draft for a scheduled date using
 * Sarvam 105B + Mayura Translate. Strictly draft-only: never sends external messages.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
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

    const { taskTitle, taskDescription, followUpDateIso, ticketRef, targetLanguage, tone } =
      parsed.data;

    const client = createSarvamClient();
    const openaiClient = createSarvamOpenAIClient();
    const prompt = [
      `Prepare a concise, polite, ready-to-review follow-up check-in message for scheduled date ${followUpDateIso}.`,
      `Task: ${taskTitle}`,
      taskDescription ? `Context: ${taskDescription}` : "",
      ticketRef ? `Reference / Ticket ID: ${ticketRef}` : "",
      `Tone: ${tone.replace(/_/g, " ")}.`,
      "Rules: Keep it under 90 words, never invent amounts, phone numbers, or email addresses, and include placeholders in [brackets] if a detail is missing. Return ONLY the follow-up message body in clear English.",
    ]
      .filter(Boolean)
      .join("\n");

    const chatRes = await withSarvamRetry(() =>
      openaiClient.chat.completions.create({
        model: "sarvam-105b-conversations",
        messages: [
          {
            role: "system",
            content:
              "You draft concise, respectful follow-up check-in messages for Niptaara Cowork schedules. Never claim anything was sent automatically.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.25,
        max_tokens: 450,
      })
    );

    const englishDraft = (chatRes.choices?.[0]?.message?.content ?? "").trim();
    if (!englishDraft) {
      throw new SarvamGatewayError(
        502,
        "EMPTY_DRAFT",
        "Sarvam model returned an empty follow-up draft. Please retry.",
        true
      );
    }

    let localizedDraft = englishDraft;
    let translatedByMayura = false;

    if (targetLanguage !== "en-IN") {
      try {
        const transRes = await withSarvamRetry(() =>
          client.text.translate({
            input: englishDraft,
            source_language_code: "en-IN",
            target_language_code: targetLanguage as SarvamAI.TranslateTargetLanguage,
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

    return NextResponse.json({
      draftBody: localizedDraft,
      englishDraft,
      targetLanguage: targetLanguage as IndicLangCode,
      translatedByMayura,
      followUpDateIso,
      statusNotice: "Draft ready. Nothing has been sent.",
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
