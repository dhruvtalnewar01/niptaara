import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SarvamGatewayError,
  createSarvamClient,
  extractJsonFromLlmText,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { auditRequestSchema } from "@/lib/sarvam/schemas";
import type { AuditCheck } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PRIMARY_AUDIT_MODEL = "deepseekv4.1-flash-1017" as const;
const FALLBACK_AUDIT_MODEL = "glm5.3-flash" as const;

const llmAuditResponseSchema = z.object({
  passed: z.boolean(),
  checks: z.array(
    z.object({
      claim: z.string().trim().min(1),
      verified: z.boolean(),
      sourceRef: z.string().trim().min(1),
    })
  ),
});

const AUDIT_SYSTEM_PROMPT = [
  "You are an independent strict factual auditor for Indian consumer and regulatory escalation drafts.",
  "Verify every factual claim in the generated ExecutionPacket (specifically rupee amounts, dates, account/policy IDs, invoice/reference numbers, provider names, escalation emails, and statutory rule citations) against ONLY the authoritative source inputs: extractedDoc, clarifications, and matchedRules.",
  "Rules:",
  "- If ANY rupee amount, reference ID, account/policy number, date, or statutory citation in packet is NOT supported by extractedDoc, clarifications, or matchedRules, mark that check verified=false with sourceRef='MISSING_IN_SOURCE' and set passed=false.",
  "- Standard polite salutations, formatting, or escalation schedule day numbers matching escalationSchedule are not hallucinations unless they invent a concrete fact or citation.",
  "- Return ONLY raw valid JSON matching: { \"passed\": boolean, \"checks\": Array<{ \"claim\": string, \"verified\": boolean, \"sourceRef\": string }> }.",
].join("\n");

interface GroundTruthCorpus {
  rawUpperText: string;
  compactUpperTokens: Set<string>;
  numbers: number[];
}

function collectNumbersFromText(text: string, into: number[]): void {
  const matches = text.matchAll(/\b\d[\d,]*(?:\.\d{1,2})?\b/g);
  for (const m of matches) {
    const cleaned = m[0].replace(/,/g, "");
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      into.push(num);
    }
  }
}

function buildGroundTruthCorpus(input: z.infer<typeof auditRequestSchema>): GroundTruthCorpus {
  const textParts: string[] = [];
  const numbers: number[] = [];

  const { extractedDoc, clarifications, matchedRules } = input;
  const docStrings = [
    extractedDoc.providerName,
    extractedDoc.documentType,
    extractedDoc.accountOrPolicyId,
    extractedDoc.invoiceOrRefNo,
    extractedDoc.dueDateIso,
    extractedDoc.billingPeriod,
    extractedDoc.customerName,
    ...extractedDoc.escalationEmails,
    ...extractedDoc.lineItems.map((item) => item.description),
  ];

  for (const s of docStrings) {
    if (s && s.trim()) {
      textParts.push(s);
      collectNumbersFromText(s, numbers);
    }
  }

  if (typeof extractedDoc.billedAmountInr === "number" && Number.isFinite(extractedDoc.billedAmountInr)) {
    numbers.push(extractedDoc.billedAmountInr);
    textParts.push(String(extractedDoc.billedAmountInr));
  }
  for (const item of extractedDoc.lineItems) {
    if (typeof item.amountInr === "number" && Number.isFinite(item.amountInr)) {
      numbers.push(item.amountInr);
      textParts.push(String(item.amountInr));
    }
  }

  if (clarifications) {
    for (const [k, v] of Object.entries(clarifications)) {
      textParts.push(k, v);
      collectNumbersFromText(v, numbers);
    }
  }

  for (const rule of matchedRules) {
    textParts.push(rule.ruleId, rule.authority, rule.title, rule.clauseText);
    collectNumbersFromText(rule.title, numbers);
    collectNumbersFromText(rule.clauseText, numbers);
  }

  // Standard statutory label variants (e.g. CPA_2019 -> CPA-2019)
  if (matchedRules.some((r) => r.authority === "CPA_2019")) {
    textParts.push("CPA-2019", "CPA 2019");
  }

  const rawUpperText = textParts.join("\n").toUpperCase();
  const compactUpperTokens = new Set<string>();
  for (const part of textParts) {
    const words = part.toUpperCase().split(/\s+/);
    for (const word of words) {
      const stripped = word.replace(/[^A-Z0-9]/g, "");
      if (stripped.length >= 4) {
        compactUpperTokens.add(stripped);
      }
    }
    const fullStripped = part.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (fullStripped.length >= 4) {
      compactUpperTokens.add(fullStripped);
    }
  }

  return { rawUpperText, compactUpperTokens, numbers };
}

