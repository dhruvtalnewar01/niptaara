import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { createSpaceInvite, StoreApiError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const createInviteSchema = z.object({
  intendedEmail: z.string().trim().email().max(180),
  intendedName: z.string().trim().min(1).max(80),
  role: z.enum(["editor", "viewer"]).default("editor"),
  taskAssignmentId: z.string().trim().max(120).nullable().optional(),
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

    const parsed = createInviteSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid invitation payload.",
        { field: issue?.path.join(".") }
      );
    }

    const invitation = await createSpaceInvite(user.id, id, parsed.data);

    return NextResponse.json(
      {
        invitation,
        invitePath: `/invite/${invitation.token}`,
        requestId,
      },
      { status: 201 }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
