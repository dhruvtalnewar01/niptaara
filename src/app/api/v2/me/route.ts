import { NextResponse } from "next/server";
import { z } from "zod";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  clearSessionCookieHeader,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  deleteUserAccount,
  exportUserData,
  StoreApiError,
  updateUserPreferences,
} from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const updateMeSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  locale: indicLangEnum.optional(),
  outputLanguage: indicLangEnum.optional(),
  timeZone: z.string().trim().min(2).max(80).optional(),
  quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  audioAutoPlay: z.boolean().optional(),
});

const exportMeSchema = z.object({
  action: z.literal("export").default("export"),
});

const deleteMeSchema = z.object({
  confirmDelete: z.literal(true),
});

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    return NextResponse.json(
      {
        user,
        requestId,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function PATCH(req: Request) {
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

    const parsed = updateMeSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid preferences payload.",
        { field: issue?.path.join(".") }
      );
    }

    const updated = await updateUserPreferences(user.id, parsed.data);

    return NextResponse.json({
      user: updated,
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

    let rawBody: unknown = {};
    try {
      const text = await req.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = exportMeSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new StoreApiError(400, "VALIDATION_ERROR", "Expected action='export'.");
    }

    const archive = await exportUserData(user.id);

    return NextResponse.json({
      export: archive,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function DELETE(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(
        400,
        "CONFIRMATION_REQUIRED",
        "Account deletion requires { \"confirmDelete\": true }."
      );
    }

    const parsed = deleteMeSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new StoreApiError(
        400,
        "CONFIRMATION_REQUIRED",
        "Account deletion requires explicit confirmation ({ \"confirmDelete\": true }).",
        { field: "confirmDelete" }
      );
    }

    const receipt = await deleteUserAccount(user.id);

    const res = NextResponse.json({
      deleted: true,
      ...receipt,
      requestId,
    });
    res.headers.set("Set-Cookie", clearSessionCookieHeader());
    return res;
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
