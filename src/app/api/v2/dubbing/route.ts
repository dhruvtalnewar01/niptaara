import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  createSarvamClient,
  sanitizeErrorMessage,
} from "@/lib/sarvam/client";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  getPrincipalQuotaKey,
  getSessionUser,
  makeRequestId,
} from "@/lib/server/auth";
import {
  getDubbingJobRecordAuthorized,
  reserveQuota,
  saveDubbingJobRecord,
  settleQuota,
  StoreApiError,
} from "@/lib/server/store";
import type { IndicLangCode } from "@/types/case";
import type { ContentStudioDubJob } from "@/types/task";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_DUBBING_BYTES = 4 * 1024 * 1024; // 4 MB conservative limit
const MAX_DUBBING_DURATION_SEC = 15; // <= 15s pilot clip limit

const ALLOWED_DUB_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/webm",
  "audio/ogg",
]);

/**
 * Sarvam Dubbing uses `or-IN` for Odia (whereas STT/TTS/Translate use `od-IN`).
 */
export function mapIndicToDubbingLang(code: IndicLangCode): SarvamAI.DubbingLanguage {
  if (code === "od-IN") {
    return "or-IN";
  }
  return code;
}

function buildFallbackSrt(scriptText: string, durationSec: number): string {
  const clean = scriptText.trim() || "Prepared explainer caption draft.";
  const clampedSec = Math.max(1, Math.min(Math.ceil(durationSec), MAX_DUBBING_DURATION_SEC));
  const endSecStr = String(clampedSec).padStart(2, "0");
  return `1\n00:00:00,000 --> 00:00:${endSecStr},000\n${clean}\n`;
}

const jsonDubRequestSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  sourceLanguage: indicLangEnum,
  targetLanguage: indicLangEnum,
  clipDurationSec: z.number().gt(0).max(MAX_DUBBING_DURATION_SEC),
  captionsSrt: z.string().max(12_000).optional(),
  scriptText: z.string().max(4000).optional(),
  fileName: z.string().trim().min(1).max(120).default("explainer.mp4"),
  mimeType: z.string().trim().min(3).max(80).default("video/mp4"),
  mediaBase64: z.string().min(1),
  consentOwnedMedia: z.boolean(),
  optInPaidDub: z.boolean(),
});

interface ParsedDubSubmission {
  taskId: string;
  sourceLanguage: IndicLangCode;
  targetLanguage: IndicLangCode;
  clipDurationSec: number;
  captionsSrt: string;
  fileName: string;
  mimeType: string;
  mediaBytes: Uint8Array;
  consentOwnedMedia: boolean;
  optInPaidDub: boolean;
}

