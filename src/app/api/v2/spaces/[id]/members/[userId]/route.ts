import { NextResponse } from "next/server";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { removeSpaceMember } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const actor = await requireSessionUser(req);
    const { id, userId } = await context.params;

    const result = await removeSpaceMember(actor.id, id, userId);

    return NextResponse.json({
      ...result,
      spaceId: id,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
