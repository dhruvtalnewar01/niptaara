import type { AuditResult, DiscrepancyFlag, ExecutionPacket, RoutingVerdict } from "@/types/case";
import { isVerifiedExternalEmail } from "@/lib/domain/exporters";

export interface ExportEligibilityInput {
  verdict: RoutingVerdict | null | undefined;
  discrepancyFlags: DiscrepancyFlag[];
  packet: ExecutionPacket | null | undefined;
  auditResult: AuditResult | null | undefined;
  activeRevision: number;
  approvedRevision: number | null | undefined;
  recipientEmails?: string[];
}

export interface ExportEligibilityDecision {
  canPreviewReadOnly: boolean;
  canExportExternalReady: boolean;
  canOpenMailtoWithRecipient: boolean;
  canPlayPositiveApprovalAudio: boolean;
  verifiedRecipients: string[];
  blockingReasons: string[];
}

/**
 * Single authoritative eligibility policy governing copy, download, mailto,
 * re-export, and positive spoken approval briefing across legacy cases and v2 tasks.
 */
export function evaluateExportEligibility(
  input: ExportEligibilityInput
): ExportEligibilityDecision {
  const blockingReasons: string[] = [];
  const hasPacket = Boolean(input.packet && input.packet.emailBody?.trim());

  if (!hasPacket) {
    blockingReasons.push("Draft artifact has not been generated yet.");
  }

  const blockingFlags = input.discrepancyFlags.filter((f) => f.severity === "blocking");
  if (blockingFlags.length > 0) {
    blockingReasons.push(
      `Unresolved blocking contradiction (${blockingFlags.map((f) => f.code).join(", ")}).`
    );
  }

  if (input.verdict === "HUMAN_ESCALATION_HOLD") {
    blockingReasons.push("Routing gate placed this item on contradiction hold.");
  } else if (input.verdict !== "AUTO_READY") {
    blockingReasons.push("Risk and completeness check has not completed.");
  }

  if (!input.auditResult) {
    blockingReasons.push("Factual audit has not run on the current draft.");
  } else if (!input.auditResult.passed) {
    blockingReasons.push("Factual audit flagged unverified figures or identifiers.");
  }

  if (
    input.approvedRevision !== null &&
    input.approvedRevision !== undefined &&
    input.approvedRevision !== input.activeRevision
  ) {
    blockingReasons.push(
      `Draft inputs changed since revision ${input.approvedRevision}; re-verify revision ${input.activeRevision}.`
    );
  }

  const verifiedRecipients = (input.recipientEmails ?? []).filter(isVerifiedExternalEmail);
  const canExportExternalReady = hasPacket && blockingReasons.length === 0;

  return {
    canPreviewReadOnly: hasPacket,
    canExportExternalReady,
    canOpenMailtoWithRecipient: canExportExternalReady && verifiedRecipients.length > 0,
    canPlayPositiveApprovalAudio: canExportExternalReady,
    verifiedRecipients,
    blockingReasons,
  };
}
