import { NextResponse } from "next/server";
import {
  buildApiErrorResponse,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { getSpaceDetailAuthorized, listServerTasks } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const { id } = await context.params;

    const detail = await getSpaceDetailAuthorized(user.id, id);
    const tasks = await listServerTasks(user.id, { spaceId: id, limit: 50 });

    return NextResponse.json({
      ...detail,
      tasks,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
