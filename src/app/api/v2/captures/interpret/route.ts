import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createSarvamOpenAIClient,
  extractJsonFromLlmText,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  getPrincipalQuotaKey,
  getSessionUser,
  makeRequestId,
} from "@/lib/server/auth";
import { reserveQuota, settleQuota, StoreApiError } from "@/lib/server/store";
import {
  interpretCaptureDeterministic,
  type RawModelProposalCandidate,
  validateModelProposals,
} from "@/lib/tasks/splitter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const interpretRequestSchema = z.object({
  text: z.string().trim().min(1).max(6000),
  locale: indicLangEnum.default("en-IN"),
  timeZone: z.string().trim().min(2).max(80).default("Asia/Kolkata"),
  referenceDateIso: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  existingTaskTitles: z.array(z.string().max(240)).max(100).optional(),
  clientRequestId: z.string().trim().max(120).optional(),
  useLiveModel: z.boolean().default(false),
});

const modelProposalSchema = z.object({
  proposals: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(240),
        mode: z.enum(["do_for_me", "do_with_me", "help_start"]),
        skill: z.enum([
          "quote",
          "study_start",
          "bill_dispute",
          "rehearsal",
          "general",
          "checklist",
        ]),
        outcome: z.enum([
          "accepted_artifact",
          "external_handoff",
          "practice_summary",
          "started_progress",
          "delegated_completion",
          "simple_done",
        ]),
        dueDate: z.string().nullable().optional(),
        dueReason: z.string().nullable().optional(),
        sourceSpan: z.tuple([z.number().int().min(0), z.number().int().min(1)]).optional(),
        sourceExcerpt: z.string().min(1).max(2000),
        missingFields: z.array(z.string().max(80)).max(10).optional(),
        nextQuestion: z.string().max(300).nullable().optional(),
        structuredHint: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .min(1)
    .max(20),
});

const SPLIT_SYSTEM_PROMPT = [
  "You are Niptaara 2.0's private multilingual backlog interpreter.",
  "Separate distinct actionable tasks from the user's input in English, Hindi, Hinglish, or Indic scripts.",
  "STRICT RULES:",
  "1. Keep a single cohesive request (such as a multi-item quote with a discount, or a topic + 'I haven't started') as ONE task.",
  "2. Every proposal MUST quote its exact verbatim substring from the input in `sourceExcerpt`.",
  "3. NEVER transfer a deadline ('Kal', 'tomorrow', 'today') from one clause to subsequent unrelated clauses.",
  "4. Simple errands like 'add milk' must use skill='checklist' and outcome='simple_done'.",
  "5. Return ONLY raw JSON matching: { \"proposals\": [{ \"title\", \"mode\", \"skill\", \"outcome\", \"dueDate\", \"dueReason\", \"sourceExcerpt\", \"missingFields\", \"nextQuestion\", \"structuredHint\" }] }",
].join("\n");

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = interpretRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid capture interpretation request.",
        { field: issue?.path.join(".") }
      );
    }

    const {
      text,
      timeZone,
      referenceDateIso,
      existingTaskTitles,
      clientRequestId,
      useLiveModel,
    } = parsed.data;

    const effectiveReqId = clientRequestId || requestId;
    const hasLiveKey = Boolean(process.env.SARVAM_API_KEY?.trim());

    if (!useLiveModel || !hasLiveKey) {
      const deterministic = interpretCaptureDeterministic(text, {
        referenceDateIso,
        timeZone,
        existingTaskTitles,
        requestId: effectiveReqId,
      });
      return NextResponse.json(deterministic);
    }

    const sessionUser = await getSessionUser(req);
    const principalKey = getPrincipalQuotaKey(req, sessionUser);
    const reservation = await reserveQuota(principalKey, "S01_interpret_capture", 4);

    try {
      const openai = createSarvamOpenAIClient();
      const completion = await withSarvamRetry(
        () =>
          openai.chat.completions.create({
            model: "sarvam-105b",
            temperature: 0.1,
            max_tokens: 1800,
            messages: [
              { role: "system", content: SPLIT_SYSTEM_PROMPT },
              {
                role: "user",
                content: JSON.stringify({
                  referenceDateIso: referenceDateIso ?? null,
                  timeZone,
                  source: text,
                }),
              },
            ],
          }),
        1
      );

      const choiceMsg = completion.choices[0]?.message as
        | { content?: string | null; reasoning_content?: string | null }
        | undefined;
      const rawText = choiceMsg?.content || choiceMsg?.reasoning_content || "";

      const extracted = extractJsonFromLlmText<unknown>(rawText);
      const validatedJson = modelProposalSchema.safeParse(extracted);

      if (!validatedJson.success) {
        await settleQuota(reservation.id, 2, "settled");
        const fallback = interpretCaptureDeterministic(text, {
          referenceDateIso,
          timeZone,
          existingTaskTitles,
          requestId: effectiveReqId,
        });
        return NextResponse.json(fallback);
      }

      await settleQuota(reservation.id, 4, "settled");
      const guarded = validateModelProposals(
        text,
        validatedJson.data.proposals as RawModelProposalCandidate[],
        {
          referenceDateIso,
          timeZone,
          existingTaskTitles,
          requestId: effectiveReqId,
        }
      );
      return NextResponse.json(guarded);
    } catch {
      await settleQuota(reservation.id, 0, "released");
      const fallback = interpretCaptureDeterministic(text, {
        referenceDateIso,
        timeZone,
        existingTaskTitles,
        requestId: effectiveReqId,
      });
      return NextResponse.json(fallback);
    }
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
