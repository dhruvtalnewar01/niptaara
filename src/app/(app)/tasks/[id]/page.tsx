"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  RotateCcw,
  Share2,
  Users,
} from "lucide-react";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";
import type {
  BillSkillData,
  GeneralSkillData,
  OperatingMode,
  QuoteInputData,
  RehearsalData,
  StudyStartData,
  TaskAssignment,
} from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import {
  useNiptaaraV2,
  type TaskDetailPayload,
} from "@/components/v2/V2WorkspaceProvider";
import {
  formatShortDate,
  formatTimestamp,
  SkillBadge,
  TaskStateBadge,
} from "@/components/v2/TaskStatusBadge";
import { QuoteWorkbench } from "@/components/v2/skills/QuoteWorkbench";
import { StudyWorkbench } from "@/components/v2/skills/StudyWorkbench";
import { BillWorkbench } from "@/components/v2/skills/BillWorkbench";
import { RehearsalWorkbench } from "@/components/v2/skills/RehearsalWorkbench";
import { ShareTaskModal } from "@/components/v2/skills/ShareTaskModal";
import { buildInitialGeneralData } from "@/lib/tasks/guided-skills";

export default function TaskDetailPage() {
  const params = useParams<{ id: string }>();
  const taskId = typeof params?.id === "string" ? params.id : "";
  const { languageCode } = useNiptaaraLanguage();
  const {
    hydrated,
    capabilities,
    getTaskDetail,
    updateTask,
    runTaskSkill,
    createReminder,
  } = useNiptaaraV2();

  const [detail, setDetail] = useState<TaskDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  // Header editable state
  const [titleInput, setTitleInput] = useState("");
  const [dueInput, setDueInput] = useState("");
  const [generalDraft, setGeneralDraft] = useState<GeneralSkillData | null>(null);
  const [counterDates, setCounterDates] = useState<Record<string, string>>({});

  const attempt = useRef(0);
  const [readFailed, setReadFailed] = useState(false);
  const loadDetail = useCallback(
    async (silent = false) => {
      if (!taskId) return;
      if (!silent) setLoading(true);
      setConflictMsg(null);
      const request = ++attempt.current;
      setReadFailed(false);
      let data: TaskDetailPayload | null;
      try {
        data = await getTaskDetail(taskId);
      } catch {
        if (request === attempt.current) {
          setReadFailed(true);
          setLoading(false);
        }
        return;
      }
      if (request !== attempt.current) return;
      if (!data) {
        setDetail(null);
        setNotFound(true);
        setLoading(false);
        return;
      }
      setDetail(data);
      setNotFound(false);
      setTitleInput(data.task.title);
      setDueInput(data.task.dueDate ?? "");
      if (data.task.skill === "general" || data.task.skill === "checklist") {
        setGeneralDraft(
          data.task.generalData ?? buildInitialGeneralData(data.task.description, "general")
        );
      }
      setLoading(false);
    },
    [taskId, getTaskDetail]
  );

  useEffect(() => {
    if (hydrated) {
      void loadDetail();
    }
  }, [hydrated, loadDetail]);

  const handleOutcome = async (
    outcome: Awaited<ReturnType<typeof updateTask>>
  ): Promise<boolean> => {
    if (!outcome.ok) {
      if (outcome.status === 409) {
        setConflictMsg(outcome.message);
      } else {
        setActionError(outcome.message);
      }
      return false;
    }
    setActionError(null);
    setConflictMsg(null);
    await loadDetail(true);
    return true;
  };

  if (loading) {
    return (
      <div className="v2-workspace-body">
        <div className="v2-main-col">
          <div className="v2-panel p-8 text-[14.5px] text-[#526071]">
            Loading task...
          </div>
        </div>
      </div>
    );
  }

  if (readFailed) {
    return (
      <div className="v2-workspace-body">
        <div className="v2-panel p-8 space-y-3" role="alert">
          <p>We couldn’t load this task. Check your connection and try again.</p>
          <button className="v2-btn-secondary" onClick={() => void loadDetail()}>Try again</button>
        </div>
      </div>
    );
  }

  // Neutral identical empty/not-found screen for unknown or unauthorized IDs (no leakage!)
  if (notFound || !detail) {
    return (
      <div className="v2-workspace-body">
        <div className="v2-main-col">
          <div className="v2-panel p-8 space-y-3" data-testid="task-not-found">
            <h1 className="v2-page-title">Task unavailable</h1>
            <p className="text-[14.5px] text-[#526071]">
              This task does not exist or is not available in your current workspace.
            </p>
            <div className="pt-2">
              <Link href="/workspace" className="v2-btn-primary no-underline">
                Back to Today
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { task, artifacts, events, assignments, canEdit, space } = detail;
  const latestArtifact = artifacts[0] ?? null;

  const handleModeSwitch = async (nextMode: OperatingMode) => {
    if (nextMode === task.mode || !canEdit) return;
    setSaving(true);
    try {
      const outcome = await updateTask(task.id, {
        expectedRevision: task.revision,
        mode: nextMode,
      });
      await handleOutcome(outcome);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMeta = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const outcome = await updateTask(task.id, {
        expectedRevision: task.revision,
        title: titleInput.trim() || task.title,
        dueDate: dueInput || null,
        dueReason: dueInput ? "Updated by you" : null,
      });
      await handleOutcome(outcome);
    } finally {
      setSaving(false);
    }
  };

  const handleOutputLanguageChange = async (lang: IndicLangCode) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const outcome = await updateTask(task.id, {
        expectedRevision: task.revision,
        outputLanguage: lang,
      });
      await handleOutcome(outcome);
    } finally {
      setSaving(false);
    }
  };

  const handleAssignmentRespond = async (
    assignment: TaskAssignment,
    action: "accept" | "decline" | "counter" | "request_review" | "confirm_handoff"
  ) => {
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/v2/assignments/${encodeURIComponent(assignment.id)}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            counterDueDate:
              action === "counter" ? counterDates[assignment.id] || null : null,
          }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setActionError(err?.error?.message ?? "Could not update assignment.");
      } else {
        await loadDetail(true);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        {/* Top Breadcrumb + Audience Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2 v2-no-print">
          <Link
            href="/workspace"
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#526071] hover:text-[#151C2B] no-underline"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Today</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <span className="v2-badge v2-badge-neutral">
              {task.spaceKind === "personal" ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Users className="h-3.5 w-3.5 text-[#1749C6]" />
              )}
              <span>
                {space?.name ?? (task.spaceKind === "personal" ? "Personal" : "Shared Space")}
              </span>
            </span>
            <span className="v2-badge v2-badge-neutral">v{task.revision}</span>
          </div>
        </div>

        {/* 409 Revision Conflict Banner */}
        {conflictMsg && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FECDCA] bg-[#FEF3F2] p-4 text-[13.5px] text-[#B42318] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{conflictMsg}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(
                    `${titleInput}\n${task.description}`
                  );
                }}
                className="v2-btn-secondary"
              >
                <Copy className="h-4 w-4" />
                <span>Copy my edits</span>
              </button>
              <button type="button" onClick={() => void loadDetail()} className="v2-btn-primary">
                <RefreshCw className="h-4 w-4" />
                <span>Reload latest</span>
              </button>
            </div>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-[13.5px] text-[#B42318]"
          >
            {actionError}
          </div>
        )}

        {/* Task Header Card */}
        <header className="v2-panel p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <TaskStateBadge state={task.state} locale={languageCode} />
                <SkillBadge skill={task.skill} />
                {task.approvedRevision === task.revision && (
                  <span className="v2-badge v2-badge-success">
                    Accepted v{task.approvedRevision}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="task-title-input" className="sr-only">
                  Task title
                </label>
                <input
                  id="task-title-input"
                  type="text"
                  disabled={!canEdit}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onBlur={() => {
                    if (titleInput.trim() && titleInput.trim() !== task.title) {
                      void handleSaveMeta();
                    }
                  }}
                  className="w-full border-0 bg-transparent p-0 text-[26px] font-semibold tracking-tight text-[#151C2B] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 v2-no-print">
              {task.spaceKind === "personal" && (
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="v2-btn-secondary"
                >
                  <Share2 className="h-4 w-4 text-[#1749C6]" />
                  <span>Share task</span>
                </button>
              )}

              {canEdit && task.state === "completed" ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await handleOutcome(
                        await updateTask(task.id, {
                          expectedRevision: task.revision,
                          reopen: true,
                        })
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="v2-btn-secondary"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reopen</span>
                </button>
              ) : (
                canEdit &&
                task.skill !== "quote" &&
                (task.skill === "checklist" || task.state === "review" || task.state === "waiting") && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        await handleOutcome(
                          await updateTask(task.id, {
                            expectedRevision: task.revision,
                            transitionTo: "completed",
                            explicitOwnerAction: true,
                            completionBasis: "user_confirmed",
                          })
                        );
                      } finally {
                        setSaving(false);
                      }
                    }}
                    className="v2-btn-secondary"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[#116344]" />
                    <span>Mark done</span>
                  </button>
                )
              )}

              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await handleOutcome(
                        await updateTask(task.id, {
                          expectedRevision: task.revision,
                          archived: !task.archived,
                        })
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="v2-btn-secondary"
                  title={task.archived ? "Restore task" : "Archive task"}
                >
                  <Archive className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {task.archived ? "Restore" : "Archive"}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 3 Operating Modes Switcher (preserves all context) + Due Date + Output Language */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E6EC] pt-3 v2-no-print">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Way to work">
              {(
                [
                  ["do_for_me", t(languageCode, "modeDoForMe")],
                  ["do_with_me", t(languageCode, "modeDoWithMe")],
                  ["help_start", t(languageCode, "modeHelpStart")],
                ] as const
              ).map(([modeVal, label]) => (
                <button
                  key={modeVal}
                  type="button"
                  disabled={!canEdit || saving}
                  aria-pressed={task.mode === modeVal}
                  onClick={() => void handleModeSwitch(modeVal)}
                  className={`min-h-[38px] rounded-[8px] border px-3 text-[13px] font-medium transition-colors ${
                    task.mode === modeVal
                      ? "border-[#1749C6] bg-[#EEF3FF] text-[#1749C6] font-semibold"
                      : "border-[#E2E6EC] bg-[#FFFFFF] text-[#526071] hover:bg-[#F7F8FA] hover:text-[#151C2B]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
              <div className="flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#526071]" />
                <label htmlFor="task-due-date" className="sr-only">
                  Due date
                </label>
                <input
                  id="task-due-date"
                  type="date"
                  disabled={!canEdit}
                  value={dueInput}
                  onChange={(e) => setDueInput(e.target.value)}
                  onBlur={() => {
                    if ((dueInput || null) !== task.dueDate) {
                      void handleSaveMeta();
                    }
                  }}
                  className="min-h-[38px] rounded-[8px] border border-[#E2E6EC] bg-[#FFFFFF] px-2 text-[13px] text-[#151C2B]"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-[#526071]" />
                <label htmlFor="task-output-lang" className="sr-only">
                  Output language
                </label>
                <select
                  id="task-output-lang"
                  disabled={!canEdit}
                  value={task.outputLanguage}
                  onChange={(e) =>
                    void handleOutputLanguageChange(e.target.value as IndicLangCode)
                  }
                  className="min-h-[38px] rounded-[8px] border border-[#E2E6EC] bg-[#FFFFFF] px-2 text-[13px] text-[#151C2B]"
                >
                  {INDIC_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      Output: {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </header>

        {/* Active Shared Assignment Controls (J6) */}
        {assignments.length > 0 && (
          <section className="v2-panel p-5 space-y-3" aria-label="Task handoff and assignment">
            <h2 className="v2-section-title">Responsibility &amp; handoff</h2>
            {assignments.map((asgn) => (
              <div
                key={asgn.id}
                className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 space-y-3 text-[13.5px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#151C2B]">
                      Assigned to {asgn.assigneeName} ({asgn.assigneeEmail})
                    </p>
                    <p className="text-[#526071]">
                      Requested by {asgn.requesterName} · Shared fields:{" "}
                      {asgn.sharedFields.join(", ")}
                      {asgn.counterDueDate
                        ? ` · Proposed date: ${formatShortDate(asgn.counterDueDate)}`
                        : ""}
                    </p>
                  </div>
                  <span className="v2-badge v2-badge-action capitalize">
                    {asgn.status.replace(/_/g, " ")}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {asgn.status === "pending" && (
                    <>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAssignmentRespond(asgn, "accept")}
                        className="v2-btn-primary"
                      >
                        Accept task
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAssignmentRespond(asgn, "decline")}
                        className="v2-btn-secondary"
                      >
                        Decline
                      </button>
                      <input
                        type="date"
                        aria-label="Propose alternate date"
                        value={counterDates[asgn.id] ?? ""}
                        onChange={(e) =>
                          setCounterDates((p) => ({ ...p, [asgn.id]: e.target.value }))
                        }
                        className="min-h-[40px] rounded-[8px] border border-[#CBD2DC] bg-[#FFFFFF] px-2 text-[13px]"
                      />
                      <button
                        type="button"
                        disabled={saving || !counterDates[asgn.id]}
                        onClick={() => void handleAssignmentRespond(asgn, "counter")}
                        className="v2-btn-secondary"
                      >
                        Propose date
                      </button>
                    </>
                  )}
                  {(asgn.status === "accepted" || asgn.status === "counter_proposed") && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleAssignmentRespond(asgn, "request_review")}
                      className="v2-btn-primary"
                    >
                      Request review
                    </button>
                  )}
                  {asgn.status === "review_requested" && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleAssignmentRespond(asgn, "confirm_handoff")}
                      className="v2-btn-primary"
                    >
                      Confirm handoff complete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Active Skill Workbench */}
        {task.skill === "quote" && (
          <QuoteWorkbench
            task={task}
            latestArtifact={latestArtifact}
            canEdit={canEdit}
            saving={saving}
            onSaveAndDraft={async (quoteData: QuoteInputData) => {
              setSaving(true);
              try {
                await handleOutcome(
                  await runTaskSkill(task.id, {
                    expectedRevision: task.revision,
                    quoteData,
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
            onAcceptDraft={async () => {
              setSaving(true);
              try {
                await handleOutcome(
                  await updateTask(task.id, {
                    expectedRevision: task.revision,
                    acceptCurrentRevision: true,
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
            onMarkSent={async () => {
              setSaving(true);
              try {
                await handleOutcome(
                  await updateTask(task.id, {
                    expectedRevision: task.revision,
                    transitionTo: "completed",
                    explicitOwnerAction: true,
                    completionBasis: "user_confirmed",
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
          />
        )}

        {(task.skill === "study_start" || (task.skill !== "quote" && task.skill !== "bill_dispute" && task.skill !== "rehearsal" && task.mode === "help_start")) && (
          <StudyWorkbench
            task={task}
            canEdit={canEdit}
            saving={saving}
            onSaveStudy={async (studyData: StudyStartData) => {
              setSaving(true);
              try {
                await handleOutcome(
                  await updateTask(task.id, {
                    expectedRevision: task.revision,
                    studyData,
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
            onConfirmFirstStep={async (studyData: StudyStartData) => {
              setSaving(true);
              try {
                await handleOutcome(
                  await runTaskSkill(task.id, {
                    expectedRevision: task.revision,
                    studyData,
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
          />
        )}

        {task.skill === "bill_dispute" && (
          <BillWorkbench
            task={task}
            canEdit={canEdit}
            saving={saving}
            onSaveBillData={async (billData: BillSkillData, draft) => {
              setSaving(true);
              try {
                const updated = await updateTask(task.id, {
                  expectedRevision: task.revision,
                  billData,
                  transitionTo:
                    billData.resolutionState === "waiting_reply" && task.state !== "waiting"
                      ? "waiting"
                      : undefined,
                });
                if (updated.ok && draft) {
                  await runTaskSkill(task.id, {
                    expectedRevision: updated.task.revision,
                    billLetterMarkdown: draft.markdown,
                    billEmailSubject: draft.subject,
                    billEmailBody: draft.body,
                  });
                }
                await loadDetail(true);
              } finally {
                setSaving(false);
              }
            }}
            onScheduleCheckIn={async (dateIso: string) => {
              await createReminder({
                taskId: task.id,
                taskTitle: task.title,
                localDateIso: dateIso,
                localTimeHm: "09:00",
                channel: "in_app",
              });
            }}
            onMarkResolved={async () => {
              setSaving(true);
              try {
                await handleOutcome(
                  await updateTask(task.id, {
                    expectedRevision: task.revision,
                    transitionTo: "completed",
                    explicitOwnerAction: true,
                    completionBasis: "user_confirmed",
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
          />
        )}

        {task.skill === "rehearsal" && (
          <RehearsalWorkbench
            task={task}
            canEdit={canEdit}
            saving={saving}
            voiceAgentRelayEnabled={Boolean(capabilities?.voiceAgentRelayEnabled)}
            contentStudioDubbingEnabled={Boolean(capabilities?.contentStudioDubbingEnabled)}
            onSaveRehearsal={async (rehearsalData: RehearsalData) => {
              setSaving(true);
              try {
                await handleOutcome(
                  await runTaskSkill(task.id, {
                    expectedRevision: task.revision,
                    rehearsalData,
                  })
                );
              } finally {
                setSaving(false);
              }
            }}
            onAcceptSummary={async (rehearsalData: RehearsalData) => {
              setSaving(true);
              try {
                const saved = await runTaskSkill(task.id, {
                  expectedRevision: task.revision,
                  rehearsalData,
                });
                if (saved.ok) {
                  await updateTask(task.id, {
                    expectedRevision: saved.task.revision,
                    acceptCurrentRevision: true,
                  });
                }
                await loadDetail(true);
              } finally {
                setSaving(false);
              }
            }}
          />
        )}

        {(task.skill === "general" || task.skill === "checklist") &&
          task.mode !== "help_start" &&
          generalDraft && (
            <section className="v2-panel p-5 space-y-4" aria-label="Action plan and checklist">
              <h2 className="v2-section-title">Action plan &amp; notes</h2>
              <div className="space-y-3">
                <div>
                  <label htmlFor="general-outcome" className="block text-[13px] font-semibold text-[#151C2B]">
                    Desired outcome
                  </label>
                  <input
                    id="general-outcome"
                    type="text"
                    disabled={!canEdit}
                    value={generalDraft.desiredOutcome}
                    onChange={(e) =>
                      setGeneralDraft((p) =>
                        p ? { ...p, desiredOutcome: e.target.value } : p
                      )
                    }
                    className="v2-input mt-1 w-full"
                  />
                </div>
                <div>
                  <label htmlFor="general-notes" className="block text-[13px] font-semibold text-[#151C2B]">
                    Notes / background details
                  </label>
                  <textarea
                    id="general-notes"
                    rows={3}
                    disabled={!canEdit}
                    value={generalDraft.backgroundNotes}
                    onChange={(e) =>
                      setGeneralDraft((p) =>
                        p ? { ...p, backgroundNotes: e.target.value } : p
                      )
                    }
                    placeholder="Add your own context, availability, or bullet points..."
                    className="v2-input mt-1 w-full"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-[13px] font-semibold text-[#151C2B]">Steps</p>
                  {generalDraft.steps.map((step) => (
                    <label
                      key={step.id}
                      className="flex items-center gap-2.5 rounded-[8px] border border-[#E2E6EC] px-3 py-2 text-[14px] text-[#151C2B]"
                    >
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={step.done}
                        onChange={({ target: { checked } }) =>
                          setGeneralDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  steps: p.steps.map((s) =>
                                    s.id === step.id ? { ...s, done: checked } : s
                                  ),
                                }
                              : p
                          )
                        }
                        className="h-4 w-4 accent-[#1749C6]"
                      />
                      <span className={step.done ? "line-through text-[#526071]" : ""}>
                        {step.text}
                      </span>
                    </label>
                  ))}
                </div>

                {canEdit && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          await handleOutcome(
                            await runTaskSkill(task.id, {
                              expectedRevision: task.revision,
                              generalData: generalDraft,
                            })
                          );
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="v2-btn-primary"
                    >
                      {saving ? "Saving..." : "Save plan & refresh draft"}
                    </button>
                  </div>
                )}
              </div>

              {latestArtifact && (
                <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4">
                  <p className="text-[12.5px] font-semibold text-[#526071]">
                    Latest draft (v{latestArtifact.revision})
                  </p>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-[13.5px] text-[#151C2B]">
                    {latestArtifact.contentMarkdown}
                  </pre>
                </div>
              )}
            </section>
          )}

        {/* Activity Timeline */}
        <section className="v2-panel p-5 space-y-3 v2-no-print" aria-label="Task history">
          <h2 className="v2-section-title">History</h2>
          {events.length === 0 ? (
            <p className="text-[13.5px] text-[#526071]">No recorded events yet.</p>
          ) : (
            <ul className="divide-y divide-[#E2E6EC]">
              {events.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-[13.5px]"
                >
                  <span className="text-[#151C2B]">
                    <strong>{ev.actorLabel}:</strong> {ev.summary}
                  </span>
                  <span className="text-[12px] text-[#526071]">
                    {formatTimestamp(ev.createdAtIso)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Share Task Modal (J6) */}
      {shareOpen && (
        <ShareTaskModal
          task={task}
          artifacts={artifacts}
          onClose={() => setShareOpen(false)}
          onShared={() => loadDetail(true)}
        />
      )}
    </div>
  );
}
