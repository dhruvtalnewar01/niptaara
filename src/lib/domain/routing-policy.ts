import type {
  DiscrepancyFlag,
  ExtractedDoc,
  RoutingVerdict,
} from "@/types/case";

export interface RoutingPolicyInput {
  extractedDoc: ExtractedDoc;
  discrepancyFlags: DiscrepancyFlag[];
  evidenceCompleteProb: number;
  executionRiskScore: number;
  escalationTier: string;
  readyForDispatchProb: number;
}

export interface RoutingPolicyDecision {
  verdict: RoutingVerdict;
  missingFields: string[];
}

/**
 * Checks mandatory extracted document fields required before formal dispute dispatch.
 */
export function evaluateMissingFields(doc: ExtractedDoc): string[] {
  const missing: string[] = [];

  if (!doc.providerName || !doc.providerName.trim()) {
    missing.push("providerName");
  }
  if (!doc.accountOrPolicyId || !doc.accountOrPolicyId.trim()) {
    missing.push("accountOrPolicyId");
  }
  if (!doc.invoiceOrRefNo || !doc.invoiceOrRefNo.trim()) {
    missing.push("invoiceOrRefNo");
  }
  if (
    doc.billedAmountInr === null ||
    typeof doc.billedAmountInr !== "number" ||
    !Number.isFinite(doc.billedAmountInr) ||
    doc.billedAmountInr <= 0
  ) {
    missing.push("billedAmountInr");
  }
  if (!doc.dueDateIso || !doc.dueDateIso.trim()) {
    missing.push("dueDateIso");
  }

  return missing;
}

/**
 * Applies deterministic Niptaara execution-risk thresholds over Sarvam Prism
 * probabilities, missing mandatory fields, and cross-modal discrepancy flags.
 */
export function applyRoutingPolicy(
  input: RoutingPolicyInput
): RoutingPolicyDecision {
  const missingFields = evaluateMissingFields(input.extractedDoc);
  const hasBlockingDiscrepancy = input.discrepancyFlags.some(
    (flag) => flag.severity === "blocking"
  );
  const normalizedTier = input.escalationTier.trim().toLowerCase();

  if (
    hasBlockingDiscrepancy ||
    input.executionRiskScore >= 4 ||
    normalizedTier === "other"
  ) {
    return {
      verdict: "HUMAN_ESCALATION_HOLD",
      missingFields,
    };
  }

  if (
    missingFields.length > 0 ||
    input.evidenceCompleteProb < 0.75 ||
    input.readyForDispatchProb < 0.75 ||
    input.discrepancyFlags.length > 0
  ) {
    return {
      verdict: "CLARIFY_REQUIRED",
      missingFields,
    };
  }

  if (
    input.evidenceCompleteProb >= 0.75 &&
    input.readyForDispatchProb >= 0.75 &&
    input.discrepancyFlags.length === 0 &&
    missingFields.length === 0 &&
    input.executionRiskScore < 4
  ) {
    return {
      verdict: "AUTO_READY",
      missingFields,
    };
  }

  return {
    verdict: "CLARIFY_REQUIRED",
    missingFields,
  };
}