async function parseDubSubmission(req: Request): Promise<ParsedDubSubmission> {
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new StoreApiError(400, "MISSING_MEDIA_FILE", "Attach an owned audio or video clip (<= 4 MB, <= 15s).", {
        field: "file",
      });
    }
    if (file.size === 0 || file.size > MAX_DUBBING_BYTES) {
      throw new StoreApiError(
        413,
        "MEDIA_TOO_LARGE",
        `Clip must be above 0 bytes and at most 4 MB (received ${file.size} bytes).`,
        { field: "file" }
      );
    }
    const mimeType = (file.type || "video/mp4").toLowerCase().split(";")[0]?.trim() || "video/mp4";
    if (!ALLOWED_DUB_MIMES.has(mimeType)) {
      throw new StoreApiError(
        400,
        "UNSUPPORTED_MEDIA_TYPE",
        `Unsupported media MIME type '${mimeType}'. Use MP4, WebM, WAV, or MP3.`,
        { field: "file" }
      );
    }

    const srcParse = indicLangEnum.safeParse(form.get("sourceLanguage"));
    const tgtParse = indicLangEnum.safeParse(form.get("targetLanguage"));
    if (!srcParse.success || !tgtParse.success) {
      throw new StoreApiError(400, "INVALID_LANGUAGE", "Select valid source and target languages.");
    }

    const durationRaw = Number(form.get("clipDurationSec") ?? "0");
    if (!Number.isFinite(durationRaw) || durationRaw <= 0 || durationRaw > MAX_DUBBING_DURATION_SEC) {
      throw new StoreApiError(
        400,
        "CLIP_DURATION_EXCEEDED",
        `Clip duration must be between 0.5s and ${MAX_DUBBING_DURATION_SEC}s.`,
        { field: "clipDurationSec" }
      );
    }

    const taskId = String(form.get("taskId") ?? "task_studio").trim() || "task_studio";
    const scriptText = String(form.get("scriptText") ?? "").trim();
    const rawSrt = String(form.get("captionsSrt") ?? "").trim();
    const consentOwnedMedia = form.get("consentOwnedMedia") === "true";
    const optInPaidDub = form.get("optInPaidDub") === "true";

    const arrayBuf = await file.arrayBuffer();
    return {
      taskId,
      sourceLanguage: srcParse.data,
      targetLanguage: tgtParse.data,
      clipDurationSec: durationRaw,
      captionsSrt: rawSrt || buildFallbackSrt(scriptText, durationRaw),
      fileName: file.name || "clip.mp4",
      mimeType,
      mediaBytes: new Uint8Array(arrayBuf),
      consentOwnedMedia,
      optInPaidDub,
    };
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON or multipart/form-data.");
  }

  // Enforce size check before base64 decoding huge strings
  if (
    rawBody &&
    typeof rawBody === "object" &&
    "mediaBase64" in rawBody &&
    typeof (rawBody as Record<string, unknown>).mediaBase64 === "string" &&
    ((rawBody as Record<string, unknown>).mediaBase64 as string).length > Math.ceil((MAX_DUBBING_BYTES * 4) / 3) + 256
  ) {
    throw new StoreApiError(413, "MEDIA_TOO_LARGE", "Clip exceeds the 4 MB maximum upload limit.", {
      field: "mediaBase64",
    });
  }

  const parsed = jsonDubRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const isDurationIssue = issue?.path[0] === "clipDurationSec";
    throw new StoreApiError(
      400,
      isDurationIssue ? "CLIP_DURATION_EXCEEDED" : "VALIDATION_ERROR",
      issue?.message ?? "Invalid dubbing request payload.",
      { field: issue?.path.join(".") }
    );
  }

  const cleanMime = parsed.data.mimeType.toLowerCase().split(";")[0]?.trim() || "video/mp4";
  if (!ALLOWED_DUB_MIMES.has(cleanMime)) {
    throw new StoreApiError(
      400,
      "UNSUPPORTED_MEDIA_TYPE",
      `Unsupported media MIME type '${cleanMime}'. Use MP4, WebM, WAV, or MP3.`,
      { field: "mimeType" }
    );
  }

  const cleanedB64 = parsed.data.mediaBase64.replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(cleanedB64, "base64");
  if (buf.byteLength === 0 || buf.byteLength > MAX_DUBBING_BYTES) {
    throw new StoreApiError(
      413,
      "MEDIA_TOO_LARGE",
      `Clip must be between 1 byte and 4 MB (received ${buf.byteLength} bytes).`,
      { field: "mediaBase64" }
    );
  }

  return {
    taskId: parsed.data.taskId,
    sourceLanguage: parsed.data.sourceLanguage,
    targetLanguage: parsed.data.targetLanguage,
    clipDurationSec: parsed.data.clipDurationSec,
    captionsSrt:
      parsed.data.captionsSrt?.trim() ||
      buildFallbackSrt(parsed.data.scriptText ?? "", parsed.data.clipDurationSec),
    fileName: parsed.data.fileName,
    mimeType: cleanMime,
    mediaBytes: new Uint8Array(buf),
    consentOwnedMedia: parsed.data.consentOwnedMedia,
    optInPaidDub: parsed.data.optInPaidDub,
  };
}

