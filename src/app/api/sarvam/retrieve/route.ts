import { NextResponse } from "next/server";
import { searchRulesByEmbedding } from "@/lib/domain/vector-search";
import {
  SarvamGatewayError,
  createSarvamOpenAIClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { retrieveRequestSchema } from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "retrieve"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Statutory retrieval rate limit reached. Wait briefly and retry.",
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

    const parsed = retrieveRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid retrieve request payload.",
        false
      );
    }

    const { queryText, categoryHint } = parsed.data;
    const openai = createSarvamOpenAIClient();

    const embeddingRes = await withSarvamRetry(() =>
      openai.embeddings.create({
        model: "embeddinggemma-2",
        input: [`task: search result | query: ${queryText}`],
      })
    );

    const embedding = embeddingRes.data[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new SarvamGatewayError(
        502,
        "UPSTREAM_ERROR",
        "Sarvam Embeddings API returned an empty vector.",
        true
      );
    }

    const rules = searchRulesByEmbedding(embedding, 3, categoryHint);

    return NextResponse.json({
      rules,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
