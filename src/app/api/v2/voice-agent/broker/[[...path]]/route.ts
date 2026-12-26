import { NextResponse } from "next/server";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private, max-age=0",
  Pragma: "no-cache",
} as const;

function verifySameOriginGet(req: Request): { ok: true } | { ok: false; reason: string } {
  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site voice session request rejected." };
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
      return { ok: false, reason: "Null Origin rejected." };
    }
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return { ok: false, reason: "Origin mismatch on voice session request." };
      }
    } catch {
      return { ok: false, reason: "Malformed Origin header." };
    }
  }

  const refererHeader = req.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      if (expectedHost && refererHost !== expectedHost) {
        return { ok: false, reason: "Referer mismatch on voice session request." };
      }
    } catch {
      return { ok: false, reason: "Malformed Referer header." };
    }
  }

  return { ok: true };
}

/**
 * Restricted Same-Origin Broker for Hosted Sarvam Voice Agents SDK.
 * Strictly allows ONLY signed-session URL issuance for the configured org,
 * workspace, app, interaction_type=call, and committed version.
 * Injects SARVAM_VOICE_API_KEY server-side and never logs credentials or signed URLs.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ path?: string[] }> }
) {
  const originCheck = verifySameOriginGet(req);
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN_ORIGIN", message: originCheck.reason } },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(getRateLimitKey(req, "voice-agent-broker"), 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many live voice call attempts. Wait briefly and try again.",
          retryAfterSeconds: rl.retryAfterSeconds,
        },
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rl.retryAfterSeconds),
          "x-retry-after": String(rl.retryAfterSeconds),
        },
      }
    );
  }

  if (process.env.NIPTAARA_VOICE_AGENTS_ENABLED !== "true") {
    return NextResponse.json(
      {
        error: {
          code: "VOICE_AGENTS_DISABLED",
          message: "Hosted Voice Agents session broker is not enabled on this deployment.",
        },
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const voiceApiKey = process.env.SARVAM_VOICE_API_KEY?.trim();
  const orgId = process.env.SARVAM_VOICE_ORG_ID?.trim();
  const workspaceId = process.env.SARVAM_VOICE_WORKSPACE_ID?.trim();
  const appId = process.env.SARVAM_VOICE_APP_ID?.trim();
  const versionRaw = process.env.SARVAM_VOICE_VERSION?.trim() || "1";

  if (!voiceApiKey || !orgId || !workspaceId || !appId || !/^\d+$/.test(versionRaw)) {
    return NextResponse.json(
      {
        error: {
          code: "VOICE_AGENTS_UNCONFIGURED",
          message: "Hosted Voice Agents credentials or app identifiers are incomplete on the server.",
        },
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const { path: segments = [] } = await context.params;
  const pathAllowed =
    segments.length === 7 &&
    segments[0] === "orgs" &&
    segments[1] === orgId &&
    segments[2] === "workspaces" &&
    segments[3] === workspaceId &&
    segments[4] === "apps" &&
    segments[5] === appId &&
    segments[6] === "url";

  if (!pathAllowed) {
    return NextResponse.json(
      {
        error: {
          code: "FORBIDDEN_TARGET",
          message: "Requested voice agent resource does not match the configured Niptaara app.",
        },
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const reqUrl = new URL(req.url);
  const interactionType = reqUrl.searchParams.get("interaction_type") || "call";
  const requestedVersion = reqUrl.searchParams.get("version") || versionRaw;

  if (interactionType !== "call" || requestedVersion !== versionRaw) {
    return NextResponse.json(
      {
        error: {
          code: "FORBIDDEN_PARAMETERS",
          message: "Only call interactions on the configured committed app version are permitted.",
        },
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  // Construct upstream URL strictly from server-side configuration constants
  const upstreamUrl =
    `https://apps.sarvam.ai/api/app-runtime/orgs/${encodeURIComponent(orgId)}` +
    `/workspaces/${encodeURIComponent(workspaceId)}` +
    `/apps/${encodeURIComponent(appId)}/url` +
    `?interaction_type=call&version=${encodeURIComponent(versionRaw)}`;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "X-API-Key": voiceApiKey,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (!upstreamRes.ok) {
      const safeStatus =
        upstreamRes.status === 401 || upstreamRes.status === 403
          ? 502
          : upstreamRes.status === 429
            ? 429
            : 502;
      return NextResponse.json(
        {
          error: {
            code: safeStatus === 429 ? "UPSTREAM_RATE_LIMITED" : "UPSTREAM_SESSION_ERROR",
            message:
              safeStatus === 429
                ? "Hosted voice service is temporarily rate-limited. Wait briefly and retry."
                : "Could not establish a hosted voice session right now.",
          },
        },
        { status: safeStatus, headers: NO_STORE_HEADERS }
      );
    }

    const body = (await upstreamRes.json().catch(() => null)) as {
      url?: unknown;
      reference_id?: unknown;
    } | null;

    if (
      !body ||
      typeof body.url !== "string" ||
      !body.url.startsWith("wss://") ||
      typeof body.reference_id !== "string" ||
      !body.reference_id.trim()
    ) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_UPSTREAM_RESPONSE",
            message: "Hosted voice service returned an unexpected session payload.",
          },
        },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        url: body.url,
        reference_id: body.reference_id,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "UPSTREAM_UNREACHABLE",
          message: "Hosted voice service timed out or could not be reached. Please retry.",
        },
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
