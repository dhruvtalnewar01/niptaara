"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  DiscrepancyFlag,
  ExtractedDoc,
  NiptaaraCaseRecord,
} from "@/types/case";

interface PrismGateCardProps {
  extractedDoc: ExtractedDoc | null;
  discrepancyFlags: DiscrepancyFlag[];
  prismResult: NonNullable<NiptaaraCaseRecord["prismResult"]> | null;
  prismLatencyMs?: number;
  isGeneratingPacket: boolean;
  hasGeneratedPacket: boolean;
  onGeneratePacket: (clarifications?: Record<string, string>) => void;
}

function formatTierLabel(rawTier: string): string {
  switch (rawTier) {
    case "customer_support":
      return "Customer Support";
    case "nodal_officer":
      return "Nodal Officer";
    case "regulatory_ombudsman":
      return "Regulatory Ombudsman";
    case "consumer_portal":
      return "Consumer Portal (CPA 2019)";
    case "other":
      return "Manual Review / Other";
    default:
      return rawTier.replace(/_/g, " ");
  }
}

export default function PrismGateCard({
  extractedDoc,
  discrepancyFlags,
  prismResult,
  prismLatencyMs,
  isGeneratingPacket,
  hasGeneratedPacket,
  onGeneratePacket,
}: PrismGateCardProps) {
  const [providerName, setProviderName] = useState("");
  const [accountOrPolicyId, setAccountOrPolicyId] = useState("");
  const [invoiceOrRefNo, setInvoiceOrRefNo] = useState("");
  const [billedAmountInr, setBilledAmountInr] = useState("");
  const [dueDateIso, setDueDateIso] = useState("");
  const [escalationEmail, setEscalationEmail] = useState("");
  const [contradictionNotes, setContradictionNotes] = useState("");
  const [confirmedHoldOverride, setConfirmedHoldOverride] = useState(false);

  useEffect(() => {
    setProviderName(extractedDoc?.providerName ?? "");
    setAccountOrPolicyId(extractedDoc?.accountOrPolicyId ?? "");
    setInvoiceOrRefNo(extractedDoc?.invoiceOrRefNo ?? "");
    setBilledAmountInr(
      extractedDoc?.billedAmountInr !== null &&
        extractedDoc?.billedAmountInr !== undefined
        ? String(extractedDoc.billedAmountInr)
        : ""
    );
    setDueDateIso(extractedDoc?.dueDateIso ?? "");
    setEscalationEmail(extractedDoc?.escalationEmails?.[0] ?? "");
    setConfirmedHoldOverride(false);
    setContradictionNotes("");
  }, [extractedDoc, prismResult?.verdict, discrepancyFlags.length]);

  const missingFieldSet = useMemo(() => {
    const set = new Set<string>(prismResult?.missingFields ?? []);
    if (!extractedDoc?.providerName) set.add("providerName");
    if (!extractedDoc?.accountOrPolicyId) set.add("accountOrPolicyId");
    if (!extractedDoc?.invoiceOrRefNo) set.add("invoiceOrRefNo");
    if (
      extractedDoc?.billedAmountInr === null ||
      extractedDoc?.billedAmountInr === undefined ||
      extractedDoc.billedAmountInr <= 0
    ) {
      set.add("billedAmountInr");
    }
    if (!extractedDoc?.dueDateIso) set.add("dueDateIso");
    return set;
  }, [extractedDoc, prismResult?.missingFields]);

  const flaggedFieldSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of discrepancyFlags) {
      set.add(f.field);
    }
    return set;
  }, [discrepancyFlags]);

  if (!prismResult) {
    return null;
  }

  const verdict = prismResult.verdict;
  const needsClarification =
    verdict === "CLARIFY_REQUIRED" || verdict === "HUMAN_ESCALATION_HOLD";

  const showProviderInput =
    missingFieldSet.has("providerName") || flaggedFieldSet.has("providerName");
  const showAccountInput =
    missingFieldSet.has("accountOrPolicyId") ||
    flaggedFieldSet.has("accountOrPolicyId");
  const showInvoiceInput =
    missingFieldSet.has("invoiceOrRefNo") ||
    flaggedFieldSet.has("invoiceOrRefNo");
  const showAmountInput =
    missingFieldSet.has("billedAmountInr") ||
    flaggedFieldSet.has("billedAmountInr");
  const showDueDateInput =
    missingFieldSet.has("dueDateIso") || flaggedFieldSet.has("dueDateIso");
  const showEmailInput =
    !extractedDoc?.escalationEmails ||
    extractedDoc.escalationEmails.length === 0;

  const hasBlockingFlag = discrepancyFlags.some(
    (f) => f.severity === "blocking"
  );

  const missingRequiredInputsFilled =
    (!showProviderInput || providerName.trim().length > 0) &&
    (!showAccountInput || accountOrPolicyId.trim().length > 0) &&
    (!showInvoiceInput || invoiceOrRefNo.trim().length > 0) &&
    (!showAmountInput || Number(billedAmountInr) > 0) &&
    (!showDueDateInput || dueDateIso.trim().length > 0);

  const canSubmitClarified =
    !isGeneratingPacket &&
    missingRequiredInputsFilled &&
    (!hasBlockingFlag || confirmedHoldOverride);

  const tierDecision = prismResult.decisions?.find(
    (d) => d.questionId === "escalation_tier"
  );
  const tierProb = tierDecision?.probability ?? 0;

  const riskPercent = Math.min(
    100,
    Math.max(0, (prismResult.executionRiskScore / 5) * 100)
  );
  const riskBarColor =
    prismResult.executionRiskScore >= 4
      ? "bg-[#991B1B]"
      : prismResult.executionRiskScore >= 2.5
        ? "bg-[#92400E]"
        : "bg-[#065F46]";

  const verdictBannerStyle =
    verdict === "AUTO_READY"
      ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
      : verdict === "CLARIFY_REQUIRED"
        ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
        : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]";

  const VerdictIcon =
    verdict === "AUTO_READY"
      ? ShieldCheck
      : verdict === "CLARIFY_REQUIRED"
        ? AlertTriangle
        : ShieldAlert;

  const verdictHeadline =
    verdict === "AUTO_READY"
      ? "Evidence verified and cleared for execution packet drafting."
      : verdict === "CLARIFY_REQUIRED"
        ? missingFieldSet.size > 0
          ? "Missing mandatory administrative fields detected. Confirm fields below before drafting."
          : "Prism readiness fell below automatic dispatch threshold. Review details and confirm below before drafting."
        : "Execution hold triggered due to cross-modal contradiction or high risk score. Review and confirm corrections below.";

  const handleConfirmAndGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitClarified) return;

    const payload: Record<string, string> = {};
    if (providerName.trim()) payload.providerName = providerName.trim();
    if (accountOrPolicyId.trim()) {
      payload.accountOrPolicyId = accountOrPolicyId.trim();
    }
    if (invoiceOrRefNo.trim()) payload.invoiceOrRefNo = invoiceOrRefNo.trim();
    if (billedAmountInr.trim()) payload.billedAmountInr = billedAmountInr.trim();
    if (dueDateIso.trim()) payload.dueDateIso = dueDateIso.trim();
    if (escalationEmail.trim()) payload.escalationEmail = escalationEmail.trim();
    if (contradictionNotes.trim()) {
      payload.contradictionResolution = contradictionNotes.trim();
    }
    if (confirmedHoldOverride) {
      payload.humanHoldConfirmed = "Confirmed by user after reviewing discrepancy flags";
    }

    onGeneratePacket(payload);
  };

  const hasClarificationInputs =
    showProviderInput ||
    showAccountInput ||
    showInvoiceInput ||
    showAmountInput ||
    showDueDateInput ||
    showEmailInput ||
    discrepancyFlags.length > 0 ||
    hasBlockingFlag;

  return (
    <section className="glass-card glass-interactive rounded-[8px] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="glass-badge border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81]">
            02
          </span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
              Calibrated Execution-Risk Gate
            </h2>
            <p className="text-xs text-[#64748B]">
              Sarvam Prism decision probabilities and deterministic routing policy
            </p>
          </div>
        </div>

        {prismLatencyMs ? (
          <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
            Prism {prismLatencyMs} ms
          </span>
        ) : null}
      </div>

      {/* Top Semantic Verdict Banner */}
      <div
        className={`glass-panel-sub glass-interactive rounded-[6px] border p-3.5 ${verdictBannerStyle}`}
      >
        <div className="flex items-start gap-2.5">
          <VerdictIcon className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="glass-badge border border-current/25 bg-white/85 px-2 py-0.5 font-mono text-xs font-semibold tracking-wide">
                {verdict}
              </span>
              <span className="font-mono text-xs font-medium">
                Tier: {formatTierLabel(prismResult.escalationTier)}
              </span>
            </div>
            <p className="text-[13px] font-medium leading-snug">
              {verdictHeadline}
            </p>
          </div>
        </div>
      </div>

      {/* 4 Horizontal 6px Calibrated Probability / Score Bars */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {/* 1. Evidence Complete */}
        <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#334155]">Evidence Complete</span>
            <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
              {(prismResult.evidenceCompleteProb * 100).toFixed(1)}%
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
            <div
              className={`h-full rounded-[6px] transition-all duration-200 ${
                prismResult.evidenceCompleteProb >= 0.75
                  ? "bg-[#065F46]"
                  : "bg-[#92400E]"
              }`}
              style={{
                width: `${Math.round(prismResult.evidenceCompleteProb * 100)}%`,
              }}
            />
          </div>
        </div>

        {/* 2. Execution Risk (1-5) */}
        <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#334155]">
              Execution Risk (1-5)
            </span>
            <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
              {prismResult.executionRiskScore.toFixed(2)} / 5.00
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
            <div
              className={`h-full rounded-[6px] transition-all duration-200 ${riskBarColor}`}
              style={{ width: `${riskPercent}%` }}
            />
          </div>
        </div>

        {/* 3. Escalation Tier */}
        <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#334155]">Escalation Tier</span>
            <span className="truncate font-mono font-semibold text-[#0F4C81] tabular-nums">
              {formatTierLabel(prismResult.escalationTier)} (
              {(tierProb * 100).toFixed(1)}%)
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
            <div
              className="h-full rounded-[6px] bg-[#0F4C81] transition-all duration-200"
              style={{ width: `${Math.max(6, Math.round(tierProb * 100))}%` }}
            />
          </div>
        </div>

        {/* 4. Dispatch Readiness */}
        <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#334155]">
              Dispatch Readiness
            </span>
            <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
              {(prismResult.readyForDispatchProb * 100).toFixed(1)}%
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
            <div
              className={`h-full rounded-[6px] transition-all duration-200 ${
                prismResult.readyForDispatchProb >= 0.75
                  ? "bg-[#065F46]"
                  : "bg-[#92400E]"
              }`}
              style={{
                width: `${Math.round(prismResult.readyForDispatchProb * 100)}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Inline Clarification / Hold Resolution Form OR Direct Execute CTA */}
      {needsClarification ? (
        <form
          onSubmit={handleConfirmAndGenerate}
          className="glass-panel-sub glass-interactive rounded-[6px] p-4 space-y-3.5"
        >
          {hasClarificationInputs && (
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Required Clarifications &amp; Field Confirmation
              </h3>
              <span className="font-mono text-[11px] text-[#64748B]">
                Mandatory before drafting
              </span>
            </div>
          )}

          {/* Quick resolution buttons for any cross-modal discrepancy */}
          {discrepancyFlags.length > 0 && (
            <div className="space-y-2">
              {discrepancyFlags.map((flag, idx) => (
                <div
                  key={`${flag.code}-${idx}`}
                  className="rounded-[6px] border border-slate-200 bg-white/85 p-2.5 text-xs space-y-1.5"
                >
                  <div className="font-semibold text-[#0F172A]">
                    Resolve {flag.code} ({flag.field})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {flag.documentValue && (
                      <button
                        type="button"
                        onClick={() => {
                          if (flag.field === "billedAmountInr") {
                            setBilledAmountInr(flag.documentValue ?? "");
                          } else if (flag.field === "dueDateIso") {
                            setDueDateIso(flag.documentValue ?? "");
                          } else if (flag.field === "accountOrPolicyId") {
                            setAccountOrPolicyId(flag.documentValue ?? "");
                          } else if (flag.field === "invoiceOrRefNo") {
                            setInvoiceOrRefNo(flag.documentValue ?? "");
                          }
                        }}
                        className="glass-btn-secondary px-2 py-1 font-mono text-[11px]"
                      >
                        Use Document: {flag.documentValue}
                      </button>
                    )}
                    {flag.voiceValue && (
                      <button
                        type="button"
                        onClick={() => {
                          if (flag.field === "billedAmountInr") {
                            setBilledAmountInr(flag.voiceValue ?? "");
                          } else if (flag.field === "dueDateIso") {
                            setDueDateIso(flag.voiceValue ?? "");
                          } else if (flag.field === "accountOrPolicyId") {
                            setAccountOrPolicyId(flag.voiceValue ?? "");
                          } else if (flag.field === "invoiceOrRefNo") {
                            setInvoiceOrRefNo(flag.voiceValue ?? "");
                          }
                        }}
                        className="glass-btn-secondary px-2 py-1 font-mono text-[11px]"
                      >
                        Use Voice: {flag.voiceValue}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {showProviderInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-provider"
                  className="text-xs font-medium text-[#334155]"
                >
                  Provider Name *
                </label>
                <input
                  id="clarify-provider"
                  type="text"
                  required
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  placeholder="e.g., Bharti Airtel Ltd / HDFC Bank"
                  className="glass-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}

            {showAccountInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-account"
                  className="text-xs font-medium text-[#334155]"
                >
                  Account / Policy ID *
                </label>
                <input
                  id="clarify-account"
                  type="text"
                  required
                  value={accountOrPolicyId}
                  onChange={(e) => setAccountOrPolicyId(e.target.value)}
                  placeholder="e.g., AIR-POST-9820411782"
                  className="glass-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}

            {showInvoiceInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-invoice"
                  className="text-xs font-medium text-[#334155]"
                >
                  Invoice / Reference / UTR No *
                </label>
                <input
                  id="clarify-invoice"
                  type="text"
                  required
                  value={invoiceOrRefNo}
                  onChange={(e) => setInvoiceOrRefNo(e.target.value)}
                  placeholder="e.g., INV-MH-2026-0847291"
                  className="glass-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}

            {showAmountInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-amount"
                  className="text-xs font-medium text-[#334155]"
                >
                  Verified Disputed Amount (INR) *
                </label>
                <input
                  id="clarify-amount"
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={billedAmountInr}
                  onChange={(e) => setBilledAmountInr(e.target.value)}
                  placeholder="e.g., 4299"
                  className="glass-input w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            )}

            {showDueDateInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-duedate"
                  className="text-xs font-medium text-[#334155]"
                >
                  Due / Transaction Date (YYYY-MM-DD) *
                </label>
                <input
                  id="clarify-duedate"
                  type="text"
                  required
                  value={dueDateIso}
                  onChange={(e) => setDueDateIso(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="glass-input w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            )}

            {showEmailInput && (
              <div className="space-y-1">
                <label
                  htmlFor="clarify-email"
                  className="text-xs font-medium text-[#334155]"
                >
                  Nodal / Grievance Email (Optional)
                </label>
                <input
                  id="clarify-email"
                  type="email"
                  value={escalationEmail}
                  onChange={(e) => setEscalationEmail(e.target.value)}
                  placeholder="nodalofficer@provider.in"
                  className="glass-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}
          </div>

          {hasBlockingFlag && (
            <div className="space-y-2 rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] p-3">
              <div className="space-y-1">
                <label
                  htmlFor="clarify-note"
                  className="text-xs font-medium text-[#991B1B]"
                >
                  Reconciliation Note (Optional)
                </label>
                <input
                  id="clarify-note"
                  type="text"
                  value={contradictionNotes}
                  onChange={(e) => setContradictionNotes(e.target.value)}
                  placeholder="Explain why the confirmed value overrides the spoken mismatch"
                  className="glass-input w-full px-3 py-1.5 text-xs"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-[#991B1B]">
                <input
                  type="checkbox"
                  checked={confirmedHoldOverride}
                  onChange={(e) => setConfirmedHoldOverride(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-[4px] border-[#991B1B] accent-[#0F4C81]"
                />
                <span>
                  I confirm that the values entered above match the primary
                  documentary evidence and authorize generating the escalation
                  packet.
                </span>
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmitClarified}
            className="glass-btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold"
          >
            {isGeneratingPacket ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Drafting &amp; Auditing Execution Packet...</span>
              </>
            ) : (
              <>
                <CheckSquare className="h-4 w-4" strokeWidth={1.75} />
                <span>Confirm Corrections &amp; Generate Packet</span>
              </>
            )}
          </button>
        </form>
      ) : (
        <button
          type="button"
          disabled={isGeneratingPacket}
          onClick={() => onGeneratePacket()}
          className="glass-btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold"
        >
          {isGeneratingPacket ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              <span>Drafting &amp; Auditing Execution Packet...</span>
            </>
          ) : (
            <>
              <span>
                {hasGeneratedPacket
                  ? "Regenerate Audited Execution Packet"
                  : "Generate Audited Execution Packet"}
              </span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </>
          )}
        </button>
      )}
    </section>
  );
}
