"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  Pause,
  Play,
  RotateCcw,
  Save,
} from "lucide-react";
import type { StudyOutlineItem, StudyStartData, TaskRecord } from "@/types/task";
import {
  buildInitialStudyData, everydayStarter,
  buildStudyMarkdownArtifact,
  getEffectiveTimerElapsedMs,
  pauseStudyTimer,
  startStudyTimer,
} from "@/lib/tasks/guided-skills";
import { SpokenSummaryPlayer } from "@/components/v2/VoiceCaptureBar";

function formatRemaining(totalSec: number, elapsedMs: number): string {
  const remainingSec = Math.max(0, Math.ceil(totalSec - elapsedMs / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface StudyWorkbenchProps {
  task: TaskRecord;
  canEdit: boolean;
  saving: boolean;
  onSaveStudy: (data: StudyStartData) => Promise<void>;
  onConfirmFirstStep: (data: StudyStartData) => Promise<void>;
}

export function StudyWorkbench({
  task,
  canEdit,
  saving,
  onSaveStudy,
  onConfirmFirstStep,
}: StudyWorkbenchProps) {
  const initialStudy: StudyStartData = useMemo(
    () => task.studyData ?? (task.skill === "study_start" ? buildInitialStudyData(task.description, task.title) : everydayStarter(task)),
    [task]
  );

  const [study, setStudy] = useState<StudyStartData>(initialStudy);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    setStudy(initialStudy);
  }, [initialStudy]);

  // Timestamp-backed tick: computes real wall-clock elapsed time even across tab sleeps/reloads
  useEffect(() => {
    if (study.timerStartedAtMs === null) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(interval);
  }, [study.timerStartedAtMs]);

  const elapsedMs = getEffectiveTimerElapsedMs(study, nowMs);
  const timerRunning = study.timerStartedAtMs !== null;
  const timerFinished = elapsedMs >= study.timerDurationSec * 1000;

  const handleStartTimer = async () => {
    const started = startStudyTimer(study, Date.now());
    setStudy(started);
    setNowMs(Date.now());
    await onSaveStudy(started);
  };

  const handlePauseTimer = async () => {
    const paused = pauseStudyTimer(study, Date.now());
    setStudy(paused);
    setNowMs(Date.now());
    await onSaveStudy(paused);
  };

  const handleResetTimer = async () => {
    const reset: StudyStartData = {
      ...study,
      timerElapsedMs: 0,
      timerStartedAtMs: null,
    };
    setStudy(reset);
    await onSaveStudy(reset);
  };

  const updateSlide = (id: string, patch: Partial<StudyOutlineItem>) => {
    setStudy((prev) => ({
      ...prev,
      outlineItems: prev.outlineItems.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleSaveNotes = async () => {
    await onSaveStudy(study);
    setSaveNotice("Outline and notes saved.");
  };

  const handleExportMarkdown = () => {
    const artifact = buildStudyMarkdownArtifact(task, study);
    const blob = new Blob([artifact.contentMarkdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${study.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-outline.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const spokenSummary = `Guided start for ${study.topic}. Your first five-minute step is: ${study.firstTinyAction}. You have ${study.outlineItems.length} editable steps ready.`;

  return (
    <div className="space-y-6">
      {/* First Tiny Action + 5-Minute Focus Timer */}
      <section className="v2-panel p-5 space-y-4" aria-label="First 5-minute action">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[13px] font-medium text-[#1D4ED8]">
              Start here · 5-minute step
            </p>
            <h3 className="text-[20px] font-semibold text-[#151C2B]">
              {study.firstTinyAction}
            </h3>
            <p className="text-[13.5px] text-[#526071]">
              Focus on one small concrete start. Reaching 00:00 will ask you to confirm, and it
              never marks the task finished automatically.
            </p>
          </div>

          <div className="flex flex-col items-end gap-2">
            <div
              data-testid="study-timer-clock"
              className="flex items-center gap-2 rounded-[12px] border border-[#E2E6EC] bg-[#F7F8FA] px-4 py-2 text-[22px] font-semibold tabular-nums text-[#151C2B]"
            >
              <Clock className="h-5 w-5 text-[#1749C6]" />
              <span>{formatRemaining(study.timerDurationSec, elapsedMs)}</span>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                {!timerRunning ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleStartTimer}
                    className="v2-btn-primary"
                  >
                    <Play className="h-4 w-4" />
                    <span>{elapsedMs > 0 ? "Resume timer" : "Start 5-min timer"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handlePauseTimer}
                    className="v2-btn-secondary"
                  >
                    <Pause className="h-4 w-4" />
                    <span>Pause</span>
                  </button>
                )}
                {elapsedMs > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleResetTimer}
                    className="v2-btn-secondary"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {timerFinished && !study.firstStepConfirmed && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#B7E1CD] bg-[#EAF6F0] px-4 py-3 text-[13.5px] text-[#116344]"
          >
            <span>
              5-minute block complete. Ready to confirm you finished your first step?
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void onConfirmFirstStep({
                  ...pauseStudyTimer(study, Date.now()),
                  firstStepConfirmed: true,
                })
              }
              className="v2-btn-primary"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Confirm first step done</span>
            </button>
          </div>
        )}

        {/* Learner Notes (Persisted across reload) */}
        <div>
          <label
            htmlFor="study-learner-notes"
            className="block text-[13.5px] font-semibold text-[#151C2B]"
          >
            Your notes
          </label>
          <textarea
            id="study-learner-notes"
            rows={4}
            disabled={!canEdit}
            value={study.learnerNotes}
            onChange={(e) => {
              setSaveNotice(null);
              setStudy((p) => ({ ...p, learnerNotes: e.target.value }));
            }}
            placeholder="Write one concrete observation or example in your own words..."
            className="v2-input mt-1.5 w-full resize-y leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] text-[#116344]">
            {saveNotice ?? (study.firstStepConfirmed ? "First step confirmed." : "")}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveNotes}
                className="v2-btn-secondary"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? "Saving..." : "Save notes & outline"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="v2-btn-secondary"
            >
              <Download className="h-4 w-4" />
              <span>Export Markdown (.md)</span>
            </button>
            {canEdit && !study.firstStepConfirmed && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void onConfirmFirstStep({
                    ...pauseStudyTimer(study, Date.now()),
                    firstStepConfirmed: true,
                  })
                }
                className="v2-btn-primary"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Confirm first step</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Editable 5-Slide Outline */}
      <section className="v2-panel p-5 space-y-3" aria-label="Editable outline">
        <div className="flex items-center justify-between">
          <h3 className="v2-section-title">
            Editable {study.outlineItems.length}-{study.format === "slides" ? "slide" : "step"} outline: {study.topic}
          </h3>
          <span className="text-[12.5px] text-[#526071]">
            Edit any heading or prompt directly
          </span>
        </div>

        <div className="space-y-3">
          {study.outlineItems.map((slide, idx) => (
            <div
              key={slide.id}
              className="rounded-[10px] border border-[#E2E6EC] bg-[#FFFFFF] p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  aria-label={`Slide ${idx + 1} heading`}
                  value={slide.heading}
                  onChange={(e) => updateSlide(slide.id, { heading: e.target.value })}
                  className="v2-input flex-1 font-semibold"
                />
                {slide.needsVerification && (
                  <span className="v2-badge v2-badge-waiting">
                    Verify local numbers before quoting
                  </span>
                )}
              </div>
              <textarea
                rows={2}
                disabled={!canEdit}
                aria-label={`Slide ${idx + 1} prompt`}
                value={slide.prompt}
                onChange={(e) => updateSlide(slide.id, { prompt: e.target.value })}
                className="v2-input w-full text-[13.5px] text-[#526071]"
              />
            </div>
          ))}
        </div>
      </section>

      <SpokenSummaryPlayer
        sourceText={spokenSummary}
        targetLanguage={task.outputLanguage}
        label="Listen to guided start"
        showLanguagePicker
      />
    </div>
  );
}
