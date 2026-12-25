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

const MAX_STT_BYTES = 15 * 1024 * 1024; // 15 MiB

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
        "Audio clip exceeds the 15 MiB limit for real-time STT.",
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
      typeof audio.name === "string" && audio.name.trim() ? audio.name.trim() : "recording.webm";
    const contentType = audio.type.split(";")[0]?.trim() || "audio/webm";
    const buffer = Buffer.from(await audio.arrayBuffer());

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
        keyterms: DOMAIN_KEYTERMS,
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
