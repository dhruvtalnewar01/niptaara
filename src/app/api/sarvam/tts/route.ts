import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import {
  getDefaultSpeakerForLang,
  truncateAtSentenceBoundary,
  ttsRequestSchema,
} from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FALLBACK_TTS_SPEAKER = "shubh_enhi_ads" as const;

function isInvalidSpeakerError(err: unknown): boolean {
  if (!(err instanceof SarvamGatewayError)) return false;
  if (err.status !== 400) return false;
  return /speaker|voice/i.test(err.message);
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "tts"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Text-to-Speech rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new SarvamGatewayError(400, "BAD_REQUEST", "Request body must be valid JSON.", false);
    }

    const parsed = ttsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid TTS request payload.",
        false
      );
    }

    const { nativeText, languageCode, speaker } = parsed.data;
    const chosenSpeaker = speaker?.trim() || getDefaultSpeakerForLang(languageCode);
    const trimmedText = truncateAtSentenceBoundary(nativeText, 1800);
    const client = createSarvamClient();

    const synthesize = (speakerId: string) =>
      withSarvamRetry(() =>
        client.textToSpeech.convert({
          text: trimmedText,
          language_code: languageCode as SarvamAI.TextToSpeechLanguage,
          model: "bulbul:v4-flash",
          speaker: speakerId as SarvamAI.TextToSpeechSpeaker,
          output_audio_codec: "mp3",
          speech_sample_rate: 22050,
          enable_preprocessing: true,
        })
      );

    let ttsRes: SarvamAI.TextToSpeechResponse;
    try {
      ttsRes = await synthesize(chosenSpeaker);
    } catch (err) {
      if (isInvalidSpeakerError(err) && chosenSpeaker !== FALLBACK_TTS_SPEAKER) {
        ttsRes = await synthesize(FALLBACK_TTS_SPEAKER);
      } else {
        throw err;
      }
    }

    const audioBase64 = ttsRes.audios?.[0];
    if (!audioBase64) {
      throw new SarvamGatewayError(
        502,
        "UPSTREAM_ERROR",
        "Sarvam Bulbul TTS returned an empty audio array.",
        true
      );
    }

    return NextResponse.json({
      audioBase64,
      mimeType: "audio/mpeg",
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
