import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  createServerReminder,
  listServerReminders,
  StoreApiError,
} from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const createReminderSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  scheduleKind: z.enum(["once", "weekly"]).default("once"),
  localDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  localTimeHm: z.string().regex(/^\d{2}:\d{2}$/).default("09:00"),
  timeZone: z.string().trim().min(2).max(80).optional(),
  channel: z.enum(["in_app", "local_ics", "cowork_draft"]).default("in_app"),
});

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const url = new URL(req.url);
    const taskId = url.searchParams.get("taskId")?.trim() || undefined;
    const reminders = await listServerReminders(user.id, taskId);

    return NextResponse.json({
      reminders,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = createReminderSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid reminder payload.",
        { field: issue?.path.join(".") }
      );
    }

    const reminder = await createServerReminder(user.id, parsed.data);

    return NextResponse.json(
      {
        reminder,
        requestId,
      },
      { status: 201 }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