function runDeterministicGroundTruthAudit(
  emailBody: string,
  corpus: GroundTruthCorpus
): AuditCheck[] {
  const checks: AuditCheck[] = [];
  const seenClaims = new Set<string>();

  const pushUnique = (check: AuditCheck) => {
    const key = `${check.verified}:${check.claim}`;
    if (!seenClaims.has(key)) {
      seenClaims.add(key);
      checks.push(check);
    }
  };

  // 1. Verify every rupee amount cited in emailBody
  const amountRegex = /(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
  for (const match of emailBody.matchAll(amountRegex)) {
    const rawMatched = match[0].trim();
    const numericVal = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(numericVal)) continue;

    const matchedInTruth = corpus.numbers.some((truthNum) => Math.abs(truthNum - numericVal) < 0.01);
    pushUnique({
      claim: `Currency figure "${rawMatched}" in emailBody`,
      verified: matchedInTruth,
      sourceRef: matchedInTruth ? "deterministic_ground_truth" : "MISSING_IN_SOURCE",
    });
  }

  // 2. Verify every uppercase alphanumeric reference token (length >= 5, >= 2 letters, >= 1 digit)
  const tokenRegex = /\b(?=[A-Z0-9/-]*[A-Z]{2,})(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{4,}\b/g;
  for (const match of emailBody.matchAll(tokenRegex)) {
    const token = match[0].trim();
    const upperToken = token.toUpperCase();
    const compactToken = upperToken.replace(/[^A-Z0-9]/g, "");

    const matchedInCorpus =
      corpus.rawUpperText.includes(upperToken) ||
      corpus.compactUpperTokens.has(compactToken) ||
      Array.from(corpus.compactUpperTokens).some(
        (t) => t.includes(compactToken) || (t.length >= 6 && compactToken.includes(t))
      );

    pushUnique({
      claim: `Reference token "${token}" in emailBody`,
      verified: matchedInCorpus,
      sourceRef: matchedInCorpus ? "deterministic_ground_truth" : "MISSING_IN_SOURCE",
    });
  }

  return checks;
}

async function runModelAudit(
  model: typeof PRIMARY_AUDIT_MODEL | typeof FALLBACK_AUDIT_MODEL,
  payload: z.infer<typeof auditRequestSchema>
) {
  const client = createSarvamClient();
  const completion = await withSarvamRetry(() =>
    client.chat.completionsV2({
      model,
      reasoning_effort: model === PRIMARY_AUDIT_MODEL ? "none" : "low",
      max_tokens: model === PRIMARY_AUDIT_MODEL ? 2048 : 3072,
      temperature: 0,
      messages: [
        { role: "system", content: AUDIT_SYSTEM_PROMPT },
        {
          role: "user",
          content: `Audit this ExecutionPacket against the verified case inputs:\n${JSON.stringify(payload, null, 2)}`,
        },
      ],
    })
  );

  const msg = completion.choices[0]?.message;
  const rawContent = msg?.content || msg?.reasoning_content;
  const parsedJson = extractJsonFromLlmText<unknown>(rawContent);
  const validated = llmAuditResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new SarvamGatewayError(
      502,
      "UPSTREAM_ERROR",
      `Audit model ${model} returned invalid JSON schema.`,
      true
    );
  }
  return validated.data;
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "audit"), 30, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Audit rate limit reached. Wait briefly and retry.",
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

    const parsed = auditRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid audit request payload.",
        false
      );
    }

    let modelUsed: string = PRIMARY_AUDIT_MODEL;
    let llmAudit: z.infer<typeof llmAuditResponseSchema>;

    try {
      llmAudit = await runModelAudit(PRIMARY_AUDIT_MODEL, parsed.data);
    } catch (primaryErr) {
      if (primaryErr instanceof SarvamGatewayError && primaryErr.status === 402) {
        throw primaryErr;
      }
      modelUsed = FALLBACK_AUDIT_MODEL;
      llmAudit = await runModelAudit(FALLBACK_AUDIT_MODEL, parsed.data);
    }

    const corpus = buildGroundTruthCorpus(parsed.data);
    const deterministicChecks = runDeterministicGroundTruthAudit(
      parsed.data.packet.emailBody,
      corpus
    );

    const combinedChecks: AuditCheck[] = [...deterministicChecks, ...llmAudit.checks];
    const allDeterministicPassed = deterministicChecks.every((c) => c.verified);
    const allLlmChecksPassed = llmAudit.checks.every((c) => c.verified);
    const passed = llmAudit.passed && allDeterministicPassed && allLlmChecksPassed;

    return NextResponse.json({
      passed,
      modelUsed,
      checks: combinedChecks,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
