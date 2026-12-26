import { NextResponse } from "next/server";
import { z } from "zod";
import { extractedDocSchema, indicLangEnum } from "@/lib/sarvam/schemas";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { verifyBillDisputePipeline } from "@/lib/sarvam/bill-verification-service";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  getPrincipalQuotaKey,
  getSessionUser,
  makeRequestId,
} from "@/lib/server/auth";
import {
  getServerTaskAuthorized,
  reserveQuota,
  settleQuota,
  StoreApiError,
} from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const billVerifyRequestSchema = z.object({
  taskId: z.string().trim().min(1).max(120).optional(),
  taskRevision: z.number().int().min(1).optional(),
  extractedDoc: extractedDocSchema,
  userClaimText: z.string().max(4000).default(""),
  clarifications: z.record(z.string(), z.string().max(1000)).optional(),
  languageCode: indicLangEnum.optional(),
});

/**
 * Unified Bill Verification Route (`POST /api/v2/bills/verify`)
 * Orchestrates deterministic cross-modal diff -> Token Factory embeddings retrieval ->
 * Sarvam Prism gate -> grounded Sarvam 105B draft -> independent Token Factory audit.
 * Strictly draft-only and preserves local hard blocks on conflicting amounts.
 */
export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);

    const rl = checkRateLimit(getRateLimitKey(req, "bills-verify"), 20, 60_000);
    if (!rl.allowed) {
      throw new StoreApiError(
        429,
        "RATE_LIMITED",
        "Verification rate limit reached. Wait briefly and retry.",
        { retryAfterSeconds: rl.retryAfterSeconds }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = billVerifyRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new StoreApiError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid bill verification payload."
      );
    }

    const sessionUser = await getSessionUser(req);
    const input = parsed.data;

    // For authenticated server tasks, verify authorization & revision before calling upstream providers
    if (sessionUser && input.taskId && input.taskId.startsWith("tsk_")) {
      const detail = await getServerTaskAuthorized(sessionUser.id, input.taskId);
      if (input.taskRevision !== undefined && detail.task.revision !== input.taskRevision) {
        throw new StoreApiError(
          409,
          "REVISION_CONFLICT",
          `Task is at revision ${detail.task.revision}, expected ${input.taskRevision}.`,
          { details: { currentRevision: detail.task.revision } }
        );
      }
    }

    const principalKey = getPrincipalQuotaKey(req, sessionUser);
    const hasLiveKey = Boolean(process.env.SARVAM_API_KEY?.trim());
    const reservation = hasLiveKey
      ? await reserveQuota(principalKey, "S02_S03_bill_verify", 6)
      : null;

    try {
      const result = await verifyBillDisputePipeline({
        principalKey,
        taskId: input.taskId,
        taskRevision: input.taskRevision,
        extractedDoc: input.extractedDoc,
        userClaimText: input.userClaimText,
        clarifications: input.clarifications,
        languageCode: input.languageCode,
        hasLiveKey,
      });

      if (reservation) {
        const unitsUsed = result.providerTrace.cached
          ? 0
          : (result.providerTrace.retrievalRan ? 1 : 0) +
            (result.providerTrace.prismRan ? 1 : 0) +
            (result.providerTrace.executeRan ? 2 : 0) +
            (result.providerTrace.auditRan ? 2 : 0);
        await settleQuota(
          reservation.id,
          unitsUsed,
          unitsUsed > 0 ? "settled" : "released"
        );
      }

      return NextResponse.json({
        ...result,
        requestId,
      });
    } catch (err) {
      if (reservation) {
        await settleQuota(reservation.id, 0, "released");
      }
      throw err;
    }
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
