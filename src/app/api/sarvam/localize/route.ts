import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { localizeRequestSchema } from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "localize"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Localization rate limit reached. Wait briefly and retry.",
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

    const parsed = localizeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid localize request payload.",
        false
      );
    }

    const { sourceText, targetLanguage } = parsed.data;

    if (targetLanguage === "en-IN") {
      return NextResponse.json({
        translatedText: sourceText,
        targetLanguage,
        latencyMs: Date.now() - startedAt,
      });
    }

    const client = createSarvamClient();
    const targetCode = targetLanguage as SarvamAI.TranslateTargetLanguage;

    let response: SarvamAI.TranslationResponse;
    try {
      response = await withSarvamRetry(() =>
        client.text.translate({
          input: sourceText.slice(0, 990),
          source_language_code: "en-IN",
          target_language_code: targetCode,
          model: "mayura:v1",
          mode: "formal",
          output_script: "fully-native",
        })
      );
    } catch (mayuraErr) {
      if (mayuraErr instanceof SarvamGatewayError && mayuraErr.status === 402) {
        throw mayuraErr;
      }
      // Fallback to sarvam-translate:v1 (supports all 22 scheduled Indic languages, formal mode without output_script)
      response = await withSarvamRetry(() =>
        client.text.translate({
          input: sourceText.slice(0, 1990),
          source_language_code: "en-IN",
          target_language_code: targetCode,
          model: "sarvam-translate:v1",
          mode: "formal",
        })
      );
    }

    return NextResponse.json({
      translatedText: response.translated_text,
      targetLanguage,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
