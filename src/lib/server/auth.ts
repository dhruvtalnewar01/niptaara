import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { UserProfile } from "@/types/task";
import { getUserProfileById, StoreApiError } from "@/lib/server/store";

export const SESSION_COOKIE_NAME = "niptaara_v2_session";
export const DEFAULT_SESSION_MAX_AGE_SEC = 14 * 24 * 60 * 60; // 14 days

interface SignedSessionClaims {
  sub: string;
  email: string;
  iat: number;
  exp: number;
  v: 2;
}

const LOCAL_DEV_FALLBACK_SECRET = "niptaara-local-dev-hmac-secret-v2";

function getSessionSecret(): string {
  const configured = process.env.NIPTAARA_SESSION_SECRET?.trim();
  const requirePrivateSecret =
    Boolean(process.env.VERCEL) ||
    process.env.NIPTAARA_REQUIRE_SESSION_SECRET?.trim().toLowerCase() === "true";

  if (requirePrivateSecret) {
    if (!configured || configured.length < 24 || configured === LOCAL_DEV_FALLBACK_SECRET) {
      throw new StoreApiError(
        500,
        "SESSION_SECRET_MISSING",
        "Server session signing secret is not configured for production."
      );
    }
    return configured;
  }

  return configured || LOCAL_DEV_FALLBACK_SECRET;
}

function signPayloadBase64Url(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64, "utf8")
    .digest("base64url");
}

export function createSignedSessionToken(
  user: Pick<UserProfile, "id" | "email">,
  maxAgeSec: number = DEFAULT_SESSION_MAX_AGE_SEC,
  nowMs: number = Date.now()
): string {
  const iat = Math.floor(nowMs / 1000);
  const claims: SignedSessionClaims = {
    sub: user.id,
    email: user.email,
    iat,
    exp: iat + maxAgeSec,
    v: 2,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sigB64 = signPayloadBase64Url(payloadB64);
  return `${payloadB64}.${sigB64}`;
}

export function verifySignedSessionToken(
  token: string,
  nowMs: number = Date.now()
): SignedSessionClaims | null {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== trimmed.lastIndexOf(".")) {
    return null;
  }

  const payloadB64 = trimmed.slice(0, dotIdx);
  const providedSigB64 = trimmed.slice(dotIdx + 1);
  if (!payloadB64 || !providedSigB64) {
    return null;
  }

  const expectedSigB64 = signPayloadBase64Url(payloadB64);
  const providedBuf = Buffer.from(providedSigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as Partial<SignedSessionClaims>;

    if (
      decoded.v !== 2 ||
      typeof decoded.sub !== "string" ||
      !decoded.sub ||
      typeof decoded.email !== "string" ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (nowSec >= decoded.exp) {
      return null;
    }

    return decoded as SignedSessionClaims;
  } catch {
    return null;
  }
}

export function createSessionCookieHeader(
  user: Pick<UserProfile, "id" | "email">,
  maxAgeSec: number = DEFAULT_SESSION_MAX_AGE_SEC
): string {
  const token = createSignedSessionToken(user, maxAgeSec);
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function clearSessionCookieHeader(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const segments = cookieHeader.split(";");
  for (const segment of segments) {
    const eq = segment.indexOf("=");
    if (eq === -1) continue;
    const key = segment.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(segment.slice(eq + 1).trim());
    }
  }
  return null;
}

/**
 * Resolves the authenticated `UserProfile` from the HMAC-SHA256 `niptaara_v2_session` cookie.
 * Returns `null` for guests, expired cookies, tampered cookies, or deleted accounts.
 */
export async function getSessionUser(req: Request): Promise<UserProfile | null> {
  const rawToken = extractCookieValue(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const claims = verifySignedSessionToken(rawToken);
  if (!claims) return null;

  return getUserProfileById(claims.sub);
}

/**
 * Requires an authenticated session user or throws `401 AUTH_REQUIRED`.
 */
export async function requireSessionUser(req: Request): Promise<UserProfile> {
  const user = await getSessionUser(req);
  if (!user) {
    throw new StoreApiError(
      401,
      "AUTH_REQUIRED",
      "Sign in to access cloud spaces, reminders, and shared tasks."
    );
  }
  return user;
}

/**
 * CSRF origin check for state-mutating requests (`POST`, `PATCH`, `PUT`, `DELETE`).
 * Validates `Origin` / `Referer` host match against the target server host and rejects cross-site browser requests.
 */
export function verifyMutationOrigin(req: Request): { ok: true } | { ok: false; reason: string } {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }

  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return {
      ok: false,
      reason: "Cross-site mutation rejected by Sec-Fetch-Site policy.",
    };
  }

  const expectedHost = (
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim() ||
    (() => {
      try {
        return new URL(req.url).host;
      } catch {
        return "";
      }
    })()
  ).toLowerCase();

  const originHeader = req.headers.get("origin")?.trim();
  if (originHeader) {
    if (originHeader === "null") {
      return { ok: false, reason: "Null Origin header rejected on mutation." };
    }
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return {
          ok: false,
          reason: `Origin host '${originHost}' does not match expected host '${expectedHost}'.`,
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Malformed Origin header." };
    }
  }

  const refererHeader = req.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      if (expectedHost && refererHost !== expectedHost) {
        return {
          ok: false,
          reason: `Referer host '${refererHost}' does not match expected host '${expectedHost}'.`,
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Malformed Referer header." };
    }
  }

  // Same-origin non-browser test clients without Origin/Referer and without cross-site Sec-Fetch-Site
  return { ok: true };
}

export function enforceMutationOrigin(req: Request): void {
  const check = verifyMutationOrigin(req);
  if (!check.ok) {
    throw new StoreApiError(403, "CSRF_ORIGIN_MISMATCH", check.reason);
  }
}

export function getPrincipalQuotaKey(req: Request, user: UserProfile | null): string {
  if (user) {
    return `user:${user.id}`;
  }
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "local";
  return `guest:${ip}`;
}

export function makeRequestId(): string {
  return `req_${crypto.randomUUID()}`;
}

export interface ApiErrorEnvelope {
  requestId: string;
  error: {
    code: string;
    message: string;
    field?: string;
    retryAfterSeconds?: number;
    details?: Record<string, unknown>;
  };
}

export function buildApiErrorResponse(
  err: unknown,
  requestId: string = makeRequestId()
): NextResponse<ApiErrorEnvelope> {
  if (err instanceof StoreApiError) {
    return NextResponse.json(
      {
        requestId,
        error: {
          code: err.code,
          message: err.message,
          ...(err.field ? { field: err.field } : {}),
          ...(err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
          ...(err.details ? { details: err.details } : {}),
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

  const safeMsg =
    err instanceof Error && err.message
      ? err.message
          .replace(/sk_[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
          .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[REDACTED_DSN]")
          .replace(/wss?:\/\/[^\s"'`]+/gi, "[REDACTED_WS_URL]")
          .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      : "Unexpected server error.";

  return NextResponse.json(
    {
      requestId,
      error: {
        code: "INTERNAL_ERROR",
        message: safeMsg,
      },
    },
    { status: 500 }
  );
}
