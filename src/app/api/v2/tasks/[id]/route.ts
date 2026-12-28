import { generalSchema } from "@/lib/tasks/general-schema";
import { NextResponse } from "next/server";
import { z } from "zod";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  deleteServerTask,
  getServerTaskAuthorized,
  StoreApiError,
  updateServerTask,
} from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const quoteLineItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(240),
  quantity: z.number().positive().max(1_000_000),
  unitRatePaise: z.number().int().min(0).max(10_000_000_000),
  unitLabel: z.string().max(40).optional(),
});

const quoteInputSchema = z.object({
  clientName: z.string().trim().max(160),
  clientEmail: z.string().max(180).optional(),
  currency: z.literal("INR"),
  items: z.array(quoteLineItemSchema).max(100),
  orderDiscountPaise: z.number().int().min(0).max(10_000_000_000),
  taxMode: z.enum(["unspecified", "confirmed_zero", "gst_percent"]),
  gstPercent: z.number().min(0).max(100).nullable().optional(),
  notes: z.string().max(2000).optional(),
  validUntilDate: z.string().nullable().optional(),
});

const patchTaskSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  title: z.string().trim().min(1).max(240).optional(),
  description: z.string().max(5000).optional(),
  mode: z.enum(["do_for_me", "do_with_me", "help_start"]).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueReason: z.string().max(240).nullable().optional(),
  snoozedUntilDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  archived: z.boolean().optional(),
  pinned: z.boolean().optional(),
  outputLanguage: indicLangEnum.optional(),
  nextActionLabel: z.string().max(240).optional(),
  quoteData: quoteInputSchema.nullable().optional(),
  studyData: z.record(z.string(), z.unknown()).nullable().optional(),
  rehearsalData: z.record(z.string(), z.unknown()).nullable().optional(),
  billData: z.record(z.string(), z.unknown()).nullable().optional(),
  generalData: generalSchema.nullable().optional(),
  transitionTo: z
    .enum([
      "captured",
      "planning",
      "working",
      "needs_input",
      "review",
      "action_pending",
      "uncertain",
      "performed",
      "waiting",
      "failed",
      "completed",
      "cancelled",
    ])
    .optional(),
  reopen: z.boolean().optional(),
  explicitOwnerAction: z.boolean().optional(),
  completionBasis: z
    .enum([
      "accepted_artifact",
      "user_confirmed",
      "provider_receipt",
      "recipient_confirmed",
    ])
    .optional(),
  acceptCurrentRevision: z.boolean().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const { id } = await context.params;
    const detail = await getServerTaskAuthorized(user.id, id);
    return NextResponse.json({
      ...detail,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);
    const { id } = await context.params;

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = patchTaskSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid task update payload.",
        { field: issue?.path.join(".") }
      );
    }

    const headerRevRaw = req.headers.get("if-match")?.replace(/"/g, "").trim();
    const headerRevision = headerRevRaw ? Number(headerRevRaw) : undefined;
    const expectedRevision =
      parsed.data.expectedRevision ??
      (headerRevision && Number.isSafeInteger(headerRevision) ? headerRevision : undefined);

    if (!expectedRevision || expectedRevision < 1) {
      throw new StoreApiError(
        400,
        "MISSING_EXPECTED_REVISION",
        "Provide expectedRevision in body or If-Match header for optimistic concurrency.",
        { field: "expectedRevision" }
      );
    }

    const updated = await updateServerTask(user.id, id, {
      expectedRevision,
      title: parsed.data.title,
      description: parsed.data.description,
      mode: parsed.data.mode,
      dueDate: parsed.data.dueDate,
      dueReason: parsed.data.dueReason,
      snoozedUntilDate: parsed.data.snoozedUntilDate,
      archived: parsed.data.archived,
      pinned: parsed.data.pinned,
      outputLanguage: parsed.data.outputLanguage,
      nextActionLabel: parsed.data.nextActionLabel,
      quoteData: parsed.data.quoteData,
      studyData: parsed.data.studyData as never,
      rehearsalData: parsed.data.rehearsalData as never,
      billData: parsed.data.billData as never,
      generalData: parsed.data.generalData as never,
      transitionTo: parsed.data.transitionTo,
      reopen: parsed.data.reopen,
      explicitOwnerAction: parsed.data.explicitOwnerAction,
      completionBasis: parsed.data.completionBasis,
      acceptCurrentRevision: parsed.data.acceptCurrentRevision,
    });

    return NextResponse.json({
      ...updated,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);
    const { id } = await context.params;

    await deleteServerTask(user.id, id);
    return NextResponse.json({
      deleted: true,
      id,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
