"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  Calendar,
  Clock,
  FolderInput,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import type { NiptaaraCaseRecord } from "@/types/case";
import type { TaskRecord, TaskSkill, TaskState } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import {
  formatShortDate,
  OperatingModeLabel,
  SkillBadge,
  TaskStateBadge,
} from "@/components/v2/TaskStatusBadge";
import { deleteCase, listCases } from "@/lib/storage/case-store";
import { addDaysIso, getLocalDateIsoInZone } from "@/lib/tasks/splitter";

type TasksTab = "active" | "archived" | "legacy";

interface BatchUndoRecord {
  label: string;
  items: Array<{ id: string; prevArchived: boolean; prevSnoozed: string | null }>;
}

export default function TasksIndexPage() {
  const { languageCode } = useNiptaaraLanguage();
  const {
    tasks,
    spaces,
    updateTask,
    deleteTask,
    importLegacyCases,
  } = useNiptaaraV2();

  const [tab, setTab] = useState<TasksTab>("active");
  const [search, setSearch] = useState("");
  const [spaceFilter, setSpaceFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState<TaskState | "all">("all");
  const [skillFilter, setSkillFilter] = useState<TaskSkill | "all">("all");
  const [dueFilter, setDueFilter] = useState<"all" | "with_due" | "no_due" | "overdue">("all");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [undoBanner, setUndoBanner] = useState<BatchUndoRecord | null>(null);

  const [legacyCases, setLegacyCases] = useState<NiptaaraCaseRecord[]>([]);
  const [legacyStatusMsg, setLegacyStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    void listCases().then(setLegacyCases).catch(() => setLegacyCases([]));
  }, [tab]);

  const todayIso = getLocalDateIsoInZone("Asia/Kolkata");

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (tab === "active" && task.archived) return false;
      if (tab === "archived" && !task.archived) return false;
      if (spaceFilter !== "all" && task.spaceId !== spaceFilter) return false;
      if (stateFilter !== "all" && task.state !== stateFilter) return false;
      if (skillFilter !== "all" && task.skill !== skillFilter) return false;
      if (dueFilter === "with_due" && !task.dueDate) return false;
      if (dueFilter === "no_due" && task.dueDate) return false;
      if (dueFilter === "overdue" && (!task.dueDate || task.dueDate >= todayIso)) {
        return false;
      }
      if (q) {
        const hay = `${task.title} ${task.description} ${task.ownerLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, tab, spaceFilter, stateFilter, skillFilter, dueFilter, search, todayIso]);

  const selectedList = useMemo(
    () => filteredTasks.filter((tItem) => selectedIds[tItem.id]),
    [filteredTasks, selectedIds]
  );

  const clearFilters = () => {
    setSearch("");
    setSpaceFilter("all");
    setStateFilter("all");
    setSkillFilter("all");
    setDueFilter("all");
  };

  const handleBatchArchive = async (archiveValue: boolean) => {
    if (selectedList.length === 0) return;
    const undoItems = selectedList.map((item) => ({
      id: item.id,
      prevArchived: item.archived,
      prevSnoozed: item.snoozedUntilDate,
    }));

    for (const item of selectedList) {
      await updateTask(item.id, {
        expectedRevision: item.revision,
        archived: archiveValue,
      });
    }
    setSelectedIds({});
    setUndoBanner({
      label: `${archiveValue ? "Archived" : "Restored"} ${undoItems.length} task${
        undoItems.length === 1 ? "" : "s"
      }.`,
      items: undoItems,
    });
  };

  const handleBatchSnooze = async () => {
    if (selectedList.length === 0) return;
    const tomorrow = addDaysIso(todayIso, 1);
    const undoItems = selectedList.map((item) => ({
      id: item.id,
      prevArchived: item.archived,
      prevSnoozed: item.snoozedUntilDate,
    }));
    for (const item of selectedList) {
      await updateTask(item.id, {
        expectedRevision: item.revision,
        snoozedUntilDate: tomorrow,
      });
    }
    setSelectedIds({});
    setUndoBanner({
      label: `Snoozed ${undoItems.length} task${
        undoItems.length === 1 ? "" : "s"
      } until ${formatShortDate(tomorrow)}.`,
      items: undoItems,
    });
  };

  const handleUndoBatch = async () => {
    if (!undoBanner) return;
    for (const entry of undoBanner.items) {
      const current = tasks.find((item) => item.id === entry.id);
      if (!current) continue;
      await updateTask(current.id, {
        expectedRevision: current.revision,
        archived: entry.prevArchived,
        snoozedUntilDate: entry.prevSnoozed,
      });
    }
    setUndoBanner(null);
  };

  const handleImportSingleLegacy = async (caseId: string) => {
    const res = await importLegacyCases([caseId]);
    setLegacyStatusMsg(
      res.importedTasks.length > 0
        ? "Imported into Personal as an unverified bill-check draft."
        : "This legacy revision is already imported in your Personal tasks."
    );
  };

  const handleDeleteLegacy = async (caseId: string) => {
    await deleteCase(caseId);
    const remaining = await listCases();
    setLegacyCases(remaining);
    setLegacyStatusMsg("Removed archived record from browser storage.");
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    spaceFilter !== "all" ||
    stateFilter !== "all" ||
    skillFilter !== "all" ||
    dueFilter !== "all";

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="v2-page-title">{t(languageCode, "navTasks")}</h1>
            <p className="mt-1 text-[14px] text-[#526071]">
              Search, filter, snooze, or archive your tasks across spaces.
            </p>
          </div>
          <Link href="/workspace" className="v2-btn-primary no-underline">
            <span>New capture</span>
          </Link>
        </div>

        {/* Tabs: Active / Archived / Legacy v1 Records */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E6EC] pb-2">
          {(
            [
              ["active", "Active"],
              ["archived", "Archived"],
              ["legacy", `Saved Archive (${legacyCases.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setSelectedIds({});
              }}
              className={`min-h-[40px] rounded-[10px] px-3.5 text-[14px] font-medium ${
                tab === id
                  ? "bg-[#EEF3FF] text-[#1749C6] font-semibold"
                  : "text-[#526071] hover:bg-[#F7F8FA] hover:text-[#151C2B]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== "legacy" ? (
          <>
            {/* Filters Bar */}
            <div className="v2-panel p-3.5 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#526071]" />
                <label htmlFor="tasks-search" className="sr-only">
                  Search tasks
                </label>
                <input
                  id="tasks-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search task titles..."
                  style={{ paddingLeft: "42px" }}
                  className="v2-input w-full"
                />
              </div>

              <select
                aria-label="Filter by space"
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

              <select
                aria-label="Filter by status"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value as TaskState | "all")}
                className="v2-input text-[13.5px]"
              >
                <option value="all">All statuses</option>
                <option value="needs_input">Needs your input</option>
                <option value="review">Ready for review</option>
                <option value="waiting">Waiting</option>
                <option value="completed">Completed</option>
                <option value="captured">Captured</option>
              </select>

              <select
                aria-label="Filter by workflow"
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value as TaskSkill | "all")}
                className="v2-input text-[13.5px]"
              >
                <option value="all">All workflows</option>
                <option value="quote">Quotation</option>
                <option value="study_start">Guided start</option>
                <option value="bill_dispute">Bill check</option>
                <option value="rehearsal">Rehearsal</option>
                <option value="general">Action plan</option>
                <option value="checklist">Quick item</option>
              </select>

              <select
                aria-label="Filter by due date"
                value={dueFilter}
                onChange={(e) =>
                  setDueFilter(
                    e.target.value as "all" | "with_due" | "no_due" | "overdue"
                  )
                }
                className="v2-input text-[13.5px]"
              >
                <option value="all">Any due date</option>
                <option value="overdue">Overdue</option>
                <option value="with_due">Has due date</option>
                <option value="no_due">No deadline</option>
              </select>
            </div>

            {/* Batch Action Bar */}
            {selectedList.length > 0 && (
              <div className="v2-panel-muted flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="text-[13.5px] font-semibold text-[#151C2B]">
                  {selectedList.length} selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBatchSnooze}
                    className="v2-btn-secondary"
                  >
                    <Clock className="h-4 w-4" />
                    <span>Snooze to tomorrow</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBatchArchive(tab === "active")}
                    className="v2-btn-secondary"
                  >
                    {tab === "active" ? (
                      <>
                        <Archive className="h-4 w-4" />
                        <span>Archive</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4" />
                        <span>Restore</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Undo Toast */}
            {undoBanner && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#C9D8FB] bg-[#EEF3FF] px-4 py-3 text-[13.5px] text-[#1749C6]"
              >
                <span>{undoBanner.label}</span>
                <button
                  type="button"
                  onClick={handleUndoBatch}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[#1749C6] bg-[#FFFFFF] px-3 text-[13px] font-semibold text-[#1749C6]"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </button>
              </div>
            )}

            {/* Task List or Empty State */}
            {filteredTasks.length === 0 ? (
              <div className="v2-panel p-8 text-center">
                <p className="text-[15.5px] font-semibold text-[#151C2B]">
                  {t(languageCode, "emptyTasks")}
                </p>
                <p className="mt-1 text-[13.5px] text-[#526071]">
                  {hasActiveFilters
                    ? "Try clearing one of your active filters."
                    : "Capture a note on Today to create your first task."}
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="v2-btn-secondary"
                    >
                      Clear filters
                    </button>
                  ) : (
                    <Link href="/workspace" className="v2-btn-primary no-underline">
                      Go to Today
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <div className="v2-panel overflow-hidden">
                {filteredTasks.map((task: TaskRecord) => (
                  <div key={task.id} className="v2-row">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedIds[task.id])}
                        aria-label={`Select ${task.title}`}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [task.id]: e.target.checked,
                          }))
                        }
                        className="mt-1 h-4 w-4 accent-[#1749C6]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/tasks/${task.id}`}
                            className="truncate text-[15.5px] font-semibold text-[#151C2B] hover:text-[#1749C6] no-underline"
                          >
                            {task.title}
                          </Link>
                          <span className="text-[12px] text-[#526071]">
                            v{task.revision}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#526071]">
                          <TaskStateBadge state={task.state} locale={languageCode} />
                          <OperatingModeLabel mode={task.mode} locale={languageCode} />
                          <SkillBadge skill={task.skill} />
                          <span>Owner: {task.ownerLabel}</span>
                          {task.dueDate && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5" />
                              {formatShortDate(task.dueDate)}
                            </span>
                          )}
                          {task.snoozedUntilDate && (
                            <span className="text-[#855000]">
                              Snoozed until {formatShortDate(task.snoozedUntilDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void deleteTask(task.id)}
                        aria-label={`Delete ${task.title}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E2E6EC] text-[#526071] hover:border-[#FECDCA] hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      >
                        <Trash2 className="h-4 w-4" />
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
                ))}
              </div>
            )}
          </>
        ) : (
          /* Legacy v1 Cases Read-Only & Import Tab */
          <section className="space-y-4">
            <p className="text-[14px] text-[#526071]">
              Read-only view of previously saved bill grievance records stored locally in your
              browser. Importing copies a record into your Personal tasks marked unverified until
              you review it.
            </p>
            {legacyStatusMsg && (
              <div
                role="status"
                className="rounded-[10px] border border-[#B7E1CD] bg-[#EAF6F0] px-4 py-3 text-[13.5px] text-[#116344]"
              >
                {legacyStatusMsg}
              </div>
            )}
            {legacyCases.length === 0 ? (
              <div className="v2-panel p-8 text-center text-[14.5px] text-[#526071]">
                No archived bill records found in this browser.
              </div>
            ) : (
              <div className="v2-panel overflow-hidden">
                {legacyCases.map((item) => (
                  <div key={item.id} className="v2-row">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-[#151C2B]">
                        {item.extractedDoc?.providerName ||
                          item.sourceFileName ||
                          "Saved bill record"}
                      </p>
                      <p className="mt-0.5 truncate text-[13px] text-[#526071]">
                        {item.voiceTranscript || item.id} · Updated{" "}
                        {formatShortDate(item.updatedAtIso)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleImportSingleLegacy(item.id)}
                        className="v2-btn-secondary"
                      >
                        <FolderInput className="h-4 w-4" />
                        <span>Import to Tasks</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLegacy(item.id)}
                        aria-label="Delete archived record"
                        className="v2-btn-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
