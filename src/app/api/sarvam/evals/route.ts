import { NextResponse } from "next/server";
import {
  SarvamGatewayError,
  mapErrorToNextResponse,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { evalsRequestSchema } from "@/lib/sarvam/schemas";
import type {
  EvalCaseResult,
  EvalSummary,
  LanguageHealthResult,
} from "@/types/case";
import {
  runLanguageSmokeChecks,
  runSingleLanguageSmokeCheck,
} from "../../../../../evals/check-languages";
import { runDeterministicEvals } from "../../../../../evals/run-evals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function countPassingLanguages(languageResults: LanguageHealthResult[]): number {
  return languageResults.filter(
    (r) => r.translateOk && r.nativeScriptValid && r.ttsOk && r.mp3HeaderValid
  ).length;
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "evals"), 15, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Evaluation suite rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Request body must be valid JSON.",
        false
      );
    }

    const parsed = evalsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid evals request payload.",
        false
      );
    }

    const { mode, languageCode } = parsed.data;

    // Gate 10-language / full live upstream verification behind a strict 5-minute cooldown per IP
    if (mode === "languages" || mode === "full") {
      const liveCooldown = checkRateLimit(
        getRateLimitKey(req, "evals-live-10lang"),
        1,
        300_000
      );
      if (!liveCooldown.allowed) {
        throw new SarvamGatewayError(
          429,
          "RATE_LIMITED",
          "Live 10-language evaluation cooldown active (1 run per 5 minutes to protect API credits). Use single-language live verification or wait for the timer.",
          true,
          liveCooldown.retryAfterSeconds
        );
      }
    } else if (mode === "single_language") {
      const singleLimit = checkRateLimit(
        getRateLimitKey(req, "evals-single-lang"),
        5,
        600_000
      );
      if (!singleLimit.allowed) {
        throw new SarvamGatewayError(
          429,
          "RATE_LIMITED",
          "Single-language live verification rate limit reached (max 5 runs per 10 minutes per IP). Wait for the timer and retry.",
          true,
          singleLimit.retryAfterSeconds
        );
      }
    }

    let results: EvalCaseResult[] = [];
    let languageResults: LanguageHealthResult[] = [];
    let summary: EvalSummary;

    if (mode === "deterministic") {
      const det = await runDeterministicEvals();
      results = det.results;
      summary = {
        ...det.summary,
        mode: "deterministic",
      };
    } else if (mode === "single_language") {
      const targetLang =
        languageCode && languageCode !== "en-IN" ? languageCode : "hi-IN";
      const singleResult = await runSingleLanguageSmokeCheck(targetLang);
      languageResults = [singleResult];
      summary = {
        executedAtIso: new Date().toISOString(),
        mode: "languages",
        totalCases: 0,
        fieldFidelityF1: 0,
        verdictAccuracy: 0,
        falseAutoSendRate: 0,
        contradictionCatchRate: 0,
        languagesPassing: countPassingLanguages(languageResults),
        totalLanguages: languageResults.length,
      };
    } else if (mode === "languages") {
      languageResults = await runLanguageSmokeChecks();
      summary = {
        executedAtIso: new Date().toISOString(),
        mode: "languages",
        totalCases: 0,
        fieldFidelityF1: 0,
        verdictAccuracy: 0,
        falseAutoSendRate: 0,
        contradictionCatchRate: 0,
        languagesPassing: countPassingLanguages(languageResults),
        totalLanguages: languageResults.length,
      };
    } else {
      const [det, langs] = await Promise.all([
        runDeterministicEvals(),
        runLanguageSmokeChecks(),
      ]);
      results = det.results;
      languageResults = langs;
      summary = {
        ...det.summary,
        mode: "full",
        languagesPassing: countPassingLanguages(langs),
        totalLanguages: langs.length,
      };
    }

    return NextResponse.json({
      summary,
      results,
      languageResults,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
