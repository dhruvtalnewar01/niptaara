import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import { createSpace, listUserSpaces, StoreApiError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const createSpaceSchema = z.object({
  kind: z.enum(["family", "study", "work"]),
  name: z.string().trim().min(2).max(80),
});

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const spaces = await listUserSpaces(user.id);
    return NextResponse.json({
      spaces,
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

    const parsed = createSpaceSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid space creation payload.",
        { field: issue?.path.join(".") }
      );
    }

    const created = await createSpace(user.id, parsed.data);
    return NextResponse.json(
      {
        ...created,
        requestId,
      },
      { status: 201 }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
