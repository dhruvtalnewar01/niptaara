import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { shareTaskToSpace, StoreApiError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const shareTaskSchema = z.object({
  targetSpaceId: z.string().trim().min(1).max(120),
  assigneeEmail: z.string().trim().email().max(180),
  assigneeName: z.string().trim().min(1).max(80),
  includeFields: z
    .array(z.enum(["title", "description", "dueDate", "selectedArtifact"]))
    .min(1)
    .max(4)
    .default(["title"]),
  selectedArtifactId: z.string().trim().max(120).nullable().optional(),
  proposedDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  createInviteIfMissing: z.boolean().default(true),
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

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = shareTaskSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid share payload.",
        { field: issue?.path.join(".") }
      );
    }

    const result = await shareTaskToSpace(user.id, id, parsed.data);

    return NextResponse.json(
      {
        ...result,
        invitePath: result.invitation ? `/invite/${result.invitation.token}` : null,
        requestId,
      },
      { status: 201 }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
