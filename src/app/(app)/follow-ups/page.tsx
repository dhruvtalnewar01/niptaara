"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  CalendarPlus,
  Copy,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { ReminderRecord } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { formatShortDate } from "@/components/v2/TaskStatusBadge";
import { buildIcsContent } from "@/lib/domain/exporters";
import { addDaysIso, getLocalDateIsoInZone } from "@/lib/tasks/splitter";

export default function FollowUpsPage() {
  const { languageCode } = useNiptaaraLanguage();
  const {
    tasks,
    reminders,
    capabilities,
    createReminder,
    updateReminderStatus,
    deleteReminder,
  } = useNiptaaraV2();

  const openTasks = tasks.filter((item) => !item.archived && item.state !== "completed");
  const defaultDate = addDaysIso(getLocalDateIsoInZone("Asia/Kolkata"), 3);

  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [dateIso, setDateIso] = useState<string>(defaultDate);
  const [timeHm, setTimeHm] = useState<string>("09:00");
  const [scheduleKind, setScheduleKind] = useState<"once" | "weekly">("once");
  const [saving, setSaving] = useState(false);
  const [draftingId, setDraftingId] = useState<string | null>(null);
  const [coworkDrafts, setCoworkDrafts] = useState<Record<string, string>>({});
  const [coworkError, setCoworkError] = useState<string | null>(null);

  const handlePrepareCoworkDraft = async (rem: ReminderRecord) => {
    setDraftingId(rem.id);
    setCoworkError(null);
    try {
      const parentTask = tasks.find((item) => item.id === rem.taskId);
      const res = await fetch("/api/v2/cowork/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reminderId: rem.id,
          expectedRevision: parentTask?.revision,
          idempotencyKey: `${rem.id}:v${parentTask?.revision ?? 1}:${rem.occurrenceKey}`,
          taskTitle: rem.taskTitle,
          taskDescription: parentTask?.description ?? "",
          taskState: parentTask?.state ?? "open",
          followUpDateIso: rem.localDateIso,
          ticketRef: parentTask?.billData?.replyRecord?.ticketRef ?? null,
          recipientName: parentTask?.quoteData?.clientName || null,
          targetLanguage: parentTask?.outputLanguage ?? languageCode,
          tone: "polite_reminder",
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        draftBody?: string;
        statusSignal?: "SKIP" | "NEEDS_REVIEW" | null;
        statusNotice?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        throw new Error(body?.error?.message ?? "Could not prepare follow-up draft.");
      }
      if (body?.statusSignal === "SKIP" || body?.statusSignal === "NEEDS_REVIEW") {
        setCoworkError(
          body.statusNotice ??
            (body.statusSignal === "SKIP"
              ? "Task is closed or cancelled; no follow-up draft is needed."
              : "Add missing task details before preparing a follow-up draft.")
        );
        return;
      }
      if (!body?.draftBody) {
        throw new Error(body?.error?.message ?? "Could not prepare follow-up draft.");
      }
      setCoworkDrafts((prev) => ({ ...prev, [rem.id]: body.draftBody! }));
    } catch (err) {
      setCoworkError(err instanceof Error ? err.message : "Follow-up draft failed.");
    } finally {
      setDraftingId(null);
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = openTasks.find((item) => item.id === selectedTaskId) ?? openTasks[0];
    if (!target || !dateIso) return;
    setSaving(true);
    try {
      await createReminder({
        taskId: target.id,
        taskTitle: target.title,
        scheduleKind,
        localDateIso: dateIso,
        localTimeHm: timeHm,
        timeZone: target.timeZone || "Asia/Kolkata",
        channel: "in_app",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadIcs = (rem: ReminderRecord) => {
    const ics = buildIcsContent(
      {
        emailSubject: `Check-in: ${rem.taskTitle}`,
        recipientGuidance: "In-app Niptaara follow-up reminder",
        emailBody: `Scheduled check-in (${rem.scheduleKind}) at ${rem.localTimeHm} ${rem.timeZone}`,
        portalFields: [],
        escalationSchedule: [
          {
            dayOffset: 1,
            action: `Check in on ${rem.taskTitle}`,
            authority: "Niptaara Check-in",
          },
        ],
        icsMeta: {
          summary: `Follow-up: ${rem.taskTitle}`,
          description: `Scheduled check-in (${rem.scheduleKind}) at ${rem.localTimeHm} ${rem.timeZone}`,
          followUpDays: 1,
        },
      },
      null,
      {
        stableUidSeed: `${rem.taskId}-${rem.id}`,
        followUpDateIso: rem.localDateIso,
      }
    );
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `niptaara-checkin-${rem.localDateIso}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="v2-page-title">{t(languageCode, "navFollowUps")}</h1>
            <p className="mt-1 text-[14px] text-[#526071]">
              One-time and weekly follow-up check-ins with local calendar (.ics) export.
            </p>
          </div>
          <span className="v2-badge v2-badge-success">
            {capabilities?.coworkScheduleEnabled
              ? "Sarvam Cowork S11 Live (Draft-only) + .ics"
              : "In-app check-ins + .ics export active"}
          </span>
        </div>

        {/* Schedule New Check-in */}
        {openTasks.length > 0 && (
          <section className="v2-panel p-5 space-y-3" aria-label="Schedule a follow-up check-in">
            <h2 className="v2-section-title">Schedule a check-in</h2>
            <form onSubmit={handleAddReminder} className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label htmlFor="rem-task" className="block text-[13px] font-semibold text-[#151C2B]">
                  Task
                </label>
                <select
                  id="rem-task"
                  value={selectedTaskId || openTasks[0]?.id || ""}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="v2-input mt-1 w-full"
                >
                  {openTasks.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rem-date" className="block text-[13px] font-semibold text-[#151C2B]">
                  Date
                </label>
                <input
                  id="rem-date"
                  type="date"
                  required
                  value={dateIso}
                  onChange={(e) => setDateIso(e.target.value)}
                  className="v2-input mt-1 w-full"
                />
              </div>
              <div>
                <label htmlFor="rem-cadence" className="block text-[13px] font-semibold text-[#151C2B]">
                  Cadence &amp; time
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    id="rem-cadence"
                    value={scheduleKind}
                    onChange={(e) => setScheduleKind(e.target.value as "once" | "weekly")}
                    className="v2-input w-full text-[13px]"
                  >
                    <option value="once">Once</option>
                    <option value="weekly">Weekly</option>
                  </select>
                  <input
                    type="time"
                    aria-label="Reminder time"
                    value={timeHm}
                    onChange={(e) => setTimeHm(e.target.value)}
                    className="v2-input w-[112px] text-[13px]"
                  />
                </div>
              </div>
              <div className="sm:col-span-4 flex justify-end">
                <button type="submit" disabled={saving} className="v2-btn-primary">
                  <Plus className="h-4 w-4" />
                  <span>{saving ? "Scheduling..." : "Add check-in"}</span>
                </button>
              </div>
            </form>
          </section>
        )}

        {coworkError && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13.5px] text-[#B91C1C]"
          >
            {coworkError}
          </div>
        )}

        {/* Active Reminders List */}
        {reminders.length === 0 ? (
          <div className="v2-panel p-8 text-center space-y-2">
            <CalendarClock className="mx-auto h-7 w-7 text-[#D97706]" />
            <p className="text-[15.5px] font-semibold text-[#0F172A]">
              {t(languageCode, "emptyFollowUps")}
            </p>
            <p className="text-[13.5px] text-[#475569]">
              Record a bill acknowledgement or schedule a check-in above so waiting tasks never slip.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {reminders.map((rem) => (
              <div key={rem.id} className="v2-panel v2-accent-amber p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/tasks/${rem.taskId}`}
                        className="truncate text-[15.5px] font-semibold text-[#0F172A] hover:text-[#1D4ED8] no-underline"
                      >
                        {rem.taskTitle}
                      </Link>
                      <span
                        className={`v2-badge capitalize ${
                          rem.status === "paused"
                            ? "v2-badge-waiting"
                            : rem.status === "cancelled"
                              ? "v2-badge-error"
                              : "v2-badge-action"
                        }`}
                      >
                        {rem.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-[#475569]">
                      {formatShortDate(rem.localDateIso)} at {rem.localTimeHm} ({rem.timeZone}) ·{" "}
                      <span className="capitalize">{rem.scheduleKind}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={draftingId === rem.id}
                      onClick={() => void handlePrepareCoworkDraft(rem)}
                      className="v2-btn-primary"
                    >
                      {draftingId === rem.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      <span>Prepare Cowork draft</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadIcs(rem)}
                      className="v2-btn-secondary"
                    >
                      <CalendarPlus className="h-4 w-4" />
                      <span>.ics</span>
                    </button>
                    {rem.status === "paused" ? (
                      <button
                        type="button"
                        onClick={() => void updateReminderStatus(rem.id, "scheduled")}
                        className="v2-btn-secondary"
                      >
                        <Play className="h-4 w-4" />
                        <span>Resume</span>
                      </button>
                    ) : (
                      rem.status !== "cancelled" && (
                        <button
                          type="button"
                          onClick={() => void updateReminderStatus(rem.id, "paused")}
                          className="v2-btn-secondary"
                        >
                          <Pause className="h-4 w-4" />
                          <span>Pause</span>
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteReminder(rem.id)}
                      aria-label="Delete check-in"
                      className="v2-btn-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {coworkDrafts[rem.id] && (
                  <div className="rounded-[12px] border border-[#BFDBFE] bg-[#EFF6FF]/75 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[#1D4ED8]">
                      <span>Sarvam Cowork Draft · Ready for your review (nothing sent)</span>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard.writeText(coworkDrafts[rem.id]!)}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[#BFDBFE] bg-white px-2.5 py-1 text-[#1D4ED8] hover:bg-[#EFF6FF]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-[#0F172A]">
                      {coworkDrafts[rem.id]}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
