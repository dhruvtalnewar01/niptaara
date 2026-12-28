import { generalSchema } from "@/lib/tasks/general-schema";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { runServerTaskSkill, StoreApiError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const quoteInputSchema = z.object({
  clientName: z.string().trim().max(160),
  clientEmail: z.string().max(180).optional(),
  currency: z.literal("INR"),
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        description: z.string().trim().min(1).max(240),
        quantity: z.number().positive().max(1_000_000),
        unitRatePaise: z.number().int().min(0).max(10_000_000_000),
        unitLabel: z.string().max(40).optional(),
      })
    )
    .max(100),
  orderDiscountPaise: z.number().int().min(0).max(10_000_000_000),
  taxMode: z.enum(["unspecified", "confirmed_zero", "gst_percent"]),
  gstPercent: z.number().min(0).max(100).nullable().optional(),
  notes: z.string().max(2000).optional(),
  validUntilDate: z.string().nullable().optional(),
});

const runSkillRequestSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  mode: z.enum(["do_for_me", "do_with_me", "help_start"]).optional(),
  quoteData: quoteInputSchema.optional(),
  studyData: z.record(z.string(), z.unknown()).optional(),
  rehearsalData: z.record(z.string(), z.unknown()).optional(),
  generalData: generalSchema.optional(),
  billLetterMarkdown: z.string().max(40_000).optional(),
  billEmailSubject: z.string().max(400).optional(),
  billEmailBody: z.string().max(25_000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);
    const { id } = await context.params;

    let rawBody: unknown = {};
    try {
      const text = await req.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = runSkillRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid skill run payload.",
        { field: issue?.path.join(".") }
      );
    }

    const result = await runServerTaskSkill(user.id, id, {
      expectedRevision: parsed.data.expectedRevision,
      mode: parsed.data.mode,
      quoteData: parsed.data.quoteData,
      studyData: parsed.data.studyData as never,
      rehearsalData: parsed.data.rehearsalData as never,
      generalData: parsed.data.generalData as never,
      billLetterMarkdown: parsed.data.billLetterMarkdown,
      billEmailSubject: parsed.data.billEmailSubject,
      billEmailBody: parsed.data.billEmailBody,
    });

    return NextResponse.json({
      ...result,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
