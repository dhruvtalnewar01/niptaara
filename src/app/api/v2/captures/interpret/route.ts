import { NextResponse } from "next/server";
import { z } from "zod";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  getPrincipalQuotaKey,
  getSessionUser,
  makeRequestId,
} from "@/lib/server/auth";
import { reserveQuota, settleQuota, StoreApiError } from "@/lib/server/store";
import { interpretCaptureWithLiveModel } from "@/lib/tasks/live-interpret";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const interpretRequestSchema = z.object({
  text: z.string().trim().min(1).max(6000),
  locale: indicLangEnum.default("en-IN"),
  timeZone: z.string().trim().min(2).max(80).default("Asia/Kolkata"),
  referenceDateIso: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  existingTaskTitles: z.array(z.string().max(240)).max(100).optional(),
  clientRequestId: z.string().trim().max(120).optional(),
  useLiveModel: z.boolean().default(false),
});

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = interpretRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid capture interpretation request.",
        { field: issue?.path.join(".") }
      );
    }

    const {
      text,
      timeZone,
      referenceDateIso,
      existingTaskTitles,
      clientRequestId,
      useLiveModel,
    } = parsed.data;

    const effectiveReqId = clientRequestId || requestId;
    const hasLiveKey = Boolean(process.env.SARVAM_API_KEY?.trim());
    const sessionUser = useLiveModel && hasLiveKey ? await getSessionUser(req) : null;
    const principalKey = getPrincipalQuotaKey(req, sessionUser);

    const result = await interpretCaptureWithLiveModel({
      text,
      referenceDateIso,
      timeZone,
      existingTaskTitles,
      requestId: effectiveReqId,
      principalKey,
      useLiveModel,
      hasLiveKey,
      reserveUnits: async (units) => {
        const reservation = await reserveQuota(principalKey, "S01_interpret_capture", units);
        return reservation.id;
      },
      settleUnits: async (reservationId, units, status) => {
        await settleQuota(reservationId, units, status);
      },
    });

    return NextResponse.json(result);
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
