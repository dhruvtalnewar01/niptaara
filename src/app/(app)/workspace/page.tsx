"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FolderInput,
  HardDrive,
  Pin,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { TaskRecord } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { OneThing } from "@/components/v2/OneThing";
import { TaskComposer } from "@/components/v2/TaskComposer";
import { VoiceAiStudio } from "@/components/v2/VoiceAiStudio";
import {
  formatShortDate,
  OperatingModeLabel,
  SkillBadge,
  TaskStateBadge,
} from "@/components/v2/TaskStatusBadge";
import { getLocalDateIsoInZone } from "@/lib/tasks/splitter";

function TaskListRow({
  task,
  locale,
  selected,
  onInspect,
  onQuickComplete,
}: {
  task: TaskRecord;
  locale: ReturnType<typeof useNiptaaraLanguage>["languageCode"];
  selected: boolean;
  onInspect: (task: TaskRecord) => void;
  onQuickComplete?: (task: TaskRecord) => void;
}) {
  const todayIso = getLocalDateIsoInZone(task.timeZone || "Asia/Kolkata");
  const isOverdue = Boolean(
    task.dueDate && task.dueDate < todayIso && task.state !== "completed"
  );

  return (
    <div
      className={`v2-row ${selected ? "bg-[#F7F8FA]" : ""}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {task.skill === "checklist" && task.state !== "completed" && onQuickComplete && (
          <button
            type="button"
            onClick={() => onQuickComplete(task)}
            aria-label={`Mark "${task.title}" done`}
            className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[#CBD2DC] bg-[#FFFFFF] text-transparent hover:border-[#1749C6] hover:text-[#1749C6]"
          >
            <CheckCircle2 className="h-4 w-4" />
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/tasks/${task.id}`}
              className="truncate text-[15.5px] font-semibold text-[#151C2B] hover:text-[#1749C6] no-underline"
            >
              {task.title}
            </Link>
            {task.pinned && (
              <Pin className="h-3.5 w-3.5 text-[#1749C6]" aria-label="Pinned" />
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#526071]">
            <TaskStateBadge state={task.state} locale={locale} />
            <OperatingModeLabel mode={task.mode} locale={locale} />
            {task.dueDate && (
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  isOverdue ? "text-[#B42318]" : "text-[#526071]"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {isOverdue ? "Overdue · " : ""}
                  {formatShortDate(task.dueDate)}
                </span>
              </span>
            )}
            <span className="truncate text-[#526071]">{task.nextActionLabel}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onInspect(task)}
          aria-label={`Inspect ${task.title}`}
          className="hidden xl:inline-flex min-h-[38px] items-center rounded-[8px] border border-[#E2E6EC] bg-[#FFFFFF] px-2.5 text-[12.5px] font-medium text-[#526071] hover:bg-[#F7F8FA] hover:text-[#151C2B]"
        >
          Inspect
        </button>
        <Link
          href={`/tasks/${task.id}`}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border border-[#E2E6EC] bg-[#FFFFFF] px-3 text-[13.5px] font-medium text-[#151C2B] hover:border-[#1749C6] hover:text-[#1749C6] no-underline"
        >
          <span>Open</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

export default function TodayWorkspacePage() {
  const { languageCode } = useNiptaaraLanguage();
  const {
    authenticated,
    user,
    activeSpace,
    tasks,
    devicePersistence,
    toggleDevicePersistence,
    legacyPreview,
    importLegacyCases,
    updateTask,
  } = useNiptaaraV2();

  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [importingLegacy, setImportingLegacy] = useState(false);
  const [legacyBannerMsg, setLegacyBannerMsg] = useState<string | null>(null);

  const visibleTasks = useMemo(() => {
    return tasks.filter(
      (task) => !task.archived && task.state !== "cancelled" &&
        (!task.snoozedUntilDate || task.snoozedUntilDate <= getLocalDateIsoInZone(task.timeZone || "Asia/Kolkata")) &&
        (activeSpace.kind === "personal" || task.spaceId === activeSpace.id)
    );
  }, [tasks, activeSpace]);

  const sections = useMemo(() => {
    const needsYou: TaskRecord[] = [];
    const upcoming: TaskRecord[] = [];
    const waiting: TaskRecord[] = [];
    const completed: TaskRecord[] = [];

    for (const task of visibleTasks) {
      if (task.state === "completed") {
        completed.push(task);
      } else if (task.state === "waiting" || task.state === "performed") {
        waiting.push(task);
      } else if (
        task.state === "needs_input" ||
        task.state === "review" ||
        task.state === "uncertain" ||
        task.state === "failed" ||
        task.state === "action_pending"
      ) {
        needsYou.push(task);
      } else {
        upcoming.push(task);
      }
    }

    return {
      needsYou,
      upcoming,
      waiting,
      completed: completed.slice(0, 6),
    };
  }, [visibleTasks]);

  const inspectedTask = useMemo(
    () => visibleTasks.find((item) => item.id === inspectedTaskId) ?? null,
    [visibleTasks, inspectedTaskId]
  );

  const handleImportLegacy = async () => {
    setImportingLegacy(true);
    setLegacyBannerMsg(null);
    try {
      const res = await importLegacyCases();
      setLegacyBannerMsg(
        `Imported ${res.importedTasks.length} archived bill case${
          res.importedTasks.length === 1 ? "" : "s"
        } into Personal as unverified drafts. Original records remain untouched.`
      );
    } finally {
      setImportingLegacy(false);
    }
  };

  const handleQuickComplete = async (task: TaskRecord) => {
    await updateTask(task.id, {
      expectedRevision: task.revision,
      transitionTo: "completed",
      explicitOwnerAction: true,
      completionBasis: "user_confirmed",
    });
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-8">
        {/* Main Editorial Task Composer */}
        <TaskComposer />
        <OneThing key={(user?.id ?? "guest")+":"+activeSpace.id}/>

        {/* S09 · Live Conversational Voice AI Studio */}
        <VoiceAiStudio defaultOpen={true} />

        {/* Guest Persistence Opt-in Strip */}
        {!authenticated && visibleTasks.length > 0 && (
          <div className="v2-panel-muted flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
            <div className="flex items-center gap-2.5 text-[#151C2B]">
              <HardDrive className="h-4 w-4 text-[#526071]" />
              <span>
                {devicePersistence
                  ? "Keeping your private tasks in this browser."
                  : "Guest tasks disappear on reload. Keep them only on a trusted device."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void toggleDevicePersistence(!devicePersistence)}
              className="v2-btn-secondary"
            >
              {devicePersistence ? "Stop saving on device" : "Keep on this device"}
            </button>
          </div>
        )}

        {/* Non-Destructive Legacy v1 Case Import Banner */}
        {legacyPreview && legacyPreview.pendingCases.length > 0 && (
          <div className="v2-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex items-start gap-3">
              <FolderInput className="mt-0.5 h-5 w-5 shrink-0 text-[#1749C6]" />
              <div>
                <p className="text-[14.5px] font-semibold text-[#151C2B]">
                  {legacyPreview.pendingCases.length} archived bill case
                  {legacyPreview.pendingCases.length === 1 ? "" : "s"} found on this device
                </p>
                <p className="text-[13px] text-[#526071]">
                  Import non-destructively into Personal as bill-check tasks. Original records
                  stay readable under Tasks.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={importingLegacy}
              onClick={handleImportLegacy}
              className="v2-btn-secondary"
            >
              {importingLegacy ? "Importing..." : "Import saved cases"}
            </button>
          </div>
        )}

        {legacyBannerMsg && (
          <div
            role="status"
            className="rounded-[10px] border border-[#B7E1CD] bg-[#EAF6F0] px-4 py-3 text-[13.5px] text-[#116344]"
          >
            {legacyBannerMsg}
          </div>
        )}

        {/* Clean Empty State (Zero pre-seeded fake tasks!) */}
        {visibleTasks.length === 0 ? (
          <section aria-label="How Niptaara works" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="v2-section-title">Three ways to move a task forward</h2>
              <span className="text-[13px] text-[#526071]">
                Switch anytime inside any task
              </span>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-3">
              <div className="v2-glass-card v2-accent-sapphire p-4.5">
                <p className="text-[15px] font-semibold text-[#1D4ED8]">
                  {t(languageCode, "modeDoForMe")}
                </p>
                <p className="mt-1.5 text-[13.5px] text-[#475569]">
                  Prepare a client quotation, check a broadband bill, or draft a clear email for
                  your review before anything is sent.
                </p>
              </div>
              <div className="v2-glass-card v2-accent-rose p-4.5">
                <p className="text-[15px] font-semibold text-[#E11D48]">
                  {t(languageCode, "modeDoWithMe")}
                </p>
                <p className="mt-1.5 text-[13.5px] text-[#475569]">
                  Practise a difficult call or interview in 3 short turns, or work through a plan
                  side by side.
                </p>
              </div>
              <div className="v2-glass-card v2-accent-emerald p-4.5">
                <p className="text-[15px] font-semibold text-[#059669]">
                  {t(languageCode, "modeHelpStart")}
                </p>
                <p className="mt-1.5 text-[13.5px] text-[#475569]">
                  Break a stuck assignment into a 5-slide outline, one tiny first step, and a
                  calm 5-minute start timer.
                </p>
              </div>
            </div>
          </section>
        ) : (
          <div className="space-y-7">
            {/* 1. Needs You */}
            {sections.needsYou.length > 0 && (
              <section aria-labelledby="today-needs-you">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 id="today-needs-you" className="v2-section-title">
                    Needs you
                  </h2>
                  <span className="text-[13px] text-[#526071]">
                    {sections.needsYou.length} item{sections.needsYou.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="v2-panel overflow-hidden">
                  {sections.needsYou.map((task) => (
                    <TaskListRow
                      key={task.id}
                      task={task}
                      locale={languageCode}
                      selected={inspectedTask?.id === task.id}
                      onInspect={(item) => setInspectedTaskId(item.id)}
                      onQuickComplete={handleQuickComplete}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 2. Urgent & Upcoming */}
            {sections.upcoming.length > 0 && (
              <section aria-labelledby="today-upcoming">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 id="today-upcoming" className="v2-section-title">
                    Urgent &amp; upcoming
                  </h2>
                  <Link
                    href="/cases"
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[#1749C6] hover:underline"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>All tasks</span>
                  </Link>
                </div>
                <div className="v2-panel overflow-hidden">
                  {sections.upcoming.map((task) => (
                    <TaskListRow
                      key={task.id}
                      task={task}
                      locale={languageCode}
                      selected={inspectedTask?.id === task.id}
                      onInspect={(item) => setInspectedTaskId(item.id)}
                      onQuickComplete={handleQuickComplete}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 3. Waiting */}
            {sections.waiting.length > 0 && (
              <section aria-labelledby="today-waiting">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 id="today-waiting" className="v2-section-title">
                    Waiting
                  </h2>
                  <Link
                    href="/follow-ups"
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[#1749C6] hover:underline"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>Follow-ups</span>
                  </Link>
                </div>
                <div className="v2-panel overflow-hidden">
                  {sections.waiting.map((task) => (
                    <TaskListRow
                      key={task.id}
                      task={task}
                      locale={languageCode}
                      selected={inspectedTask?.id === task.id}
                      onInspect={(item) => setInspectedTaskId(item.id)}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 4. Recently Completed */}
            {sections.completed.length > 0 && (
              <section aria-labelledby="today-completed">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 id="today-completed" className="v2-section-title">
                    Recently completed
                  </h2>
                  <span className="text-[13px] text-[#526071]">
                    {sections.completed.length}
                  </span>
                </div>
                <div className="v2-panel overflow-hidden">
                  {sections.completed.map((task) => (
                    <TaskListRow
                      key={task.id}
                      task={task}
                      locale={languageCode}
                      selected={inspectedTask?.id === task.id}
                      onInspect={(item) => setInspectedTaskId(item.id)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Optional 360px Desktop Inspector when a task is selected */}
      {inspectedTask && (
        <aside className="v2-inspector" aria-label="Task quick inspector">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[12.5px] font-medium text-[#526071]">
                Quick view · v{inspectedTask.revision}
              </p>
              <h2 className="mt-1 text-[18px] font-semibold text-[#151C2B]">
                {inspectedTask.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setInspectedTaskId(null)}
              aria-label="Close inspector"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#526071] hover:bg-[#F7F8FA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <TaskStateBadge state={inspectedTask.state} locale={languageCode} />
            <OperatingModeLabel mode={inspectedTask.mode} locale={languageCode} />
            <SkillBadge skill={inspectedTask.skill} />
          </div>

          <div className="mt-4 space-y-3 border-t border-[#E2E6EC] pt-4 text-[13.5px]">
            <div>
              <p className="text-[12px] font-semibold text-[#526071]">Next step</p>
              <p className="mt-0.5 text-[#151C2B]">{inspectedTask.nextActionLabel}</p>
            </div>
            <div>
              <p className="text-[12px] font-semibold text-[#526071]">Due date</p>
              <p className="mt-0.5 text-[#151C2B]">
                {inspectedTask.dueDate
                  ? `${formatShortDate(inspectedTask.dueDate)}${
                      inspectedTask.dueReason ? ` (${inspectedTask.dueReason})` : ""
                    }`
                  : "No deadline set"}
              </p>
            </div>
            {inspectedTask.sourceExcerpt && (
              <div>
                <p className="text-[12px] font-semibold text-[#526071]">Captured note</p>
                <p className="mt-0.5 rounded-[8px] border border-[#E2E6EC] bg-[#F7F8FA] p-2.5 text-[13px] text-[#151C2B]">
                  {inspectedTask.sourceExcerpt}
                </p>
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-2">
            <Link
              href={`/tasks/${inspectedTask.id}`}
              className="v2-btn-primary w-full no-underline"
            >
              <span>Open task workbench</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </aside>
      )}
    </div>
  );
}
