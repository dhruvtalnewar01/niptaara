"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ShieldCheck } from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { formatTimestamp } from "@/components/v2/TaskStatusBadge";

export default function ActivityPage() {
  const { languageCode } = useNiptaaraLanguage();
  const { events, spaces } = useNiptaaraV2();
  const [spaceFilter, setSpaceFilter] = useState<string>("all");

  const filteredEvents = useMemo(() => {
    if (spaceFilter === "all") return events;
    return events.filter((ev) => ev.spaceId === spaceFilter);
  }, [events, spaceFilter]);

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="v2-page-title">{t(languageCode, "navActivity")}</h1>
            <p className="mt-1 text-[14px] text-[#526071]">
              Dated record of task splits, draft acceptances, shares, and follow-up confirmations.
            </p>
          </div>
          <select
            aria-label="Filter activity by space"
            value={spaceFilter}
            onChange={(e) => setSpaceFilter(e.target.value)}
            className="v2-input text-[13.5px]"
          >
            <option value="all">All spaces</option>
            {spaces.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}
              </option>
            ))}
          </select>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="v2-panel p-8 text-center space-y-2">
            <Activity className="mx-auto h-7 w-7 text-[#526071]" />
            <p className="text-[15px] font-semibold text-[#151C2B]">No activity yet</p>
            <p className="text-[13.5px] text-[#526071]">
              Actions you take on tasks and drafts will appear here in chronological order.
            </p>
          </div>
        ) : (
          <div className="v2-panel overflow-hidden">
            {filteredEvents.map((ev) => (
              <div key={ev.id} className="v2-row">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-[14.5px] text-[#151C2B]">
                    <strong>{ev.actorLabel}</strong> · {ev.summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#526071]">
                    <span className="capitalize">{ev.eventType.replace(/_/g, " ")}</span>
                    <span>·</span>
                    <Link
                      href={`/tasks/${ev.taskId}`}
                      className="font-medium text-[#1749C6] hover:underline"
                    >
                      Open task
                    </Link>
                    {ev.isPrivateSourceRedacted && (
                      <span className="inline-flex items-center gap-1 text-[#116344]">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Private source redacted
                      </span>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-[12.5px] text-[#526071]">
                  {formatTimestamp(ev.createdAtIso)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
