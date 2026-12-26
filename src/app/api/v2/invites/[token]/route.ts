import { NextResponse } from "next/server";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  getSessionUser,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { acceptSpaceInvite, inspectInvite } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const requestId = makeRequestId();
  try {
    const viewer = await getSessionUser(req);
    const { token } = await context.params;
    const invite = await inspectInvite(token, viewer?.email ?? null);

    return NextResponse.json({
      invite,
      authenticated: Boolean(viewer),
      viewerEmail: viewer?.email ?? null,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);
    const { token } = await context.params;

    const result = await acceptSpaceInvite(user.id, token);

    return NextResponse.json({
      ...result,
      redirectPath: `/spaces/${result.space.id}`,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
