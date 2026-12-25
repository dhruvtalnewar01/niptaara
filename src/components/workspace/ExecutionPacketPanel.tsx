"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarPlus,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Mail,
} from "lucide-react";
import {
  buildEmlContent,
  buildIcsContent,
  buildMailtoHref,
} from "@/lib/domain/exporters";
import type { ExecutionPacket, ExtractedDoc } from "@/types/case";

export function downloadBlobFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface ExecutionPacketPanelProps {
  packet: ExecutionPacket | null;
  extractedDoc: ExtractedDoc | null;
  executeLatencyMs?: number;
  onExported?: () => void;
}

type PacketTab = "email" | "portal" | "timeline";

export default function ExecutionPacketPanel({
  packet,
  extractedDoc,
  executeLatencyMs,
  onExported,
}: ExecutionPacketPanelProps) {
  const [activeTab, setActiveTab] = useState<PacketTab>("email");
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedFieldIdx, setCopiedFieldIdx] = useState<number | null>(null);

  const mailtoHref = useMemo(() => {
    if (!packet) return "#";
    return buildMailtoHref(packet, extractedDoc);
  }, [packet, extractedDoc]);

  if (!packet) {
    return null;
  }

  const safeRefSlug = (
    extractedDoc?.invoiceOrRefNo ||
    extractedDoc?.providerName ||
    "niptaara-case"
  )
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  const handleDownloadEml = () => {
    const eml = buildEmlContent(packet, extractedDoc);
    downloadBlobFile(
      `niptaara-${safeRefSlug || "dispute"}.eml`,
      eml,
      "message/rfc822;charset=utf-8"
    );
    onExported?.();
  };

  const handleDownloadIcs = () => {
    const ics = buildIcsContent(packet, extractedDoc);
    downloadBlobFile(
      `niptaara-${safeRefSlug || "followup"}.ics`,
      ics,
      "text/calendar;charset=utf-8"
    );
    onExported?.();
  };

  const handleCopyBody = async () => {
    const fullText = `Subject: ${packet.emailSubject}\n\n${packet.emailBody}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedBody(true);
      window.setTimeout(() => setCopiedBody(false), 2000);
    } catch {
      // Clipboard API restricted in insecure context; ignore gracefully
    }
  };

  const handleCopyPortalField = async (value: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedFieldIdx(idx);
      window.setTimeout(() => setCopiedFieldIdx(null), 1600);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const tabs: Array<{
    id: PacketTab;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: "email", label: "Formal Email", icon: Mail },
    { id: "portal", label: "Portal Checklist", icon: ClipboardList },
    { id: "timeline", label: "Escalation Timeline", icon: Clock },
  ];

  return (
    <section className="glass-card glass-interactive rounded-[8px] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="glass-badge border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81]">
            03
          </span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
              Execution Packet
            </h2>
            <p className="text-xs text-[#64748B]">
              Grounded grievance draft, portal submission fields, and statutory
              escalation schedule
            </p>
          </div>
        </div>

        {executeLatencyMs ? (
          <span className="glass-badge border border-slate-200 bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
            105B {executeLatencyMs} ms
          </span>
        ) : null}
      </div>

      {/* Tabs Strip */}
      <div
        role="tablist"
        aria-label="Execution packet sections"
        className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              data-active={isActive ? "true" : "false"}
              onClick={() => setActiveTab(tab.id)}
              className={`glass-tab glass-interactive flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold ${
                isActive ? "border-b-2 border-b-[#0F4C81] text-[#0F4C81]" : ""
              }`}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === "email" && (
        <div className="space-y-3">
          <div className="glass-panel-sub glass-interactive rounded-[6px] p-3 space-y-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Recipient Guidance
              </span>
              <p className="mt-0.5 text-xs font-medium text-[#0F172A]">
                {packet.recipientGuidance}
              </p>
            </div>
            <div className="border-t border-slate-200/80 pt-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Subject Line
              </span>
              <p className="mt-0.5 font-mono text-xs font-semibold text-[#0F172A]">
                {packet.emailSubject}
              </p>
            </div>
          </div>

          <div className="glass-panel-sub glass-interactive rounded-[6px] p-4">
            <pre className="whitespace-pre-wrap break-words font-sans text-[14px] leading-relaxed text-[#0F172A]">
              {packet.emailBody}
            </pre>
          </div>
        </div>
      )}

      {activeTab === "portal" && (
        <div className="space-y-2">
          {packet.portalFields.length === 0 ? (
            <div className="glass-panel-sub rounded-[6px] p-3 text-xs text-[#64748B]">
              No portal checklist fields provided for this draft.
            </div>
          ) : (
            packet.portalFields.map((field, idx) => (
              <div
                key={`${field.label}-${idx}`}
                className="glass-panel-sub glass-interactive flex flex-wrap items-center justify-between gap-3 rounded-[6px] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    {field.label}
                  </div>
                  <div className="mt-0.5 break-words font-mono text-xs font-medium text-[#0F172A]">
                    {field.value}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyPortalField(field.value, idx)}
                  className="glass-btn-secondary inline-flex shrink-0 items-center gap-1 px-2.5 py-1 text-xs font-medium"
                >
                  {copiedFieldIdx === idx ? (
                    <>
                      <Check
                        className="h-3.5 w-3.5 text-[#065F46]"
                        strokeWidth={1.75}
                      />
                      <span className="text-[#065F46]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="space-y-2.5">
          {packet.escalationSchedule.length === 0 ? (
            <div className="glass-panel-sub rounded-[6px] p-3 text-xs text-[#64748B]">
              No escalation milestones generated.
            </div>
          ) : (
            packet.escalationSchedule.map((step, idx) => (
              <div
                key={`${step.dayOffset}-${idx}`}
                className="glass-panel-sub glass-interactive flex items-start gap-3 rounded-[6px] p-3"
              >
                <span className="glass-badge shrink-0 border border-[#0F4C81]/25 bg-[#EFF6FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#0F4C81] tabular-nums">
                  Day {step.dayOffset}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    {step.authority}
                  </div>
                  <p className="text-xs leading-relaxed text-[#334155]">
                    {step.action}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Export Action Strip (6px sharp buttons) */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
        <a
          href={mailtoHref}
          onClick={() => onExported?.()}
          className="glass-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Open in Email App</span>
        </a>

        <button
          type="button"
          onClick={handleDownloadEml}
          className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
        >
          <Download className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
          <span>Download .eml</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadIcs}
          className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
        >
          <CalendarPlus
            className="h-3.5 w-3.5 text-[#0F4C81]"
            strokeWidth={1.75}
          />
          <span>Download .ics Reminder</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyBody()}
          className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
        >
          {copiedBody ? (
            <>
              <Check
                className="h-3.5 w-3.5 text-[#065F46]"
                strokeWidth={1.75}
              />
              <span className="text-[#065F46]">Copied Body</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
              <span>Copy Body</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
