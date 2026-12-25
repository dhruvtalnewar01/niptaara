import OpenAI from "openai";
import { SarvamAIClient } from "sarvamai";
import { NextResponse } from "next/server";

export const SARVAM_BASE_URL = "https://api.sarvam.ai";

export interface SarvamApiErrorPayload {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    retryAfterSeconds?: number;
  };
}

export class SarvamGatewayError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable: boolean,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function getSarvamApiKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) {
    throw new SarvamGatewayError(
      500,
      "MISSING_API_KEY",
      "SARVAM_API_KEY is not configured in server environment.",
      false
    );
  }
  return key;
}

export function createSarvamClient(): SarvamAIClient {
  return new SarvamAIClient({
    apiSubscriptionKey: getSarvamApiKey(),
  });
}

export function createSarvamOpenAIClient(): OpenAI {
  return new OpenAI({
    apiKey: getSarvamApiKey(),
    baseURL: `${SARVAM_BASE_URL}/v2`,
  });
}

function getStatusFromError(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as Record<string, unknown>;
  if (typeof e.statusCode === "number") return e.statusCode;
  if (typeof e.status === "number") return e.status;
  if (e.response && typeof e.response === "object") {
    const r = e.response as Record<string, unknown>;
    if (typeof r.status === "number") return r.status;
  }
  return undefined;
}

function getRetryAfterFromError(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as Record<string, unknown>;
  const headers =
    (e.headers as Record<string, string> | undefined) ??
    ((e.rawResponse as Record<string, unknown> | undefined)?.headers as
      | Headers
      | Record<string, string>
      | undefined);

  let rawVal: string | null | undefined;
  if (headers instanceof Headers) {
    rawVal = headers.get("retry-after");
  } else if (headers && typeof headers === "object") {
    rawVal = headers["retry-after"] ?? headers["Retry-After"];
  }
  if (!rawVal) return undefined;
  const parsed = Number(rawVal);
  return Number.isFinite(parsed) && parsed > 0 ? Math.ceil(parsed) : undefined;
}

function isQuotaExhausted(err: unknown, status?: number): boolean {
  if (status === 402) return true;
  const text = err instanceof Error ? err.message : JSON.stringify(err);
  return /insufficient_quota_error|insufficient credits|payment required/i.test(text);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withSarvamRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (err) {
      const status = getStatusFromError(err);

      if (isQuotaExhausted(err, status)) {
        throw new SarvamGatewayError(
          402,
          "INSUFFICIENT_CREDITS",
          "Sarvam AI account credits are exhausted (402 insufficient_quota_error). Add credits to continue.",
          false
        );
      }

      if (status === 400 || status === 401 || status === 403 || status === 404 || status === 422) {
        const msg = err instanceof Error ? err.message : "Upstream validation failure";
        throw new SarvamGatewayError(
          status === 400 || status === 422 ? 400 : 502,
          status === 400 || status === 422 ? "BAD_REQUEST" : "UPSTREAM_ERROR",
          msg,
          false
        );
      }

      const retryable = status === 429 || status === 502 || status === 503 || status === 504;
      const retryAfterSec = getRetryAfterFromError(err);

      if (attempt >= maxRetries || !retryable) {
        if (status === 429) {
          throw new SarvamGatewayError(
            429,
            "RATE_LIMITED",
            "Sarvam AI rate limit reached after retries. Wait briefly and retry.",
            true,
            retryAfterSec ?? 5
          );
        }
        const msg = err instanceof Error ? err.message : "Sarvam AI upstream failure";
        throw new SarvamGatewayError(502, "UPSTREAM_ERROR", msg, true);
      }

      const waitMs = retryAfterSec
        ? Math.min(retryAfterSec * 1000, 15_000)
        : Math.min(1000 * 2 ** attempt, 8000);
      attempt += 1;
      await sleep(waitMs);
    }
  }
}

export function sanitizeErrorMessage(raw: string): string {
  const redacted = raw
    .replace(/sk_[A-Za-z0-9_-]{8,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/api-subscription-key\s*[:=]\s*[^\s,;]+/gi, "api-subscription-key=[REDACTED]")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!redacted) return "Upstream service returned an error.";
  return redacted.length > 260 ? `${redacted.slice(0, 257)}...` : redacted;
}

export function mapErrorToNextResponse(err: unknown): NextResponse<SarvamApiErrorPayload> {
  if (err instanceof SarvamGatewayError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: sanitizeErrorMessage(err.message),
          retryable: err.retryable,
          ...(err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
        },
      },
      {
        status: err.status,
        ...(err.retryAfterSeconds
          ? { headers: { "Retry-After": String(err.retryAfterSeconds) } }
          : {}),
      }
    );
  }

  const status = getStatusFromError(err);
  if (isQuotaExhausted(err, status)) {
    return NextResponse.json(
      {
        error: {
          code: "INSUFFICIENT_CREDITS",
          message: "Sarvam AI credits exhausted (402).",
          retryable: false,
        },
      },
      { status: 402 }
    );
  }

  const message = sanitizeErrorMessage(
    err instanceof Error ? err.message : "Unexpected server error"
  );
  return NextResponse.json(
    {
      error: {
        code: "UPSTREAM_ERROR",
        message,
        retryable: true,
      },
    },
    { status: 502 }
  );
}

export function extractJsonFromLlmText<T>(rawContent: string | null | undefined): T {
  if (!rawContent || !rawContent.trim()) {
    throw new Error("Model returned empty content.");
  }

  const cleaned = rawContent
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = cleaned.slice(firstBrace, lastBrace + 1);
      return JSON.parse(slice) as T;
    }
    throw new Error("Unable to parse structured JSON from model output.");
  }
}
