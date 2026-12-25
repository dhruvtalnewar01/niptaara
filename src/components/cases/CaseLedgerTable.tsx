"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Filter,
  FolderOpen,
  Mail,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { downloadBlobFile } from "@/components/workspace/ExecutionPacketPanel";
import { formatInrAmount } from "@/components/workspace/VerificationPanel";
import {
  buildEmlContent,
  buildIcsContent,
  buildMailtoHref,
} from "@/lib/domain/exporters";
import {
  INDIC_LANGUAGES,
  type NiptaaraCaseRecord,
  type RegulatoryAuthority,
  type RoutingVerdict,
} from "@/types/case";

interface CaseLedgerTableProps {
  cases: NiptaaraCaseRecord[];
  isLoading: boolean;
  onDeleteCase: (id: string) => Promise<void>;
}

type VerdictFilter = "ALL" | RoutingVerdict;
type AuthorityFilter = "ALL" | RegulatoryAuthority;

const VERDICT_OPTIONS: Array<{ value: VerdictFilter; label: string }> = [
  { value: "ALL", label: "All Verdicts" },
  { value: "AUTO_READY", label: "AUTO_READY" },
  { value: "CLARIFY_REQUIRED", label: "CLARIFY_REQUIRED" },
  { value: "HUMAN_ESCALATION_HOLD", label: "HUMAN_ESCALATION_HOLD" },
];

const AUTHORITY_OPTIONS: Array<{ value: AuthorityFilter; label: string }> = [
  { value: "ALL", label: "All Authorities" },
  { value: "TRAI", label: "TRAI" },
  { value: "RBI", label: "RBI" },
  { value: "IRDAI", label: "IRDAI" },
  { value: "CPA_2019", label: "CPA 2019" },
];

function formatCreatedDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function getVerdictBadgeStyle(verdict: RoutingVerdict | undefined): string {
  switch (verdict) {
    case "AUTO_READY":
      return "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]";
    case "CLARIFY_REQUIRED":
      return "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]";
    case "HUMAN_ESCALATION_HOLD":
      return "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]";
    default:
      return "border-slate-200 bg-slate-100 text-[#334155]";
  }
}

