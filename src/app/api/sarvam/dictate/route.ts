import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { indicLangEnum, mapLangForDictate } from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_DICTATE_CLIP_BYTES = 4 * 1024 * 1024; // 4.0 MiB Vercel serverless limit
const MAX_DICTATE_JOB_BYTES = 4 * 1024 * 1024; // 4.0 MiB Vercel serverless limit

const dictateLangSchema = z.union([indicLangEnum, z.literal("unknown")]);
const dictateModeSchema = z.enum(["clip", "job"]);
const jobIdSchema = z
  .string()
  .trim()
  .min(8, "Invalid jobId parameter.")
  .max(128, "Invalid jobId parameter.")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid jobId format.");

const DICTATE_STYLE = {
  preset: "clean" as const,
  rules: "Preserve exact invoice IDs, policy numbers, dates, and rupee figures.",
};

const DICTATE_OUTPUT_RULES =
  "Return JSON summary with keys: provider, amount_inr, ref_no, issue_summary.";

function parseStructuredOutput(rawText: string | undefined): Record<string, unknown> | null {
  if (!rawText || !rawText.trim()) return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isDurationExceededError(err: unknown): boolean {
  if (!(err instanceof SarvamGatewayError)) return false;
  if (err.status !== 400) return false;
  return /duration|30\s*s|too long|exceed|audio.*length|max.*sec|limit/i.test(err.message);
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "dictate"), 30, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Dictate rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Request body must be valid multipart/form-data.",
        false
      );
    }

    const rawAudio = formData.get("audio");
    if (!rawAudio || typeof rawAudio !== "object" || !("arrayBuffer" in rawAudio)) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Missing required 'audio' file or blob in multipart/form-data.",
        false
      );
    }

    const audio = rawAudio as Blob & { name?: string };
    if (audio.size <= 0) {
      throw new SarvamGatewayError(400, "BAD_REQUEST", "Uploaded audio recording is empty.", false);
    }
    if (audio.size > MAX_DICTATE_JOB_BYTES) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Audio file exceeds the 4.0 MB serverless upload limit for Dictate.",
        false
      );
    }

    const rawLanguage = formData.get("languageCode");
    let rawLangCode: z.infer<typeof dictateLangSchema> = "unknown";
    if (typeof rawLanguage === "string" && rawLanguage.trim().length > 0) {
      const parsedLang = dictateLangSchema.safeParse(rawLanguage.trim());
      if (!parsedLang.success) {
        throw new SarvamGatewayError(
          400,
          "BAD_REQUEST",
          "Invalid languageCode for Dictate.",
          false
        );
      }
      rawLangCode = parsedLang.data;
    }

    const rawMode = formData.get("mode");
    let requestedMode: "clip" | "job" =
      audio.size > MAX_DICTATE_CLIP_BYTES ? "job" : "clip";
    if (typeof rawMode === "string" && rawMode.trim().length > 0) {
      const parsedMode = dictateModeSchema.safeParse(rawMode.trim());
      if (!parsedMode.success) {
        throw new SarvamGatewayError(
          400,
          "BAD_REQUEST",
          "Invalid mode parameter. Expected 'clip' or 'job'.",
          false
        );
      }
      requestedMode = parsedMode.data;
    }

    if (requestedMode === "clip" && audio.size > MAX_DICTATE_CLIP_BYTES) {
      requestedMode = "job";
    }

    const filename =
      typeof audio.name === "string" && audio.name.trim() ? audio.name.trim() : "recording.wav";
    const contentType = audio.type.split(";")[0]?.trim().toLowerCase() || "audio/wav";
    const allowedAudioMimes = new Set([
      "audio/wav",
      "audio/x-wav",
      "audio/wave",
      "audio/mpeg",
      "audio/mp3",
      "audio/webm",
      "video/webm",
      "audio/ogg",
      "audio/mp4",
      "audio/m4a",
      "audio/x-m4a",
      "audio/aac",
      "audio/flac",
      "audio/opus",
      "application/octet-stream",
    ]);
    if (!allowedAudioMimes.has(contentType)) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Unsupported audio MIME type. Expected WAV, MP3, WebM, M4A, or OGG audio.",
        false
      );
    }

    const buffer = Buffer.from(await audio.arrayBuffer());
    if (buffer.byteLength < 64) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Audio recording is too short or corrupted for Dictate.",
        false
      );
    }
    if (
      (contentType === "audio/wav" || filename.toLowerCase().endsWith(".wav")) &&
      (buffer.toString("ascii", 0, 4) !== "RIFF" ||
        buffer.toString("ascii", 8, 12) !== "WAVE")
    ) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Invalid WAV header in uploaded audio recording.",
        false
      );
    }
    const languageCode = mapLangForDictate(rawLangCode) as SarvamAI.DictateLanguageCode;
    const client = createSarvamClient();

    const commonRequest = {
      file: {
        data: buffer,
        filename,
        contentType,
        contentLength: buffer.length,
      },
      language_code: languageCode,
      mode: "codemix" as const,
      model: "dictate-v1-2026-11-05",
      style: DICTATE_STYLE,
      output_rules: DICTATE_OUTPUT_RULES,
    };

    if (requestedMode === "clip") {
      try {
        const res = await withSarvamRetry(() => client.dictate.transcribe(commonRequest));
        return NextResponse.json({
          cleanedText: res.text ?? "",
          rawTranscript: res.transcript ?? "",
          structuredOutput: parseStructuredOutput(res.output?.text),
          degraded: res.degraded ?? null,
          jobId: null,
          status: "completed",
          latencyMs: Date.now() - startedAt,
        });
      } catch (clipErr) {
        if (!isDurationExceededError(clipErr)) {
          throw clipErr;
        }
        // Audio exceeded the 30s clip ceiling: fall back cleanly to async Dictate Jobs.
      }
    }

    const job = await withSarvamRetry(() => client.dictate.jobs.create(commonRequest));

    return NextResponse.json({
      cleanedText: "",
      rawTranscript: "",
      structuredOutput: null,
      degraded: null,
      jobId: job.job_id,
      status: "processing",
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "dictate"), 30, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Dictate job polling rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    const url = new URL(req.url);
    const parsedJobId = jobIdSchema.safeParse(url.searchParams.get("jobId") ?? "");
    if (!parsedJobId.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsedJobId.error.issues[0]?.message ?? "Missing or invalid jobId query parameter.",
        false
      );
    }

    const client = createSarvamClient();
    const job = await withSarvamRetry(() => client.dictate.jobs.get(parsedJobId.data));

    if (job.job_state === "Completed" && job.result) {
      return NextResponse.json({
        cleanedText: job.result.text ?? "",
        rawTranscript: job.result.transcript ?? "",
        structuredOutput: parseStructuredOutput(job.result.output?.text),
        degraded: job.result.degraded ?? null,
        jobId: job.job_id,
        status: "completed",
        latencyMs: Date.now() - startedAt,
      });
    }

    if (job.job_state === "Failed") {
      return NextResponse.json({
        cleanedText: "",
        rawTranscript: "",
        structuredOutput: null,
        degraded: null,
        jobId: job.job_id,
        status: "failed",
        error: job.error?.message ?? "Dictate job failed",
        latencyMs: Date.now() - startedAt,
      });
    }

    return NextResponse.json({
      cleanedText: "",
      rawTranscript: "",
      structuredOutput: null,
      degraded: null,
      jobId: job.job_id,
      status: "processing",
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
