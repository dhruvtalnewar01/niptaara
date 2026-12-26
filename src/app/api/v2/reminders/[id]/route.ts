import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  deleteServerReminder,
  StoreApiError,
  updateServerReminder,
} from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const updateReminderSchema = z.object({
  status: z
    .enum(["scheduled", "due", "paused", "completed", "cancelled"])
    .optional(),
  localDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  localTimeHm: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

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

    const parsed = updateReminderSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid reminder update payload.",
        { field: issue?.path.join(".") }
      );
    }

    const reminder = await updateServerReminder(user.id, id, parsed.data);

    return NextResponse.json({
      reminder,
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

    await deleteServerReminder(user.id, id);

    return NextResponse.json({
      deleted: true,
      id,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
