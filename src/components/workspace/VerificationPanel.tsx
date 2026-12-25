"use client";

import React, { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Scale,
} from "lucide-react";
import type {
  DiscrepancyFlag,
  ExtractedDoc,
  StatutoryRuleMatch,
} from "@/types/case";

interface VerificationPanelProps {
  extractedDoc: ExtractedDoc | null;
  voiceTranscript: string;
  discrepancyFlags: DiscrepancyFlag[];
  matchedRules: Array<
    Omit<StatutoryRuleMatch, "requiredFields" | "evidenceChecklist"> & {
      requiredFields?: string[];
      evidenceChecklist?: string[];
    }
  >;
  docLatencyMs?: number;
  retrieveLatencyMs?: number;
  isLoadingRules?: boolean;
}

export function formatInrAmount(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "--";
  }
  const hasDecimals = Math.abs(amount % 1) > 0.001;
  return `INR ${amount.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatDocCategory(cat: ExtractedDoc["documentType"] | undefined): string {
  switch (cat) {
    case "telecom_bill":
      return "Telecom Bill";
    case "utility_bill":
      return "Utility Bill";
    case "bank_statement":
      return "Bank Statement";
    case "insurance_claim":
      return "Insurance Claim";
    case "notice":
      return "Legal / Service Notice";
    default:
      return "General Document";
  }
}

function formatAuthorityLabel(authority: string): string {
  return authority === "CPA_2019" ? "CPA 2019" : authority;
}

export default function VerificationPanel({
  extractedDoc,
  voiceTranscript,
  discrepancyFlags,
  matchedRules,
  docLatencyMs,
  retrieveLatencyMs,
  isLoadingRules = false,
}: VerificationPanelProps) {
  const [clausesOpen, setClausesOpen] = useState(true);
  const [lineItemsOpen, setLineItemsOpen] = useState(false);

  const hasDocFields = Boolean(
    extractedDoc &&
      (extractedDoc.providerName ||
        extractedDoc.accountOrPolicyId ||
        extractedDoc.invoiceOrRefNo ||
        extractedDoc.billedAmountInr !== null ||
        extractedDoc.dueDateIso ||
        extractedDoc.escalationEmails.length > 0 ||
        extractedDoc.rawProvenancePages.length > 0)
  );

  const kvEntries = [
    {
      label: "Provider",
      value: extractedDoc?.providerName ?? "--",
      missing: !extractedDoc?.providerName,
    },
    {
      label: "Account / Policy ID",
      value: extractedDoc?.accountOrPolicyId ?? "--",
      missing: !extractedDoc?.accountOrPolicyId,
    },
    {
      label: "Invoice / Ref",
      value: extractedDoc?.invoiceOrRefNo ?? "--",
      missing: !extractedDoc?.invoiceOrRefNo,
    },
    {
      label: "Amount INR",
      value: formatInrAmount(extractedDoc?.billedAmountInr),
      missing:
        extractedDoc?.billedAmountInr === null ||
        extractedDoc?.billedAmountInr === undefined,
    },
    {
      label: "Due Date",
      value: extractedDoc?.dueDateIso ?? "--",
      missing: !extractedDoc?.dueDateIso,
    },
    {
      label: "Escalation Email",
      value:
        extractedDoc && extractedDoc.escalationEmails.length > 0
          ? extractedDoc.escalationEmails.join(", ")
          : "--",
      missing: !extractedDoc || extractedDoc.escalationEmails.length === 0,
    },
    {
      label: "Provenance Pages",
      value:
        extractedDoc && extractedDoc.rawProvenancePages.length > 0
          ? extractedDoc.rawProvenancePages.map((p) => `Page ${p}`).join(", ")
          : "--",
      missing: !extractedDoc || extractedDoc.rawProvenancePages.length === 0,
    },
    {
      label: "Billing Period",
      value: extractedDoc?.billingPeriod ?? "--",
      missing: !extractedDoc?.billingPeriod,
    },
  ];

  return (
    <section className="glass-card glass-interactive rounded-[8px] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="glass-badge border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81]">
            01
          </span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
              Extracted Evidence &amp; Cross-Modal Diff
            </h2>
            <p className="text-xs text-[#64748B]">
              Sarvam Vision structured extraction, deterministic diff check, and
              statutory vector retrieval
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {extractedDoc && (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 text-xs font-medium text-[#334155]">
              <FileSearch
                className="mr-1 h-3.5 w-3.5 text-[#0F4C81]"
                strokeWidth={1.75}
              />
              {formatDocCategory(extractedDoc.documentType)}
            </span>
          )}
          {docLatencyMs ? (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
              Doc AI {docLatencyMs} ms
            </span>
          ) : null}
          {retrieveLatencyMs ? (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
              Retrieve {retrieveLatencyMs} ms
            </span>
          ) : null}
        </div>
      </div>

      {/* Document Fields 2-Column Grid */}
      {!hasDocFields && (
        <div className="glass-panel-sub glass-interactive rounded-[6px] border border-slate-200 px-3.5 py-2.5 text-xs text-[#334155]">
          No uploaded document fields detected yet. Missing mandatory fields will
          require inline clarification in Stage 2 before packet dispatch.
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {kvEntries.map((item) => (
          <div
            key={item.label}
            className="glass-panel-sub glass-interactive rounded-[6px] px-3 py-2.5"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              {item.label}
            </div>
            <div
              className={`mt-1 break-all font-mono text-[13px] font-medium tabular-nums ${
                item.missing ? "text-[#92400E]" : "text-[#0F172A]"
              }`}
            >
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Optional Itemized Line Items */}
      {extractedDoc && extractedDoc.lineItems.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setLineItemsOpen((prev) => !prev)}
            className="glass-btn-secondary flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[#334155]"
          >
            <span>
              Extracted Line Items ({extractedDoc.lineItems.length})
            </span>
            {lineItemsOpen ? (
              <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          {lineItemsOpen && (
            <div className="glass-panel-sub rounded-[6px] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-[#64748B]">
                    <th className="px-3 py-2 font-semibold">Line Item</th>
                    <th className="px-3 py-2 text-right font-semibold">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {extractedDoc.lineItems.map((li, idx) => (
                    <tr
                      key={`${li.description}-${idx}`}
                      className="glass-table-row"
                    >
                      <td className="px-3 py-2 text-[#0F172A]">
                        {li.description}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatInrAmount(li.amountInr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Cross-Modal Discrepancy Flags */}
      {discrepancyFlags.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#334155]">
            Cross-Modal Verification Flags ({discrepancyFlags.length})
          </h3>
          <div className="space-y-2">
            {discrepancyFlags.map((flag, idx) => {
              const isBlocking = flag.severity === "blocking";
              return (
                <div
                  key={`${flag.code}-${flag.field}-${idx}`}
                  role="alert"
                  className={`glass-panel-sub glass-interactive rounded-[6px] border p-3 ${
                    isBlocking
                      ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                      : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {isBlocking ? (
                      <AlertOctagon
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                      />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="glass-badge border border-current/25 bg-white/80 px-2 py-0.5 font-mono text-[11px] font-semibold">
                          {flag.code}
                        </span>
                        <span className="font-mono text-[11px] font-semibold uppercase">
                          {flag.severity}
                        </span>
                        <span className="font-mono text-[11px]">
                          field: {flag.field}
                        </span>
                      </div>
                      <p className="text-[13px] font-medium leading-snug">
                        {flag.explanation}
                      </p>
                      <div className="grid grid-cols-1 gap-2 pt-0.5 font-mono text-xs tabular-nums sm:grid-cols-2">
                        <div className="rounded-[6px] border border-current/15 bg-white/75 px-2.5 py-1.5">
                          <span className="block text-[10px] uppercase tracking-wider opacity-75">
                            Voice / Complaint Value
                          </span>
                          <span className="font-semibold">
                            {flag.voiceValue ?? "--"}
                          </span>
                        </div>
                        <div className="rounded-[6px] border border-current/15 bg-white/75 px-2.5 py-1.5">
                          <span className="block text-[10px] uppercase tracking-wider opacity-75">
                            Document Value
                          </span>
                          <span className="font-semibold">
                            {flag.documentValue ?? "--"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        hasDocFields &&
        voiceTranscript.trim().length > 0 && (
          <div className="glass-panel-sub glass-interactive rounded-[6px] border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                Cross-modal verification passed: spoken values match extracted
                document evidence.
              </span>
            </div>
          </div>
        )
      )}

      {/* Collapsible Matched Statutory Clauses Accordion */}
      <div className="space-y-2 pt-1">
        <button
          type="button"
          onClick={() => setClausesOpen((prev) => !prev)}
          aria-expanded={clausesOpen}
          className="glass-btn-secondary flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm font-semibold text-[#0F172A]"
        >
          <span className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#0F4C81]" strokeWidth={1.75} />
            <span>
              Matched Statutory Clauses ({matchedRules.length})
            </span>
          </span>
          {clausesOpen ? (
            <ChevronUp className="h-4 w-4 text-[#334155]" strokeWidth={1.75} />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#334155]" strokeWidth={1.75} />
          )}
        </button>

        {clausesOpen && (
          <div className="space-y-2.5">
            {isLoadingRules ? (
              <div className="space-y-2">
                <div className="h-20 animate-pulse rounded-[6px] bg-slate-200/80" />
                <div className="h-20 animate-pulse rounded-[6px] bg-slate-200/80" />
              </div>
            ) : matchedRules.length === 0 ? (
              <div className="glass-panel-sub rounded-[6px] p-3 text-xs text-[#64748B]">
                Run &quot;Verify &amp; Run Risk Gate&quot; to retrieve matching
                TRAI, RBI, IRDAI, and CPA 2019 statutory rules.
              </div>
            ) : (
              matchedRules.map((rule) => (
                <article
                  key={rule.ruleId}
                  className="glass-panel-sub glass-interactive rounded-[6px] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="glass-badge border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F4C81]">
                        {formatAuthorityLabel(rule.authority)}
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B]">
                        {rule.ruleId}
                      </span>
                    </div>
                    <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] font-medium text-[#0F172A] tabular-nums">
                      sim {rule.similarityScore.toFixed(3)}
                    </span>
                  </div>

                  <h4 className="text-[13px] font-semibold text-[#0F172A]">
                    {rule.title}
                  </h4>
                  <p className="text-xs leading-relaxed text-[#334155]">
                    {rule.clauseText}
                  </p>

                  {rule.evidenceChecklist && rule.evidenceChecklist.length > 0 && (
                    <div className="border-t border-slate-200/75 pt-2">
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        Required Evidence Checklist
                      </div>
                      <ul className="space-y-1">
                        {rule.evidenceChecklist.map((checkItem, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-xs text-[#334155]"
                          >
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]"
                              strokeWidth={1.75}
                            />
                            <span>{checkItem}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
