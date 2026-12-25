interface WindowRecord {
  timestamps: number[];
}

const ipBuckets = new Map<string, WindowRecord>();
const MAX_TRACKED_IPS = 2000;

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "127.0.0.1";
}

export function getRateLimitKey(request: Request, scope?: string): string {
  const ip = getClientIp(request);
  if (scope) return `${scope}:${ip}`;
  try {
    const pathname = new URL(request.url).pathname;
    return `${pathname}:${ip}`;
  } catch {
    return ip;
  }
}

export function checkRateLimit(
  key: string,
  maxRequests = 45,
  windowMs = 60_000
): RateLimitDecision {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (ipBuckets.size > MAX_TRACKED_IPS) {
    for (const [k, rec] of ipBuckets.entries()) {
      const fresh = rec.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        ipBuckets.delete(k);
      } else {
        rec.timestamps = fresh;
      }
    }
  }

  const existing = ipBuckets.get(key) ?? { timestamps: [] };
  const recent = existing.timestamps.filter((ts) => ts > cutoff);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    existing.timestamps = recent;
    ipBuckets.set(key, existing);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  recent.push(now);
  existing.timestamps = recent;
  ipBuckets.set(key, existing);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}
