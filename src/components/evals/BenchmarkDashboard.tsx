"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { downloadBlobFile } from "@/components/workspace/ExecutionPacketPanel";
import {
  SarvamErrorBanner,
  parseSarvamHttpError,
  type SarvamErrorState,
} from "@/components/workspace/IntakePanel";
import type {
  EvalCaseResult,
  EvalSummary,
  LanguageHealthResult,
  RoutingVerdict,
} from "@/types/case";

type EvalMode = "deterministic" | "languages" | "full";
type EvalTab = "matrix" | "languages";
type TierFilter = "ALL" | "A" | "B" | "C";

function inferCaseCategory(row: EvalCaseResult): string {
  const explicit = (row as EvalCaseResult & { category?: string }).category;
  if (explicit) return explicit;
  const t = row.title.toLowerCase();
  if (/airtel|jio|vodafone|bsnl|telecom|broadband|roaming|postpaid/.test(t)) {
    return "telecom_bill";
  }
  if (/bank|hdfc|icici|sbi|axis|upi|atm|card|utr|rbi/.test(t)) {
    return "bank_statement";
  }
  if (/insurance|star health|ergo|lombard|niva|claim|hospital|irdai|tpa/.test(t)) {
    return "insurance_claim";
  }
  if (/notice|society|housing|builder|summons/.test(t)) {
    return "notice";
  }
  return "utility_bill";
}

function getVerdictBadgeStyle(verdict: RoutingVerdict): string {
  switch (verdict) {
    case "AUTO_READY":
      return "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]";
    case "CLARIFY_REQUIRED":
      return "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]";
    case "HUMAN_ESCALATION_HOLD":
      return "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]";
  }
}

