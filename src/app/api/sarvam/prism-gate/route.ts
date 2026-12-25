import { NextResponse } from "next/server";
import { applyRoutingPolicy } from "@/lib/domain/routing-policy";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { prismGateRequestSchema } from "@/lib/sarvam/schemas";
import type { PrismDecision } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function clampProb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, Number(value.toFixed(4))));
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "prism-gate"), 45, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Prism gate rate limit reached. Wait briefly and retry.",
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

    const parsed = prismGateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid Prism gate request payload.",
        false
      );
    }

    const { extractedDoc, voiceIntent, discrepancyFlags, matchedRules } = parsed.data;
    const client = createSarvamClient();

    const response = await withSarvamRetry(() =>
      client.decisions.create({
        model: "sarvam-prism",
        state: {
          extractedDoc,
          voiceIntent,
          discrepancyFlags,
          matchedRules,
        },
        questions: {
          evidence_complete: {
            type: "noul",
            instructions:
              "Are the core administrative dispute facts (provider, account or policy ID, invoice or reference number, amount in INR, and clear complaint details) complete enough to draft a formal escalation?",
          },
          execution_risk_level: {
            type: "score",
            instructions:
              "Rate the risk of executing this escalation without further human verification (1=lowest risk, 5=critical mismatch or unverified claim).",
            criteria: [
              "1_minimal_risk",
              "2_low_risk",
              "3_moderate_risk",
              "4_high_risk",
              "5_critical_hold",
            ],
          },
          escalation_tier: {
            type: "choice",
            instructions:
              "Which Indian grievance escalation tier is most appropriate for this case?",
            criteria: {
              customer_support:
                "Initial billing correction or service ticket at provider customer care",
              nodal_officer:
                "Formal dispute escalation to provider Nodal Officer or Grievance Redressal Officer",
              regulatory_ombudsman:
                "Escalation to TRAI appellate, RBI Integrated Ombudsman, or IRDAI Insurance Ombudsman",
              consumer_portal:
                "Consumer Protection Act 2019 / NCH / E-Daakhil formal filing",
              other:
                "Unclear, off-topic, or insufficient context to determine escalation tier",
            },
          },
          ready_for_dispatch: {
            type: "noul",
            instructions:
              "Are discrepancyFlags empty so this verified complaint record can proceed directly to drafting?",
            criteria: {
              true: "discrepancyFlags array is empty and core fields are populated",
              false: "discrepancyFlags array contains contradictions or missing mandatory IDs",
            },
          },
        },
      })
    );

    const evidenceAnswer = response.answers.evidence_complete;
    const scoreAnswer = response.answers.execution_risk_level;
    const tierAnswer = response.answers.escalation_tier;
    const dispatchAnswer = response.answers.ready_for_dispatch;

    if (
      evidenceAnswer?.type !== "noul" ||
      scoreAnswer?.type !== "score" ||
      tierAnswer?.type !== "choice" ||
      dispatchAnswer?.type !== "noul"
    ) {
      throw new SarvamGatewayError(
        502,
        "UPSTREAM_ERROR",
        "Sarvam Prism returned incomplete or mistyped decision answers.",
        true
      );
    }

    const evidenceCompleteProb = clampProb(evidenceAnswer.noul);
    const executionRiskScore = Math.min(
      5,
      Math.max(1, Number((scoreAnswer.score + 1).toFixed(2)))
    );
    const roundedLevelIdx = String(Math.min(4, Math.max(0, Math.round(scoreAnswer.score))));
    const scoreProb = clampProb(
      scoreAnswer.probabilities[roundedLevelIdx] ?? scoreAnswer.confidence ?? 0
    );
    const escalationTier = tierAnswer.choice;
    const tierProb = clampProb(tierAnswer.probabilities[escalationTier] ?? 0);
    const readyForDispatchProb = clampProb(dispatchAnswer.noul);

    const decisions: PrismDecision[] = [
      {
        questionId: "evidence_complete",
        label: "Evidence Completeness",
        type: "noul",
        value: evidenceCompleteProb >= 0.5 ? "Yes" : "No",
        probability: evidenceCompleteProb,
      },
      {
        questionId: "execution_risk_level",
        label: "Execution Risk Level (1-5)",
        type: "score",
        value: executionRiskScore,
        probability: scoreProb,
      },
      {
        questionId: "escalation_tier",
        label: "Escalation Tier",
        type: "choice",
        value: escalationTier,
        probability: tierProb,
      },
      {
        questionId: "ready_for_dispatch",
        label: "Ready for Dispatch",
        type: "noul",
        value: readyForDispatchProb >= 0.5 ? "Yes" : "No",
        probability: readyForDispatchProb,
      },
    ];

    const { verdict, missingFields } = applyRoutingPolicy({
      extractedDoc,
      discrepancyFlags,
      evidenceCompleteProb,
      executionRiskScore,
      escalationTier,
      readyForDispatchProb,
    });

    return NextResponse.json({
      verdict,
      decisions,
      missingFields,
      evidenceCompleteProb,
      executionRiskScore,
      escalationTier,
      readyForDispatchProb,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
