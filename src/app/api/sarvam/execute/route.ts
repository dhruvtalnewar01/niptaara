import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  SarvamGatewayError,
  createSarvamClient,
  extractJsonFromLlmText,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { executeRequestSchema } from "@/lib/sarvam/schemas";
import type { ExecutionPacket } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const executionPacketOutputSchema = z.object({
  emailSubject: z.string().trim().min(3),
  recipientGuidance: z.string().trim().min(2),
  emailBody: z.string().trim().min(20),
  portalFields: z.array(
    z.object({
      label: z.string().trim().min(1),
      value: z.string(),
    })
  ),
  escalationSchedule: z.array(
    z.object({
      dayOffset: z.number().min(0).transform((n) => Math.round(n)),
      action: z.string().trim().min(1),
      authority: z.string().trim().min(1),
    })
  ),
  icsMeta: z
    .object({
      summary: z.string().trim().min(1),
      description: z.string().trim().min(1),
      followUpDays: z.number().min(1).transform((n) => Math.round(n)),
    })
    .optional(),
});

const SYSTEM_PROMPT = [
  "You are Niptaara's formal Indian consumer and regulatory grievance drafting engine.",
  "Draft an accurate, factual, polite yet firm escalation packet grounded strictly in the verified facts supplied in extractedDoc, clarifications, and matchedRules.",
  "STRICT ANTI-HALLUCINATION RULES:",
  "1. NEVER invent, estimate, or alter any rupee amount, invoice number, transaction ID, account/policy number, date, email address, customer name, or statutory rule citation.",
  "2. Every rupee figure, reference/invoice/account ID, date, and statutory citation in emailSubject, emailBody, and portalFields MUST appear verbatim in extractedDoc, clarifications, or matchedRules.",
  "3. If a fact is null or missing and not provided in clarifications, omit it or mark it '[To be confirmed by complainant]' rather than guessing.",
  "4. Write emailSubject, recipientGuidance, emailBody, portalFields, escalationSchedule, and icsMeta in formal English suitable for Indian Nodal Officers, Appellate Authorities, and Ombudsmen.",
  "5. Use standard ASCII hyphens (-) or pipes (|) instead of em dashes or en dashes.",
  "6. Return ONLY raw valid JSON matching this exact TypeScript shape (no markdown fences, no commentary):",
  "{",
  '  "emailSubject": string,',
  '  "recipientGuidance": string,',
  '  "emailBody": string,',
  '  "portalFields": Array<{ "label": string, "value": string }>,',
  '  "escalationSchedule": Array<{ "dayOffset": number, "action": string, "authority": string }>,',
  '  "icsMeta": { "summary": string, "description": string, "followUpDays": number }',
  "}",
].join("\n");

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "execute"), 30, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Execution drafting rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new SarvamGatewayError(400, "BAD_REQUEST", "Request body must be valid JSON.", false);
    }

    const parsed = executeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid execution request payload.",
        false
      );
    }

    const { extractedDoc, voiceTranscript, matchedRules, clarifications, languageCode } =
      parsed.data;

    const userPayload = {
      extractedDoc,
      clarifications: clarifications ?? {},
      matchedRules,
      voiceComplaintContext: voiceTranscript,
      preferredBriefingLanguage: languageCode ?? "en-IN",
    };

    const client = createSarvamClient();
    const completion = await withSarvamRetry(() =>
      client.chat.completions({
        model: "sarvam-105b",
        reasoning_effort: null as unknown as SarvamAI.ReasoningEffort,
        max_tokens: 3200,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: `Generate the formal escalation ExecutionPacket JSON from this verified case dossier:\n${JSON.stringify(userPayload, null, 2)}`,
          },
        ],
      })
    );

    const message = completion.choices[0]?.message;
    const rawContent = message?.content || message?.reasoning_content;

    let candidatePacket: ExecutionPacket;
    try {
      candidatePacket = extractJsonFromLlmText<ExecutionPacket>(rawContent);
    } catch (parseErr) {
      throw new SarvamGatewayError(
        502,
        "UPSTREAM_ERROR",
        parseErr instanceof Error ? parseErr.message : "Failed to parse JSON from Sarvam-105B.",
        true
      );
    }

    const validatedPacket = executionPacketOutputSchema.safeParse(candidatePacket);
    if (!validatedPacket.success) {
      throw new SarvamGatewayError(
        502,
        "UPSTREAM_ERROR",
        `Generated execution packet failed schema validation: ${validatedPacket.error.issues[0]?.message ?? "invalid structure"}`,
        true
      );
    }

    return NextResponse.json({
      packet: validatedPacket.data as ExecutionPacket,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
