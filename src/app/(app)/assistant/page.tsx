"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  GitMerge,
  Loader2,
  Plus,
  Scissors,
  Sparkles,
  Undo2,
} from "lucide-react";
import type { InterpretCaptureResult, OperatingMode, TaskProposal } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { TaskComposer } from "@/components/v2/TaskComposer";
import { SkillBadge } from "@/components/v2/TaskStatusBadge";
import {
  codePointSlice,
  getLocalDateIsoInZone,
  interpretCaptureDeterministic,
} from "@/lib/tasks/splitter";

function makeProposalId(): string {
  return `prop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function AssistantSplitPage() {
  const router = useRouter();
  const { languageCode } = useNiptaaraLanguage();
  const {
    composerDraft,
    setComposerDraft,
    tasks,
    user,
    capabilities,
    createTasksFromProposals,
  } = useNiptaaraV2();

  const [result, setResult] = useState<InterpretCaptureResult | null>(null);
  const [proposals, setProposals] = useState<TaskProposal[]>([]);
  const [undoStack, setUndoStack] = useState<TaskProposal[][]>([]);
  const [startTaskId, setStartTaskId] = useState<string>("");
  const [highlightedSpan, setHighlightedSpan] = useState<[number, number] | null>(null);
  const [loadingModel, setLoadingModel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const liveSeqRef = useRef(0);
  const lastAutoSplitTextRef = useRef<string>("");

  const existingTitles = useMemo(
    () => tasks.filter((item) => !item.archived).map((item) => item.title),
    [tasks]
  );

  const runDeterministicSplit = useCallback(
    (sourceText: string) => {
      setErrorMsg(null);
      const trimmed = sourceText.trim();
      if (!trimmed) {
        setResult(null);
        setProposals([]);
        return;
      }
      const timeZone = user?.timeZone || "Asia/Kolkata";
      const referenceDateIso = getLocalDateIsoInZone(timeZone);
      const interpreted = interpretCaptureDeterministic(trimmed, {
        referenceDateIso,
        timeZone,
        existingTaskTitles: existingTitles,
      });
      const withSelection = interpreted.proposals.map((p) => ({ ...p, selected: true }));
      setResult(interpreted);
      setProposals(withSelection);
      setUndoStack([]);
      setStartTaskId(withSelection[0]?.id ?? "");
    },
    [user?.timeZone, existingTitles]
  );

  const latestDraft = useRef(composerDraft);
  useEffect(() => {
    latestDraft.current = composerDraft;
    liveAbortRef.current?.abort();
    liveSeqRef.current += 1;
    setLoadingModel(false);
    if (!composerDraft.trim()) {
      setResult(null);
      setProposals([]);
      setUndoStack([]);
    }
  }, [composerDraft]);

  // Auto-run deterministic split (zero paid API cost) when landing with draft text or returning with new text
  useEffect(() => {
    const trimmed = composerDraft.trim();
    if (trimmed && (!result || (lastAutoSplitTextRef.current !== trimmed && result.source !== trimmed))) {
      lastAutoSplitTextRef.current = trimmed;
      runDeterministicSplit(trimmed);
    }
  }, [composerDraft, result, runDeterministicSplit]);

  useEffect(() => {
    return () => {
      liveAbortRef.current?.abort();
    };
  }, []);

  const runLiveSarvamSplit = async () => {
    const trimmed = composerDraft.trim();
    if (!trimmed) return;
    const seq = ++liveSeqRef.current;
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;

    if (result?.overflowRemainderText) {
      setErrorMsg("Save the first group before refining the remaining tasks.");
      return;
    }
    setLoadingModel(true);
    setErrorMsg(null);
    try {
      const timeZone = user?.timeZone || "Asia/Kolkata";
      const res = await fetch("/api/v2/captures/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text: trimmed,
          locale: languageCode,
          timeZone,
          referenceDateIso: getLocalDateIsoInZone(timeZone),
          existingTaskTitles: existingTitles,
          useLiveModel: true,
        }),
      });
      if (seq !== liveSeqRef.current) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(body?.error?.message ?? "Live refinement is currently unavailable.");
      }
      const data = (await res.json()) as InterpretCaptureResult;
      if (seq !== liveSeqRef.current) return;
      const withSelection = data.proposals.map((p) => ({ ...p, selected: true }));
      lastAutoSplitTextRef.current = trimmed;
      setResult(data);
      setProposals(withSelection);
      setUndoStack([]);
      setStartTaskId(withSelection[0]?.id ?? "");
    } catch (err) {
      if (controller.signal.aborted || seq !== liveSeqRef.current) return;
      setErrorMsg(
        err instanceof Error
          ? `${err.message} Your original list is still available.`
          : "Your original list is still available."
      );
    } finally {
      if (seq === liveSeqRef.current) {
        setLoadingModel(false);
      }
    }
  };

  const pushUndo = (current: TaskProposal[]) => {
    setUndoStack((prev) => [...prev.slice(-14), current]);
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setProposals(last);
      if (last.length > 0 && !last.some((p) => p.id === startTaskId)) {
        setStartTaskId(last[0]!.id);
      }
      return prev.slice(0, -1);
    });
  };

  const updateProposal = (id: string, patch: Partial<TaskProposal>) => {
    pushUndo(proposals);
    setProposals((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleMergeWithPrevious = (index: number) => {
    if (index <= 0) return;
    pushUndo(proposals);
    const prevItem = proposals[index - 1]!;
    const currItem = proposals[index]!;
    const merged: TaskProposal = {
      ...prevItem,
      title: `${prevItem.title} & ${currItem.title}`,
      sourceExcerpt: `${prevItem.sourceExcerpt}; ${currItem.sourceExcerpt}`.trim(),
      dueDate: prevItem.dueDate ?? currItem.dueDate,
      dueReason: prevItem.dueReason ?? currItem.dueReason,
      selected: true,
    };
    const next = [...proposals.slice(0, index - 1), merged, ...proposals.slice(index + 1)];
    setProposals(next);
    if (startTaskId === currItem.id) {
      setStartTaskId(merged.id);
    }
  };

  const handleSplitProposal = (index: number) => {
    const item = proposals[index];
    if (!item) return;
    pushUndo(proposals);
    const words = item.title.split(/\s+/);
    const mid = Math.max(1, Math.floor(words.length / 2));
    const partA: TaskProposal = {
      ...item,
      title: words.length > 2 ? words.slice(0, mid).join(" ") : `${item.title} (Part 1)`,
    };
    const partB: TaskProposal = {
      ...item,
      id: makeProposalId(),
      title: words.length > 2 ? words.slice(mid).join(" ") : `${item.title} (Part 2)`,
      dueDate: null,
      dueReason: null,
      selected: true,
    };
    const next = [...proposals.slice(0, index), partA, partB, ...proposals.slice(index + 1)];
    setProposals(next);
  };

  const handleAddBlankTask = () => {
    pushUndo(proposals);
    const created: TaskProposal = {
      id: makeProposalId(),
      title: "New task",
      mode: "do_with_me",
      skill: "general",
      outcome: "accepted_artifact",
      dueDate: null,
      dueReason: null,
      sourceSpan: [0, 0],
      sourceExcerpt: "",
      missingFields: [],
      nextQuestion: null,
      selected: true,
    };
    setProposals((prev) => [...prev, created]);
    if (!startTaskId) setStartTaskId(created.id);
  };

  const selectedProposals = useMemo(
    () => proposals.filter((p) => p.selected !== false && p.title.trim().length > 0),
    [proposals]
  );

  const commitLock = useRef(false);
  const handleCommitTasks = async () => {
    if (commitLock.current || selectedProposals.length === 0) return;
    if (result?.source.trim() !== composerDraft.trim()) {
      setErrorMsg("Review the updated list before saving.");
      return;
    }
    liveAbortRef.current?.abort();
    liveSeqRef.current += 1;
    setLoadingModel(false);
    commitLock.current = true;
    setSaving(true);
    setErrorMsg(null);
    try {
      const created = await createTasksFromProposals(
        selectedProposals,
        result?.source || composerDraft
      );
      if (latestDraft.current.trim() === result?.source.trim()) {
        setComposerDraft(result.overflowRemainderText ?? "");
      }

      const chosenIndex = selectedProposals.findIndex((p) => p.id === startTaskId);
      const targetTask = created[chosenIndex >= 0 ? chosenIndex : 0];
      if (targetTask) {
        router.push(`/tasks/${targetTask.id}`);
      } else {
        router.push("/workspace");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save tasks.");
      commitLock.current = false;
      setSaving(false);
    }
  };

  const renderedSourceWithHighlight = useMemo(() => {
    const src = result?.source ?? "";
    if (!src) return null;
    if (!highlightedSpan || highlightedSpan[1] <= highlightedSpan[0]) {
      return <span>{src}</span>;
    }
    const [start, end] = highlightedSpan;
    const before = codePointSlice(src, 0, start);
    const mid = codePointSlice(src, start, end);
    const after = codePointSlice(src, end);
    return (
      <>
        <span>{before}</span>
        <mark className="rounded-[4px] bg-[#EEF3FF] px-1 text-[#1749C6] font-medium">
          {mid}
        </mark>
        <span>{after}</span>
      </>
    );
  }, [result?.source, highlightedSpan]);

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/workspace"
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#526071] hover:text-[#151C2B] no-underline"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Today</span>
          </Link>
          {result && (
            <span className="text-[12.5px] font-medium text-[#526071]">
              Dates anchored to {result.referenceDateIso} ({result.timeZone})
            </span>
          )}
        </div>

        {/* Editable Capture Box */}
        <TaskComposer
          compact
          onSubmitCapture={(text) => runDeterministicSplit(text)}
          submitLabel="Re-split tasks"
          submitting={loadingModel}
        />

        {errorMsg && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-[13.5px] text-[#B42318]"
          >
            {errorMsg}
          </div>
        )}

        {/* Proposal Review List */}
        {result && (
          <section aria-labelledby="split-review-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 id="split-review-heading" className="v2-page-title">
                  {t(languageCode, "splitFound", { count: selectedProposals.length })}
                </h1>
                <p className="mt-1 text-[14px] text-[#526071]">
                  All new tasks start private in Personal. Edit titles, modes, or dates before
                  saving.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {undoStack.length > 0 && (
                  <button type="button" onClick={handleUndo} className="v2-btn-secondary">
                    <Undo2 className="h-4 w-4" />
                    <span>Undo</span>
                  </button>
                )}
                {capabilities?.paidLiveEnabled && (
                  <button
                    type="button"
                    disabled={loadingModel}
                    onClick={runLiveSarvamSplit}
                    className="v2-btn-secondary"
                  >
                    {loadingModel ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4 text-[#1749C6]" />
                    )}
                    <span>Refine split</span>
                  </button>
                )}
              </div>
            </div>

            {/* Original Capture with Live Span Highlight */}
            <div className="v2-panel-muted p-4 text-[14px] text-[#151C2B]">
              <p className="mb-1 text-[12.5px] font-medium text-[#526071]">
                Original note (hover a task to see its source words)
              </p>
              <p className="leading-relaxed">{renderedSourceWithHighlight}</p>
            </div>

            {result.ambiguousDateQuestion && (
              <div className="rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-4 py-3 text-[13.5px] text-[#855000]">
                {result.ambiguousDateQuestion}
              </div>
            )}

            {result.overflowRemainderText && (
              <div className="rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-4 py-3 text-[13.5px] text-[#855000]">
                <p className="font-semibold">
                  Showing first 12 tasks to keep your list manageable.
                </p>
                <p className="mt-1">
                  After saving, return to Today to sort the remaining text: &ldquo;{result.overflowRemainderText}&rdquo;
                </p>
              </div>
            )}

            {/* Editable Proposal Rows */}
            <div className="space-y-3">
              {proposals.map((prop, index) => {
                const isSelected = prop.selected !== false;
                const isChosenStart = startTaskId === prop.id;
                return (
                  <div
                    key={prop.id}
                    onMouseEnter={() => setHighlightedSpan(prop.sourceSpan)}
                    onMouseLeave={() => setHighlightedSpan(null)}
                    className={`v2-panel p-4 ${
                      !isSelected ? "opacity-60 bg-[#F7F8FA]" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        aria-label={`Include task ${prop.title}`}
                        onChange={(e) =>
                          updateProposal(prop.id, { selected: e.target.checked })
                        }
                        className="mt-2.5 h-4 w-4 accent-[#1749C6]"
                      />

                      <div className="min-w-0 flex-1 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="sr-only" htmlFor={`prop-title-${prop.id}`}>
                            Task title
                          </label>
                          <input
                            id={`prop-title-${prop.id}`}
                            type="text"
                            value={prop.title}
                            onChange={(e) =>
                              updateProposal(prop.id, { title: e.target.value })
                            }
                            className="v2-input flex-1 min-w-[220px] font-semibold"
                          />
                          <SkillBadge skill={prop.skill} />
                        </div>

                        {prop.duplicateOfTitle && (
                          <div className="flex items-center gap-2 rounded-[8px] border border-[#F5D491] bg-[#FFF6E5] px-3 py-1.5 text-[12.5px] text-[#855000]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Similar open task already exists: &ldquo;{prop.duplicateOfTitle}
                              &rdquo;. Keeping separate unless you uncheck this item.
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-[13px]">
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`prop-mode-${prop.id}`}
                              className="text-[#526071] font-medium"
                            >
                              Way to work:
                            </label>
                            <select
                              id={`prop-mode-${prop.id}`}
                              value={prop.mode}
                              onChange={(e) =>
                                updateProposal(prop.id, {
                                  mode: e.target.value as OperatingMode,
                                })
                              }
                              className="min-h-[38px] rounded-[8px] border border-[#CBD2DC] bg-[#FFFFFF] px-2.5 text-[13px] text-[#151C2B]"
                            >
                              <option value="do_for_me">
                                {t(languageCode, "modeDoForMe")}
                              </option>
                              <option value="do_with_me">
                                {t(languageCode, "modeDoWithMe")}
                              </option>
                              <option value="help_start">
                                {t(languageCode, "modeHelpStart")}
                              </option>
                            </select>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-[#526071]" />
                            <label
                              htmlFor={`prop-due-${prop.id}`}
                              className="text-[#526071] font-medium"
                            >
                              Due date:
                            </label>
                            <input
                              id={`prop-due-${prop.id}`}
                              type="date"
                              value={prop.dueDate ?? ""}
                              onChange={(e) =>
                                updateProposal(prop.id, {
                                  dueDate: e.target.value || null,
                                  dueReason: e.target.value ? "Set by you" : null,
                                })
                              }
                              className="min-h-[38px] rounded-[8px] border border-[#CBD2DC] bg-[#FFFFFF] px-2 text-[13px] text-[#151C2B]"
                            />
                            {prop.dueReason && (
                              <span className="text-[12px] text-[#526071]">
                                ({prop.dueReason})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2E6EC]">
                          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[#151C2B]">
                            <input
                              type="radio"
                              name="start-first-task"
                              checked={isChosenStart}
                              disabled={!isSelected}
                              onChange={() => setStartTaskId(prop.id)}
                              className="h-4 w-4 accent-[#1749C6]"
                            />
                            <span>Start this task first</span>
                          </label>

                          <div className="flex items-center gap-2">
                            {index > 0 && (
                              <button
                                type="button"
                                onClick={() => handleMergeWithPrevious(index)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-[8px] border border-[#E2E6EC] px-2.5 text-[12.5px] font-medium text-[#526071] hover:bg-[#F7F8FA] hover:text-[#151C2B]"
                              >
                                <GitMerge className="h-3.5 w-3.5" />
                                <span>Merge above</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSplitProposal(index)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-[8px] border border-[#E2E6EC] px-2.5 text-[12.5px] font-medium text-[#526071] hover:bg-[#F7F8FA] hover:text-[#151C2B]"
                            >
                              <Scissors className="h-3.5 w-3.5" />
                              <span>Split</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleAddBlankTask}
                className="v2-btn-secondary"
              >
                <Plus className="h-4 w-4" />
                <span>Add another task</span>
              </button>

              <button
                type="button"
                disabled={saving || selectedProposals.length === 0}
                onClick={handleCommitTasks}
                className="v2-btn-primary"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Saving tasks...</span>
                  </>
                ) : (
                  <>
                    <span>
                      Save {selectedProposals.length} task
                      {selectedProposals.length === 1 ? "" : "s"} &amp; start chosen
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
