"use client";

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { AuditResult } from "@/types/case";

interface AuditLogPanelProps {
  auditResult: AuditResult | null;
  isAuditing?: boolean;
  auditLatencyMs?: number;
}

export default function AuditLogPanel({
  auditResult,
  isAuditing = false,
  auditLatencyMs,
}: AuditLogPanelProps) {
  if (!isAuditing && !auditResult) {
    return null;
  }

  const passed = auditResult?.passed ?? false;
  const checks = auditResult?.checks ?? [];
  const verifiedCount = checks.filter((c) => c.verified).length;

  return (
    <section className="glass-card glass-interactive rounded-[8px] p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 text-[#0F4C81]">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
          </span>
          <div>
            <h3 className="text-[16px] font-semibold tracking-tight text-[#0F172A]">
              Cross-Model Factual Audit
            </h3>
            <p className="text-xs text-[#64748B]">
              Independent Token Factory claim verification against extracted
              document and matched rules
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {auditResult?.modelUsed && (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] font-medium text-[#334155]">
              <Cpu
                className="mr-1 h-3.5 w-3.5 text-[#0F4C81]"
                strokeWidth={1.75}
              />
              {auditResult.modelUsed}
            </span>
          )}

          {auditLatencyMs || auditResult?.latencyMs ? (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
              Audit {auditLatencyMs ?? auditResult?.latencyMs} ms
            </span>
          ) : null}

          {isAuditing ? (
            <span className="glass-badge border border-slate-200 bg-white/85 px-2.5 py-0.5 font-mono text-xs font-medium text-[#0F4C81]">
              <Loader2
                className="mr-1.5 h-3.5 w-3.5 animate-spin"
                strokeWidth={1.75}
              />
              AUDITING
            </span>
          ) : (
            <span
              className={`glass-badge border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                passed
                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                  : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
              }`}
            >
              {passed ? (
                <CheckCircle2
                  className="mr-1 h-3.5 w-3.5"
                  strokeWidth={1.75}
                />
              ) : (
                <AlertTriangle
                  className="mr-1 h-3.5 w-3.5"
                  strokeWidth={1.75}
                />
              )}
              {passed ? "AUDIT_PASS" : "AUDIT_WARNING"}
            </span>
          )}
        </div>
      </div>

      {isAuditing ? (
        <div className="space-y-2">
          <div className="h-10 animate-pulse rounded-[6px] bg-slate-200/80" />
          <div className="h-10 animate-pulse rounded-[6px] bg-slate-200/80" />
          <div className="h-10 animate-pulse rounded-[6px] bg-slate-200/80" />
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#334155]">
            <span>
              Itemized Verification Checklist (
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {verifiedCount}/{checks.length}
              </span>{" "}
              claims verified)
            </span>
            {!passed && (
              <span className="font-medium text-[#92400E]">
                Inspect unverified claims before sending
              </span>
            )}
          </div>

          {checks.length === 0 ? (
            <div className="glass-panel-sub rounded-[6px] p-3 text-xs text-[#64748B]">
              No factual claims returned for inspection.
            </div>
          ) : (
            <div className="space-y-1.5">
              {checks.map((item, idx) => (
                <div
                  key={`${item.claim}-${idx}`}
                  className={`glass-panel-sub glass-interactive rounded-[6px] border px-3 py-2 text-xs ${
                    item.verified
                      ? "border-slate-200/90 text-[#0F172A]"
                      : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {item.verified ? (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#065F46]"
                          strokeWidth={1.75}
                        />
                      ) : (
                        <XCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#991B1B]"
                          strokeWidth={1.75}
                        />
                      )}
                      <span className="leading-relaxed">{item.claim}</span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`glass-badge border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          item.verified
                            ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                            : "border-[#FECACA] bg-white/85 text-[#991B1B]"
                        }`}
                      >
                        {item.verified ? "VERIFIED" : "UNVERIFIED"}
                      </span>
                      <span className="glass-badge border border-slate-200 bg-white/85 px-1.5 py-0.5 font-mono text-[10px] text-[#334155]">
                        {item.sourceRef}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
