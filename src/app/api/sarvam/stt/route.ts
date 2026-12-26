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
import { DOMAIN_KEYTERMS, indicLangEnum } from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_STT_BYTES = 4 * 1024 * 1024; // 4.0 MiB Vercel serverless limit

const sttLanguageSchema = z.union([indicLangEnum, z.literal("unknown"), z.literal("or-IN")]);

function normalizeSttLanguage(lang: string): SarvamAI.SpeechToTextLanguage {
  if (lang === "or-IN") return "od-IN";
  return lang as SarvamAI.SpeechToTextLanguage;
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "stt"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Speech-to-text rate limit reached. Wait briefly and retry.",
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
      throw new SarvamGatewayError(400, "BAD_REQUEST", "Uploaded audio clip is empty.", false);
    }
    if (audio.size > MAX_STT_BYTES) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Audio clip exceeds the 4.0 MB serverless upload limit for real-time STT.",
        false
      );
    }

    const rawLanguage = formData.get("languageCode");
    let languageCode: SarvamAI.SpeechToTextLanguage = "unknown";
    if (typeof rawLanguage === "string" && rawLanguage.trim().length > 0) {
      const parsedLang = sttLanguageSchema.safeParse(rawLanguage.trim());
      if (!parsedLang.success) {
        throw new SarvamGatewayError(
          400,
          "BAD_REQUEST",
          "Invalid languageCode for Speech-to-Text.",
          false
        );
      }
      languageCode = normalizeSttLanguage(parsedLang.data);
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
        "Audio recording is too short or corrupted to transcribe.",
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

    const fastMode = formData.get("fastMode") !== "false";
    const client = createSarvamClient();
    const res = await withSarvamRetry(() =>
      client.speechToText.transcribe({
        file: {
          data: buffer,
          filename,
          contentType,
          contentLength: buffer.length,
        },
        model: "saaras:v4",
        mode: "codemix",
        language_code: languageCode,
        ...(fastMode ? {} : { keyterms: DOMAIN_KEYTERMS }),
      })
    );

    return NextResponse.json({
      transcript: res.transcript ?? "",
      detectedLanguage: res.language_code ?? languageCode,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