export default function CaseLedgerTable({
  cases,
  isLoading,
  onDeleteCase,
}: CaseLedgerTableProps) {
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [authorityFilter, setAuthorityFilter] =
    useState<AuthorityFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? null,
    [cases, selectedCaseId]
  );

  useEffect(() => {
    if (!selectedCase) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedCaseId(null);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedCase]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((item) => {
      if (verdictFilter !== "ALL") {
        if (item.prismResult?.verdict !== verdictFilter) return false;
      }
      if (authorityFilter !== "ALL") {
        const hasAuth = item.matchedRules.some(
          (r) => r.authority === authorityFilter
        );
        if (!hasAuth) return false;
      }
      if (q) {
        const hay = [
          item.id,
          item.sourceFileName,
          item.extractedDoc?.providerName ?? "",
          item.extractedDoc?.invoiceOrRefNo ?? "",
          item.extractedDoc?.accountOrPolicyId ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cases, verdictFilter, authorityFilter, searchQuery]);

  const handleConfirmDelete = async (id: string) => {
    setIsDeleting(true);
    try {
      await onDeleteCase(id);
      if (selectedCaseId === id) {
        setSelectedCaseId(null);
      }
      setConfirmDeleteId(null);
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="glass-card rounded-[8px] p-6 space-y-3">
        <div className="h-10 animate-pulse rounded-[6px] bg-slate-200/80" />
        <div className="h-12 animate-pulse rounded-[6px] bg-slate-200/80" />
        <div className="h-12 animate-pulse rounded-[6px] bg-slate-200/80" />
      </div>
    );
  }

  if (cases.length === 0) {
    return (
      <section className="glass-card glass-interactive rounded-[8px] p-10 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[6px] border border-slate-200 bg-white/90 text-[#0F4C81]">
          <FolderOpen className="h-6 w-6" strokeWidth={1.75} />
        </div>
        <div className="mx-auto max-w-md space-y-1.5">
          <h2 className="text-[18px] font-semibold text-[#0F172A]">
            No Saved Cases Yet
          </h2>
          <p className="text-sm leading-relaxed text-[#334155]">
            Cases processed in the workbench are stored locally in your
            browser&apos;s IndexedDB ledger for instant inspection and
            re-export.
          </p>
        </div>
        <div>
          <Link
            href="/workspace"
            className="glass-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold"
          >
            <span>Start New Case</span>
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <section className="glass-card glass-interactive rounded-[8px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#334155]">
            <Filter className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
            <span>Filter Saved Cases</span>
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#0F172A] tabular-nums">
              {filteredCases.length} / {cases.length}
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search provider, ref, or ID..."
              aria-label="Search saved cases"
              className="glass-input w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Verdict Filter Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            {VERDICT_OPTIONS.map((opt) => {
              const active = verdictFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setVerdictFilter(opt.value)}
                  className={`px-2.5 py-1 font-mono text-[11px] font-medium ${
                    active
                      ? "glass-btn-primary"
                      : "glass-btn-secondary text-[#334155]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Authority Filter Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            {AUTHORITY_OPTIONS.map((opt) => {
              const active = authorityFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAuthorityFilter(opt.value)}
                  className={`px-2.5 py-1 font-mono text-[11px] font-medium ${
                    active
                      ? "glass-btn-primary"
                      : "glass-btn-secondary text-[#334155]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Filtered Empty State */}
      {filteredCases.length === 0 ? (
        <section className="glass-card glass-interactive rounded-[8px] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-[#334155]">
            No saved cases match your active filter criteria.
          </p>
          <button
            type="button"
            onClick={() => {
              setVerdictFilter("ALL");
              setAuthorityFilter("ALL");
              setSearchQuery("");
            }}
            className="glass-btn-secondary px-3.5 py-1.5 text-xs font-medium"
          >
            Reset Filters
          </button>
        </section>
      ) : (
        /* Dense Tabular Ledger Table */
        <section className="glass-card rounded-[8px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC]/90 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-4 py-3">Case ID</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3 text-right">Amount INR</th>
                  <th className="px-4 py-3">Language</th>
                  <th className="px-4 py-3">Prism Verdict</th>
                  <th className="px-4 py-3">Audit Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/75">
                {filteredCases.map((item) => {
                  const langInfo = INDIC_LANGUAGES.find(
                    (l) => l.code === item.languageCode
                  );
                  const verdict = item.prismResult?.verdict;
                  const auditPassed = item.auditResult?.passed;

                  return (
                    <tr
                      key={item.id}
                      tabIndex={0}
                      onClick={() => {
                        setSelectedCaseId(item.id);
                        setConfirmDeleteId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedCaseId(item.id);
                          setConfirmDeleteId(null);
                        }
                      }}
                      className="glass-table-row cursor-pointer text-[#0F172A] focus:outline-none focus:bg-[#EFF6FF]/60"
                    >
                      <td className="px-4 py-3 font-mono font-medium text-[#0F4C81] tabular-nums">
                        {item.id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0F172A]">
                          {item.extractedDoc?.providerName ||
                            item.sourceFileName ||
                            "Unspecified"}
                        </div>
                        {item.extractedDoc?.invoiceOrRefNo && (
                          <div className="font-mono text-[11px] text-[#64748B]">
                            {item.extractedDoc.invoiceOrRefNo}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatInrAmount(item.extractedDoc?.billedAmountInr)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-[11px] text-[#334155]">
                          {langInfo ? langInfo.nativeName : item.languageCode}{" "}
                          <span className="text-[#64748B]">
                            ({item.languageCode})
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`glass-badge border px-2 py-0.5 font-mono text-[11px] font-semibold ${getVerdictBadgeStyle(
                            verdict
                          )}`}
                        >
                          {verdict ?? "INTAKE_ONLY"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {item.auditResult ? (
                          <span
                            className={`glass-badge border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                              auditPassed
                                ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                                : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                            }`}
                          >
                            {auditPassed ? "AUDIT_PASS" : "AUDIT_WARNING"}
                          </span>
                        ) : (
                          <span className="glass-badge border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-[#64748B]">
                            PENDING
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#334155] tabular-nums">
                        {formatCreatedDate(item.createdAtIso)}
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCaseId(item.id);
                              setConfirmDeleteId(null);
                            }}
                            className="glass-btn-secondary px-2.5 py-1 text-[11px] font-medium"
                          >
                            Inspect
                          </button>
                          <Link
                            href={`/workspace?caseId=${encodeURIComponent(item.id)}`}
                            className="glass-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0F4C81]"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Slide-Over Detail Drawer */}
      {selectedCase && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Case detail inspection drawer"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[2px]"
          onClick={() => {
            setSelectedCaseId(null);
            setConfirmDeleteId(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white/90 backdrop-blur-xl shadow-2xl"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="glass-badge border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81] tabular-nums">
                    {selectedCase.id}
                  </span>
                  {selectedCase.prismResult?.verdict && (
                    <span
                      className={`glass-badge border px-2 py-0.5 font-mono text-[11px] font-semibold ${getVerdictBadgeStyle(
                        selectedCase.prismResult.verdict
                      )}`}
                    >
                      {selectedCase.prismResult.verdict}
                    </span>
                  )}
                </div>
                <h2 className="mt-1 truncate text-base font-semibold text-[#0F172A]">
                  {selectedCase.extractedDoc?.providerName ||
                    selectedCase.sourceFileName}
                </h2>
              </div>

              <button
                type="button"
                aria-label="Close detail drawer"
                onClick={() => {
                  setSelectedCaseId(null);
                  setConfirmDeleteId(null);
                }}
                className="glass-btn-secondary p-2 text-[#334155]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Drawer Scroll Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Primary Action Strip */}
              <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 flex flex-wrap items-center gap-2">
                <Link
                  href={`/workspace?caseId=${encodeURIComponent(selectedCase.id)}`}
                  className="glass-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <span>Reopen in Workspace</span>
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Link>

                {selectedCase.executionPacket && (
                  <>
                    <a
                      href={buildMailtoHref(
                        selectedCase.executionPacket,
                        selectedCase.extractedDoc
                      )}
                      className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                    >
                      <ExternalLink
                        className="h-3.5 w-3.5 text-[#0F4C81]"
                        strokeWidth={1.75}
                      />
                      <span>Open in Email App</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        if (!selectedCase.executionPacket) return;
                        downloadBlobFile(
                          `niptaara-${selectedCase.id.slice(0, 8)}.eml`,
                          buildEmlContent(
                            selectedCase.executionPacket,
                            selectedCase.extractedDoc
                          ),
                          "message/rfc822;charset=utf-8"
                        );
                      }}
                      className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                    >
                      <Download
                        className="h-3.5 w-3.5 text-[#0F4C81]"
                        strokeWidth={1.75}
                      />
                      <span>Download .eml</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!selectedCase.executionPacket) return;
                        downloadBlobFile(
                          `niptaara-${selectedCase.id.slice(0, 8)}.ics`,
                          buildIcsContent(
                            selectedCase.executionPacket,
                            selectedCase.extractedDoc
                          ),
                          "text/calendar;charset=utf-8"
                        );
                      }}
                      className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                    >
                      <CalendarPlus
                        className="h-3.5 w-3.5 text-[#0F4C81]"
                        strokeWidth={1.75}
                      />
                      <span>Download .ics</span>
                    </button>
                  </>
                )}
              </div>

              {/* Extracted Fields Grid */}
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#334155]">
                  <FileText
                    className="h-3.5 w-3.5 text-[#0F4C81]"
                    strokeWidth={1.75}
                  />
                  <span>Extracted Evidence</span>
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    {
                      label: "Provider",
                      value: selectedCase.extractedDoc?.providerName ?? "--",
                    },
                    {
                      label: "Account / Policy ID",
                      value:
                        selectedCase.extractedDoc?.accountOrPolicyId ?? "--",
                    },
                    {
                      label: "Invoice / Ref",
                      value: selectedCase.extractedDoc?.invoiceOrRefNo ?? "--",
                    },
                    {
                      label: "Amount INR",
                      value: formatInrAmount(
                        selectedCase.extractedDoc?.billedAmountInr
                      ),
                    },
                    {
                      label: "Due Date",
                      value: selectedCase.extractedDoc?.dueDateIso ?? "--",
                    },
                    {
                      label: "Source File",
                      value: selectedCase.sourceFileName || "--",
                    },
                  ].map((cell) => (
                    <div
                      key={cell.label}
                      className="glass-panel-sub glass-interactive rounded-[6px] px-3 py-2"
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                        {cell.label}
                      </div>
                      <div className="mt-0.5 break-all font-mono text-xs font-medium text-[#0F172A] tabular-nums">
                        {cell.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Discrepancy Flags */}
              {selectedCase.discrepancyFlags.length > 0 && (
                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#991B1B]">
                    <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>
                      Discrepancy Flags ({selectedCase.discrepancyFlags.length})
                    </span>
                  </h3>
                  <div className="space-y-1.5">
                    {selectedCase.discrepancyFlags.map((flag, idx) => (
                      <div
                        key={idx}
                        className={`glass-panel-sub rounded-[6px] border p-2.5 text-xs ${
                          flag.severity === "blocking"
                            ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                            : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                        }`}
                      >
                        <div className="font-mono font-semibold">
                          {flag.code} ({flag.field})
                        </div>
                        <p className="mt-0.5">{flag.explanation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Matched Statutory Rules */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#334155]">
                  Matched Statutory Clauses ({selectedCase.matchedRules.length})
                </h3>
                {selectedCase.matchedRules.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    No statutory rules attached to this case yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedCase.matchedRules.map((rule) => (
                      <div
                        key={rule.ruleId}
                        className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="glass-badge border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F4C81]">
                            {rule.authority === "CPA_2019"
                              ? "CPA 2019"
                              : rule.authority}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            sim {rule.similarityScore.toFixed(3)}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#0F172A]">
                          {rule.title}
                        </div>
                        <p className="text-xs leading-relaxed text-[#334155]">
                          {rule.clauseText}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Execution Packet Draft */}
              {selectedCase.executionPacket && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#334155]">
                      <Mail
                        className="h-3.5 w-3.5 text-[#0F4C81]"
                        strokeWidth={1.75}
                      />
                      <span>Drafted Escalation Email</span>
                    </h3>
                    {selectedCase.auditResult && (
                      <span
                        className={`glass-badge border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          selectedCase.auditResult.passed
                            ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                            : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                        }`}
                      >
                        {selectedCase.auditResult.passed ? (
                          <CheckCircle2
                            className="mr-1 h-3 w-3"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <AlertTriangle
                            className="mr-1 h-3 w-3"
                            strokeWidth={1.75}
                          />
                        )}
                        {selectedCase.auditResult.passed
                          ? "AUDIT_PASS"
                          : "AUDIT_WARNING"}
                      </span>
                    )}
                  </div>
                  <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
                    <div className="font-mono text-xs font-semibold text-[#0F172A]">
                      Subject: {selectedCase.executionPacket.emailSubject}
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#334155]">
                      {selectedCase.executionPacket.emailBody}
                    </pre>
                  </div>
                </div>
              )}

              {/* Native Script Summary & Audio */}
              {selectedCase.nativeBriefing?.text && (
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#334155]">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-[#0F4C81]"
                      strokeWidth={1.75}
                    />
                    <span>
                      Native Briefing ({selectedCase.nativeBriefing.languageCode})
                    </span>
                  </h3>
                  <div
                    lang={selectedCase.nativeBriefing.languageCode}
                    className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2.5 text-sm leading-relaxed text-[#0F172A]"
                  >
                    <p>{selectedCase.nativeBriefing.text}</p>
                    {selectedCase.nativeBriefing.audioBase64 && (
                      <audio
                        controls
                        preload="none"
                        className="h-9 w-full"
                        src={`data:audio/mpeg;base64,${selectedCase.nativeBriefing.audioBase64.replace(
                          /^data:audio\/[a-z0-9+.-]+;base64,/i,
                          ""
                        )}`}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Drawer Footer with Delete Action */}
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
              <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                Updated {formatCreatedDate(selectedCase.updatedAtIso)}
              </span>

              {confirmDeleteId === selectedCase.id ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleConfirmDelete(selectedCase.id)}
                    className="glass-btn-secondary border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B]"
                  >
                    {isDeleting ? "Deleting..." : "Confirm Delete"}
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setConfirmDeleteId(null)}
                    className="glass-btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selectedCase.id)}
                  className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#991B1B]"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Delete Case</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
