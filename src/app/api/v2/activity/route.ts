import { NextResponse } from "next/server";
import {
  buildApiErrorResponse,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { listSpaceActivity } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const url = new URL(req.url);
    const spaceId = url.searchParams.get("spaceId")?.trim() || undefined;
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit ? Math.min(Math.max(1, Number(rawLimit) || 50), 100) : 50;

    const events = await listSpaceActivity(user.id, { spaceId, limit });

    return NextResponse.json({
      events,
      count: events.length,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