function isPlanOrEntitlementError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  const status = typeof e.statusCode === "number" ? e.statusCode : typeof e.status === "number" ? e.status : 0;
  if (status === 402 || status === 403 || status === 401) return true;
  const msg = err instanceof Error ? err.message : JSON.stringify(err);
  return /insufficient_quota|payment required|plan|entitlement|forbidden|not enabled|subscription/i.test(msg);
}

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const submission = await parseDubSubmission(req);

    if (!submission.consentOwnedMedia) {
      throw new StoreApiError(
        400,
        "CONSENT_REQUIRED",
        "Confirm that you own or have explicit consent to localize this clip (third-party voice cloning is prohibited).",
        { field: "consentOwnedMedia" }
      );
    }

    if (submission.sourceLanguage === submission.targetLanguage) {
      throw new StoreApiError(
        400,
        "SAME_LANGUAGE",
        "Choose a target language different from the source language.",
        { field: "targetLanguage" }
      );
    }

    const nowIso = new Date().toISOString();
    const sessionUser = await getSessionUser(req);

    // If user has not opted into a paid live run or SARVAM_API_KEY is absent, return honest caption-draft status
    const hasSarvamKey = Boolean(process.env.SARVAM_API_KEY?.trim());
    if (!submission.optInPaidDub || !hasSarvamKey) {
      const localDraftJob: ContentStudioDubJob = {
        jobId: `dub_local_${crypto.randomUUID()}`,
        taskId: submission.taskId,
        sourceLanguage: submission.sourceLanguage,
        targetLanguage: submission.targetLanguage,
        clipDurationSec: submission.clipDurationSec,
        status: hasSarvamKey ? "draft_captions" : "blocked",
        captionsSrt: submission.captionsSrt,
        downloadAudioUrl: null,
        downloadVideoUrl: null,
        errorMessage: hasSarvamKey
          ? "Saved editable SRT caption draft (opt into paid dubbing to submit live job)."
          : "SARVAM_API_KEY is not configured on this server. Editable script and SRT captions are preserved.",
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };

      if (sessionUser) {
        await saveDubbingJobRecord(sessionUser.id, localDraftJob);
      }

      return NextResponse.json({
        job: localDraftJob,
        liveSubmitted: false,
        providerLangPair: {
          src_lang: mapIndicToDubbingLang(submission.sourceLanguage),
          target_lang: mapIndicToDubbingLang(submission.targetLanguage),
        },
        requestId,
      });
    }

    const principalKey = getPrincipalQuotaKey(req, sessionUser);
    const reservation = await reserveQuota(principalKey, "S10_content_studio_dubbing", 20);

    try {
      const client = createSarvamClient();
      const srcDubLang = mapIndicToDubbingLang(submission.sourceLanguage);
      const targetDubLang = mapIndicToDubbingLang(submission.targetLanguage);
      const isVideo = submission.mimeType.startsWith("video/");

      // 1. Create job using raw wire fields src_lang / target_langs and editor_flow: false
      const created = await client.dubbing.create({
        src_lang: srcDubLang,
        target_langs: [targetDubLang],
        export_options: isVideo ? ["video", "audio", "srt"] : ["audio", "srt"],
        // Never clone third-party voices per PRD §07
        voice_cloning: false,
        voice_id: "ishita",
        num_speakers: 1,
        editor_flow: false,
        job_name: submission.fileName.slice(0, 64),
      });

      const jobId = created.data.job_id;
      const uploadUrl = created.data.upload_url;
      if (!jobId || !uploadUrl) {
        throw new StoreApiError(
          502,
          "DUBBING_CREATE_INCOMPLETE",
          "Sarvam Dubbing did not return a job_id and signed upload_url."
        );
      }

      // 2. PUT raw media bytes to signed upload_url with x-ms-blob-type: BlockBlob
      const uploadRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": submission.mimeType,
          "x-ms-blob-type": "BlockBlob",
        },
        body: Buffer.from(submission.mediaBytes),
        signal: AbortSignal.timeout(25_000),
      });

      if (!uploadRes.ok) {
        throw new StoreApiError(
          502,
          "DUBBING_UPLOAD_FAILED",
          `Signed media upload returned HTTP ${uploadRes.status}.`
        );
      }

      // 3. Start dubbing pipeline (positional job_id)
      await client.dubbing.start(jobId);
      await settleQuota(reservation.id, 20, "settled");

      const liveJob: ContentStudioDubJob = {
        jobId,
        taskId: submission.taskId,
        sourceLanguage: submission.sourceLanguage,
        targetLanguage: submission.targetLanguage,
        clipDurationSec: submission.clipDurationSec,
        status: "queued",
        captionsSrt: submission.captionsSrt,
        downloadAudioUrl: null,
        downloadVideoUrl: null,
        errorMessage: null,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };

      if (sessionUser) {
        await saveDubbingJobRecord(sessionUser.id, liveJob);
      }

      return NextResponse.json(
        {
          job: liveJob,
          liveSubmitted: true,
          providerLangPair: {
            src_lang: srcDubLang,
            target_lang: targetDubLang,
          },
          requestId,
        },
        { status: 202 }
      );
    } catch (providerErr) {
      await settleQuota(reservation.id, 0, "released");

      if (isPlanOrEntitlementError(providerErr)) {
        const safeReason = sanitizeErrorMessage(
          providerErr instanceof Error
            ? providerErr.message
            : "Account plan or credit entitlement blocked Content Studio Dubbing."
        );
        const blockedJob: ContentStudioDubJob = {
          jobId: `dub_blocked_${crypto.randomUUID()}`,
          taskId: submission.taskId,
          sourceLanguage: submission.sourceLanguage,
          targetLanguage: submission.targetLanguage,
          clipDurationSec: submission.clipDurationSec,
          status: "blocked",
          captionsSrt: submission.captionsSrt,
          downloadAudioUrl: null,
          downloadVideoUrl: null,
          errorMessage: `Provider plan/entitlement block: ${safeReason}`,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };
        if (sessionUser) {
          await saveDubbingJobRecord(sessionUser.id, blockedJob);
        }
        return NextResponse.json({
          job: blockedJob,
          liveSubmitted: false,
          entitlementBlocked: true,
          requestId,
        });
      }

      throw providerErr;
    }
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const url = new URL(req.url);
    const jobId = url.searchParams.get("jobId")?.trim() ?? "";
    if (!jobId) {
      throw new StoreApiError(400, "MISSING_JOB_ID", "Provide jobId query parameter.", {
        field: "jobId",
      });
    }

    const sessionUser = await getSessionUser(req);
    let storedJob: ContentStudioDubJob | null = null;
    if (sessionUser) {
      try {
        storedJob = await getDubbingJobRecordAuthorized(sessionUser.id, jobId);
      } catch (err) {
        if (jobId.startsWith("dub_local_") || jobId.startsWith("dub_blocked_")) {
          throw err;
        }
      }
    }

    if (jobId.startsWith("dub_local_") || jobId.startsWith("dub_blocked_")) {
      if (!storedJob) {
        throw new StoreApiError(404, "NOT_FOUND", "Local caption draft job not found.");
      }
      return NextResponse.json({
        job: storedJob,
        exports: [],
        requestId,
      });
    }

    if (!process.env.SARVAM_API_KEY?.trim()) {
      throw new StoreApiError(
        503,
        "MISSING_API_KEY",
        "SARVAM_API_KEY is not configured to poll live dubbing status."
      );
    }

    const client = createSarvamClient();
    const live = (await client.dubbing.getLiveStatus(jobId)).data;

    let mappedStatus: ContentStudioDubJob["status"] = "processing";
    if (live.status === "queued") mappedStatus = "queued";
    else if (live.status === "in_progress") mappedStatus = "processing";
    else if (live.status === "completed") mappedStatus = "completed";
    else if (live.status === "partial_failure") mappedStatus = "partial_failure";
    else if (live.status === "failed" || live.status === "deleted") mappedStatus = "failed";

    let downloadVideoUrl: string | null = null;
    let downloadAudioUrl: string | null = null;
    let downloadedSrt: string | null = null;
    let completedExports: Array<{
      exportType: string;
      targetLanguage: string;
      status: string;
      downloadUrl: string | null;
    }> = [];

    if (mappedStatus === "completed" || mappedStatus === "partial_failure") {
      // Source of truth for downloads: export-status with limit comfortably > default 5
      const exportResp = (await client.dubbing.getExportStatus(jobId, { limit: 50 })).data;
      const exportsList = exportResp.exports ?? [];

      completedExports = exportsList.map((item) => ({
        exportType: item.export_type,
        targetLanguage: item.target_language,
        status: item.status,
        downloadUrl: item.status === "completed" ? (item.download_url ?? null) : null,
      }));

      for (const item of exportsList) {
        if (item.status !== "completed" || !item.download_url) continue;
        const exportKind: string = item.export_type;
        if (exportKind === "video" && !downloadVideoUrl) {
          downloadVideoUrl = item.download_url;
        } else if (
          (exportKind === "audio" ||
            exportKind === "audio_vocals" ||
            exportKind === "mp3") &&
          !downloadAudioUrl
        ) {
          downloadAudioUrl = item.download_url;
        } else if (exportKind === "srt" && !downloadedSrt) {
          try {
            const srtRes = await fetch(item.download_url, {
              signal: AbortSignal.timeout(10_000),
            });
            if (srtRes.ok) {
              downloadedSrt = (await srtRes.text()).slice(0, 12_000);
            }
          } catch {
            // Retain existing stored captions if signed SRT fetch fails
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    const updatedJob: ContentStudioDubJob = {
      jobId,
      taskId: storedJob?.taskId ?? "task_studio",
      sourceLanguage: storedJob?.sourceLanguage ?? "en-IN",
      targetLanguage: storedJob?.targetLanguage ?? "hi-IN",
      clipDurationSec: storedJob?.clipDurationSec ?? 15,
      status: mappedStatus,
      captionsSrt: downloadedSrt || storedJob?.captionsSrt || "",
      downloadAudioUrl,
      downloadVideoUrl,
      errorMessage: live.error_message ? sanitizeErrorMessage(live.error_message) : null,
      createdAtIso: storedJob?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso,
    };

    if (sessionUser) {
      await saveDubbingJobRecord(sessionUser.id, updatedJob);
    }

    return NextResponse.json({
      job: updatedJob,
      progress: live.progress,
      currentStepLabel: live.current_step_label ?? null,
      exports: completedExports,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