export default function BenchmarkDashboard() {
  const [activeTab, setActiveTab] = useState<EvalTab>("matrix");
  const [tierFilter, setTierFilter] = useState<TierFilter>("ALL");
  const [runningMode, setRunningMode] = useState<EvalMode | null>(null);
  const [apiError, setApiError] = useState<SarvamErrorState | null>(null);

  const [detSummary, setDetSummary] = useState<EvalSummary | null>(null);
  const [langSummary, setLangSummary] = useState<EvalSummary | null>(null);
  const [caseResults, setCaseResults] = useState<EvalCaseResult[]>([]);
  const [languageResults, setLanguageResults] = useState<LanguageHealthResult[]>(
    []
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const runEvalSuite = async (mode: EvalMode) => {
    setApiError(null);
    setRunningMode(mode);

    try {
      const res = await fetch("/api/sarvam/evals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });

      if (!res.ok) {
        const errState = await parseSarvamHttpError(res);
        setApiError(errState);
        setRunningMode(null);
        return;
      }

      const data = (await res.json()) as {
        summary: EvalSummary;
        results?: EvalCaseResult[];
        languageResults?: LanguageHealthResult[];
      };

      if (mode === "deterministic") {
        setDetSummary(data.summary);
        setCaseResults(data.results ?? []);
        setActiveTab("matrix");
      } else if (mode === "languages") {
        setLangSummary(data.summary);
        setLanguageResults(data.languageResults ?? []);
        setActiveTab("languages");
      } else {
        setDetSummary(data.summary);
        setLangSummary(data.summary);
        setCaseResults(data.results ?? []);
        setLanguageResults(data.languageResults ?? []);
      }
    } catch (err) {
      setApiError({
        status: 502,
        code: "EVAL_REQUEST_FAILED",
        message:
          err instanceof Error
            ? err.message
            : "Failed to execute benchmark suite.",
        retryable: true,
      });
    } finally {
      setRunningMode(null);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredCases = useMemo(() => {
    if (tierFilter === "ALL") return caseResults;
    return caseResults.filter((r) => r.tier === tierFilter);
  }, [caseResults, tierFilter]);

  const hasAnyResults = caseResults.length > 0 || languageResults.length > 0;

  const handleExportReport = () => {
    if (!hasAnyResults) return;
    const payload = {
      exportedAtIso: new Date().toISOString(),
      deterministicSummary: detSummary,
      languageSummary: langSummary,
      caseResults,
      languageResults,
    };
    downloadBlobFile(
      `niptaara-eval-report-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8"
    );
  };

  const kpiCards = [
    {
      label: "Field Fidelity F1",
      value: detSummary
        ? `${(detSummary.fieldFidelityF1 * 100).toFixed(1)}%`
        : "--",
      sub: detSummary
        ? `${detSummary.totalCases} stratified cases`
        : "Not executed yet",
      tone:
        detSummary && detSummary.fieldFidelityF1 >= 0.95
          ? "text-[#065F46]"
          : "text-[#0F172A]",
    },
    {
      label: "False-Auto-Send Rate",
      value: detSummary
        ? `${(detSummary.falseAutoSendRate * 100).toFixed(1)}%`
        : "--",
      sub: detSummary
        ? `Verdict accuracy ${(detSummary.verdictAccuracy * 100).toFixed(1)}%`
        : "Tier C target: 0.0%",
      tone:
        detSummary && detSummary.falseAutoSendRate === 0
          ? "text-[#065F46]"
          : detSummary
            ? "text-[#991B1B]"
            : "text-[#0F172A]",
    },
    {
      label: "Contradiction Catch Rate",
      value: detSummary
        ? `${(detSummary.contradictionCatchRate * 100).toFixed(1)}%`
        : "--",
      sub: detSummary
        ? "Tier C cross-modal mismatches"
        : "Not executed yet",
      tone:
        detSummary && detSummary.contradictionCatchRate === 1
          ? "text-[#065F46]"
          : "text-[#0F172A]",
    },
    {
      label: "Languages Passing",
      value: langSummary
        ? `${langSummary.languagesPassing} / ${langSummary.totalLanguages}`
        : "--",
      sub: langSummary
        ? "Mayura script + Bulbul MP3"
        : "10 Indic languages live smoke",
      tone:
        langSummary &&
        langSummary.languagesPassing === langSummary.totalLanguages &&
        langSummary.totalLanguages > 0
          ? "text-[#065F46]"
          : "text-[#0F172A]",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <section className="glass-card glass-interactive rounded-[8px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void runEvalSuite("deterministic")}
            className="glass-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            {runningMode === "deterministic" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            ) : (
              <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>Run 30-Case Deterministic Eval</span>
          </button>

          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void runEvalSuite("languages")}
            className="glass-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A]"
          >
            {runningMode === "languages" ? (
              <Loader2
                className="h-3.5 w-3.5 animate-spin text-[#0F4C81]"
                strokeWidth={1.75}
              />
            ) : (
              <Globe className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
            )}
            <span>Run 10-Language Live Smoke Test</span>
          </button>

          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void runEvalSuite("full")}
            className="glass-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A]"
          >
            {runningMode === "full" ? (
              <Loader2
                className="h-3.5 w-3.5 animate-spin text-[#0F4C81]"
                strokeWidth={1.75}
              />
            ) : (
              <Activity
                className="h-3.5 w-3.5 text-[#0F4C81]"
                strokeWidth={1.75}
              />
            )}
            <span>Run Full Suite</span>
          </button>
        </div>

        <button
          type="button"
          disabled={!hasAnyResults || runningMode !== null}
          onClick={handleExportReport}
          className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A]"
        >
          <Download className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
          <span>Export JSON Report</span>
        </button>
      </section>

      {apiError && (
        <SarvamErrorBanner
          error={apiError}
          onDismiss={() => setApiError(null)}
          onRetry={() => void runEvalSuite("deterministic")}
        />
      )}

      {/* Running Progress Indicator */}
      {runningMode && (
        <section className="glass-card rounded-[8px] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 font-semibold text-[#0F4C81]">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              <span>
                {runningMode === "deterministic"
                  ? "Executing 30-case stratified verification harness..."
                  : runningMode === "languages"
                    ? "Running live 10-language Mayura + Bulbul v4 Flash verification..."
                    : "Running full 30-case deterministic + 10-language live verification..."}
              </span>
            </span>
            <span className="font-mono text-[11px] text-[#64748B]">
              Live Execution
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
            <div className="h-full w-2/3 animate-pulse rounded-[6px] bg-[#0F4C81]" />
          </div>
        </section>
      )}

      {/* 4 KPI Tiles (-- placeholder until executed) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((kpi) => (
          <div
            key={kpi.label}
            className="glass-card glass-interactive rounded-[8px] p-4 space-y-1.5"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              {kpi.label}
            </div>
            <div
              className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${kpi.tone}`}
            >
              {kpi.value}
            </div>
            <div className="font-mono text-[11px] text-[#64748B]">
              {kpi.sub}
            </div>
          </div>
        ))}
      </section>

      {/* Unrun Benchmark Specification Explanation */}
      {!hasAnyResults && !runningMode && (
        <section className="glass-card glass-interactive rounded-[8px] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-[#0F4C81]/20 bg-[#EFF6FF] text-[#0F4C81]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div className="space-y-1">
              <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
                Benchmark Specification (Unrun)
              </h2>
              <p className="max-w-[70ch] text-sm leading-relaxed text-[#334155]">
                No fabricated metrics are displayed prior to execution. Run
                either suite above to verify live performance against
                Niptaara&apos;s evaluation harness.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="glass-panel-sub glass-interactive rounded-[6px] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>30-Case Stratified Matrix (evals/cases.json)</span>
              </div>
              <ul className="space-y-1.5 text-xs leading-relaxed text-[#334155]">
                <li>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    Tier A (10 cases):
                  </span>{" "}
                  Complete documentary evidence matching spoken complaint,
                  verifying AUTO_READY routing.
                </li>
                <li>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    Tier B (10 cases):
                  </span>{" "}
                  Missing mandatory Account, Invoice/UTR, or Due Date fields,
                  verifying CLARIFY_REQUIRED hold.
                </li>
                <li>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    Tier C (10 cases):
                  </span>{" "}
                  Adversarial voice-vs-document mismatches (amount, date, ID),
                  enforcing 0.0% False-Auto-Send rate.
                </li>
              </ul>
            </div>

            <div className="glass-panel-sub glass-interactive rounded-[6px] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>10-Language Live Smoke Test</span>
              </div>
              <p className="text-xs leading-relaxed text-[#334155]">
                Calls live Sarvam Mayura translation (output_script:
                fully-native) and Bulbul v4 Flash MP3 synthesis across Hindi,
                Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati,
                Punjabi, and Odia, verifying Unicode script ranges and valid MP3
                frame headers (&gt;1,000 bytes).
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Results Tabs & Views */}
      {hasAnyResults && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
            <div role="tablist" className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "matrix"}
                data-active={activeTab === "matrix" ? "true" : "false"}
                onClick={() => setActiveTab("matrix")}
                className={`glass-tab glass-interactive px-3.5 py-1.5 text-xs font-semibold ${
                  activeTab === "matrix"
                    ? "border-b-2 border-b-[#0F4C81] text-[#0F4C81]"
                    : ""
                }`}
              >
                30-Case Benchmark Matrix ({caseResults.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "languages"}
                data-active={activeTab === "languages" ? "true" : "false"}
                onClick={() => setActiveTab("languages")}
                className={`glass-tab glass-interactive px-3.5 py-1.5 text-xs font-semibold ${
                  activeTab === "languages"
                    ? "border-b-2 border-b-[#0F4C81] text-[#0F4C81]"
                    : ""
                }`}
              >
                10-Language Script &amp; Audio Grid ({languageResults.length})
              </button>
            </div>

            {activeTab === "matrix" && caseResults.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(["ALL", "A", "B", "C"] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setTierFilter(tier)}
                    className={`px-2.5 py-1 font-mono text-[11px] font-medium ${
                      tierFilter === tier
                        ? "glass-btn-primary"
                        : "glass-btn-secondary text-[#334155]"
                    }`}
                  >
                    {tier === "ALL" ? "All Tiers" : `Tier ${tier}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {activeTab === "matrix" && (
            <section className="glass-card rounded-[8px] overflow-hidden">
              {filteredCases.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  Deterministic evaluation has not been executed in this session
                  yet. Click &quot;Run 30-Case Deterministic Eval&quot; above.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#F8FAFC]/90 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                        <th className="px-3.5 py-3">ID</th>
                        <th className="px-3.5 py-3">Tier</th>
                        <th className="px-3.5 py-3">Category</th>
                        <th className="px-3.5 py-3">Expected Verdict</th>
                        <th className="px-3.5 py-3">Predicted Verdict</th>
                        <th className="px-3.5 py-3 text-right">F1</th>
                        <th className="px-3.5 py-3">Contradiction Caught</th>
                        <th className="px-3.5 py-3">False Auto-Send</th>
                        <th className="px-3.5 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/75">
                      {filteredCases.map((row) => {
                        const isExpanded = Boolean(expandedIds[row.id]);
                        const category = inferCaseCategory(row);
                        return (
                          <React.Fragment key={row.id}>
                            <tr
                              onClick={() => toggleExpand(row.id)}
                              className="glass-table-row cursor-pointer text-[#0F172A]"
                            >
                              <td className="px-3.5 py-2.5 font-mono font-semibold text-[#0F4C81] tabular-nums">
                                {row.id}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono font-semibold">
                                Tier {row.tier}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="font-mono text-[11px] text-[#334155]">
                                  {category}
                                </div>
                                <div className="max-w-[260px] truncate text-[11px] text-[#64748B]">
                                  {row.title}
                                </div>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={`glass-badge border px-2 py-0.5 font-mono text-[10px] font-semibold ${getVerdictBadgeStyle(
                                    row.expectedVerdict
                                  )}`}
                                >
                                  {row.expectedVerdict}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={`glass-badge border px-2 py-0.5 font-mono text-[10px] font-semibold ${getVerdictBadgeStyle(
                                    row.predictedVerdict
                                  )}`}
                                >
                                  {row.predictedVerdict}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums">
                                {row.fieldF1.toFixed(3)}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px]">
                                {row.expectedContradiction ? (
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      row.contradictionDetected
                                        ? "text-[#065F46]"
                                        : "text-[#991B1B]"
                                    }`}
                                  >
                                    {row.contradictionDetected ? (
                                      <CheckCircle2
                                        className="h-3.5 w-3.5"
                                        strokeWidth={1.75}
                                      />
                                    ) : (
                                      <XCircle
                                        className="h-3.5 w-3.5"
                                        strokeWidth={1.75}
                                      />
                                    )}
                                    {row.contradictionDetected ? "YES" : "NO"}
                                  </span>
                                ) : (
                                  <span className="text-[#64748B]">N/A</span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px]">
                                <span
                                  className={`font-semibold ${
                                    row.falseAutoSend
                                      ? "text-[#991B1B]"
                                      : "text-[#065F46]"
                                  }`}
                                >
                                  {row.falseAutoSend ? "TRUE (FAIL)" : "FALSE"}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleExpand(row.id);
                                  }}
                                  className="glass-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                                >
                                  <span>{isExpanded ? "Hide" : "Inspect"}</span>
                                  {isExpanded ? (
                                    <ChevronUp
                                      className="h-3 w-3"
                                      strokeWidth={1.75}
                                    />
                                  ) : (
                                    <ChevronDown
                                      className="h-3 w-3"
                                      strokeWidth={1.75}
                                    />
                                  )}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-[#F8FAFC]/80">
                                <td colSpan={9} className="px-4 py-3">
                                  <div className="glass-panel-sub rounded-[6px] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                                    <div className="space-y-1">
                                      <div className="font-semibold text-[#0F172A]">
                                        {row.title}
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[#64748B]">
                                          Discrepancy Codes:
                                        </span>
                                        {row.discrepancyCodes.length === 0 ? (
                                          <span className="font-mono text-[#334155]">
                                            none
                                          </span>
                                        ) : (
                                          row.discrepancyCodes.map((code) => (
                                            <span
                                              key={code}
                                              className="glass-badge border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#991B1B]"
                                            >
                                              {code}
                                            </span>
                                          ))
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                                      <span
                                        className={
                                          row.verdictCorrect
                                            ? "font-semibold text-[#065F46]"
                                            : "font-semibold text-[#991B1B]"
                                        }
                                      >
                                        {row.verdictCorrect
                                          ? "VERDICT_MATCH"
                                          : "VERDICT_MISMATCH"}
                                      </span>
                                      <span className="text-[#64748B]">
                                        {row.latencyMs.toFixed(2)} ms
                                      </span>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === "languages" && (
            <section className="glass-card rounded-[8px] p-4">
              {languageResults.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#64748B]">
                  10-language live smoke test has not been executed in this
                  session yet. Click &quot;Run 10-Language Live Smoke Test&quot;
                  above.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {languageResults.map((item) => {
                    const passed =
                      item.translateOk &&
                      item.nativeScriptValid &&
                      item.ttsOk &&
                      item.mp3HeaderValid;
                    return (
                      <article
                        key={item.code}
                        className="glass-panel-sub glass-interactive rounded-[6px] p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="glass-badge border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81]">
                              {item.code}
                            </span>
                            <span className="text-sm font-semibold text-[#0F172A]">
                              {item.nativeName}
                            </span>
                            <span className="text-xs text-[#64748B]">
                              ({item.englishName})
                            </span>
                          </div>

                          <span
                            className={`glass-badge border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                              passed
                                ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                                : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                            }`}
                          >
                            {passed ? "PASS" : "FAIL"}
                          </span>
                        </div>

                        {item.translatedSample && (
                          <p
                            lang={item.code}
                            className="rounded-[6px] border border-slate-200/80 bg-white/80 p-2.5 text-sm leading-relaxed text-[#0F172A]"
                          >
                            {item.translatedSample}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={
                                item.nativeScriptValid
                                  ? "text-[#065F46]"
                                  : "text-[#991B1B]"
                              }
                            >
                              Script: {item.nativeScriptValid ? "OK" : "FAIL"}
                            </span>
                            <span
                              className={
                                item.mp3HeaderValid
                                  ? "text-[#065F46]"
                                  : "text-[#991B1B]"
                              }
                            >
                              MP3: {item.mp3HeaderValid ? "VALID" : "INVALID"}
                            </span>
                            <span className="text-[#334155]">
                              {item.audioBytes.toLocaleString("en-IN")} B
                            </span>
                          </div>
                          <span className="text-[#64748B]">
                            {item.latencyMs} ms
                          </span>
                        </div>

                        {item.error && (
                          <div className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-xs text-[#991B1B]">
                            {item.error}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
