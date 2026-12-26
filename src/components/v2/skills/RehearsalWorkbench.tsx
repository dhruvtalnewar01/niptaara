"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Upload,
} from "lucide-react";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";
import type { RehearsalData, TaskRecord } from "@/types/task";
import {
  buildInitialRehearsalData,
  evaluateRehearsalTurnDeterministic,
  getNextRehearsalQuestion,
} from "@/lib/tasks/guided-skills";
import { SpokenSummaryPlayer, VoiceCaptureBar } from "@/components/v2/VoiceCaptureBar";

export interface RehearsalWorkbenchProps {
  task: TaskRecord;
  canEdit: boolean;
  saving: boolean;
  voiceAgentRelayEnabled: boolean;
  contentStudioDubbingEnabled: boolean;
  onSaveRehearsal: (data: RehearsalData) => Promise<void>;
  onAcceptSummary: (data: RehearsalData) => Promise<void>;
}

export function RehearsalWorkbench({
  task,
  canEdit,
  saving,
  voiceAgentRelayEnabled,
  contentStudioDubbingEnabled,
  onSaveRehearsal,
  onAcceptSummary,
}: RehearsalWorkbenchProps) {
  const initialData: RehearsalData = useMemo(
    () =>
      task.rehearsalData ??
      buildInitialRehearsalData(task.description, task.outputLanguage),
    [task.rehearsalData, task.description, task.outputLanguage]
  );

  const [data, setData] = useState<RehearsalData>(initialData);
  const [turnDraft, setTurnDraft] = useState("");
  const [responseMedium, setResponseMedium] = useState<"text" | "voice">("text");
  const [showStudio, setShowStudio] = useState(false);
  const [captionsSrt, setCaptionsSrt] = useState(
    initialData.savedOpeningLine
      ? `1\n00:00:00,000 --> 00:00:05,000\n${initialData.savedOpeningLine}\n`
      : ""
  );
  const [ownedConsent, setOwnedConsent] = useState(false);
  const [dubTargetLang, setDubTargetLang] = useState<IndicLangCode>("hi-IN");
  const [dubFile, setDubFile] = useState<File | null>(null);
  const [dubSubmitting, setDubSubmitting] = useState(false);
  const [dubStatusMsg, setDubStatusMsg] = useState<string | null>(null);
  const [dubErrorMsg, setDubErrorMsg] = useState<string | null>(null);

  const handleStartDubbing = async () => {
    if (!dubFile || !ownedConsent) return;
    setDubSubmitting(true);
    setDubErrorMsg(null);
    setDubStatusMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", dubFile, dubFile.name);
      fd.append("taskId", task.id);
      fd.append("sourceLanguage", data.practiceLanguage);
      fd.append("targetLanguage", dubTargetLang);
      fd.append("clipDurationSec", "10");
      fd.append("captionsSrt", captionsSrt);
      fd.append("scriptText", data.savedOpeningLine || data.goal);
      fd.append("consentOwnedMedia", "true");
      fd.append("optInPaidDub", "true");

      const res = await fetch("/api/v2/dubbing", {
        method: "POST",
        body: fd,
      });
      const body = (await res.json().catch(() => null)) as {
        job?: { jobId: string; status: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !body?.job) {
        throw new Error(body?.error?.message ?? "Dubbing request could not start.");
      }
      setDubStatusMsg(
        `Sarvam Dubbing job ${body.job.jobId} status: ${body.job.status}. Captions remain downloadable below.`
      );
    } catch (err) {
      setDubErrorMsg(err instanceof Error ? err.message : "Dubbing submission failed.");
    } finally {
      setDubSubmitting(false);
    }
  };

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  const nextQuestion = getNextRehearsalQuestion(data);

  const handleSubmitTurn = async () => {
    if (!turnDraft.trim() || !nextQuestion) return;
    const updated = evaluateRehearsalTurnDeterministic(
      data,
      turnDraft.trim(),
      responseMedium
    );
    setData(updated);
    setTurnDraft("");
    setResponseMedium("text");
    await onSaveRehearsal(updated);
  };

  const handleDownloadSrt = () => {
    const blob = new Blob([captionsSrt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `niptaara-captions-${task.id}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const spokenSummary = [
    data.savedOpeningLine ? `Opening line: ${data.savedOpeningLine}` : "",
    data.keyImprovement ? `Key improvement: ${data.keyImprovement}` : "",
    data.nextStep ? `Next step: ${data.nextStep}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-6">
      {/* Rehearsal Setup */}
      <section className="v2-panel p-5 space-y-4" aria-label="Rehearsal setup">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="v2-section-title">
              3-turn conversation rehearsal ({data.turns.length}/{data.maxTurns} turns)
            </h3>
            <p className="text-[13px] text-[#526071]">
              Reply by voice or text — switching preserves every turn. Feedback cites your exact
              words without judging accent or personality.
            </p>
          </div>
          <span className="v2-badge v2-badge-success">
            {voiceAgentRelayEnabled
              ? "Live Voice AI (S09 · Saaras + 105B + Bulbul)"
              : "Saaras v4 voice + Bulbul v4 audio turns"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="rehearsal-scenario" className="block text-[12.5px] font-semibold text-[#526071]">
              Scenario
            </label>
            <select
              id="rehearsal-scenario"
              disabled={!canEdit}
              value={data.scenario}
              onChange={(e) =>
                setData((p) => ({
                  ...p,
                  scenario: e.target.value as RehearsalData["scenario"],
                }))
              }
              className="v2-input mt-1 w-full"
            >
              <option value="interview">Interview</option>
              <option value="customer_call">Customer call</option>
              <option value="difficult_call">Difficult call</option>
            </select>
          </div>
          <div>
            <label htmlFor="rehearsal-lang" className="block text-[12.5px] font-semibold text-[#526071]">
              Practice language
            </label>
            <select
              id="rehearsal-lang"
              disabled={!canEdit}
              value={data.practiceLanguage}
              onChange={(e) =>
                setData((p) => ({
                  ...p,
                  practiceLanguage: e.target.value as IndicLangCode,
                }))
              }
              className="v2-input mt-1 w-full"
            >
              {INDIC_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeName} · {l.englishName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rehearsal-goal" className="block text-[12.5px] font-semibold text-[#526071]">
              Goal
            </label>
            <input
              id="rehearsal-goal"
              type="text"
              disabled={!canEdit}
              value={data.goal}
              onChange={(e) => setData((p) => ({ ...p, goal: e.target.value }))}
              className="v2-input mt-1 w-full"
            />
          </div>
        </div>
      </section>

      {/* Previous Turns & Single Concrete Feedback */}
      {data.turns.length > 0 && (
        <section className="space-y-3" aria-label="Completed rehearsal turns">
          {data.turns.map((turn) => (
            <div key={turn.turnNumber} className="v2-panel p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[12.5px] text-[#526071]">
                <span className="font-semibold text-[#151C2B]">
                  Turn {turn.turnNumber} · {turn.responseMedium === "voice" ? "Voice" : "Text"}
                </span>
              </div>
              <p className="text-[13.5px] text-[#526071]">
                <strong>Prompt:</strong> {turn.prompt}
              </p>
              <div className="rounded-[8px] border border-[#E2E6EC] bg-[#F7F8FA] p-3 text-[14px] text-[#151C2B]">
                {turn.userResponse}
              </div>
              <div className="flex items-start gap-2 rounded-[8px] border border-[#C9D8FB] bg-[#EEF3FF] p-3 text-[13.5px] text-[#151C2B]">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#1749C6]" />
                <span>
                  <strong>One improvement:</strong> {turn.specificImprovement}
                </span>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Next Turn Input (up to 3 turns) */}
      {nextQuestion && canEdit && (
        <section className="v2-panel p-5 space-y-3" aria-label="Current rehearsal prompt">
          <div className="flex items-start gap-2.5">
            <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#1749C6]" />
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#1749C6]">
                Turn {data.turns.length + 1} of {data.maxTurns}
              </p>
              <p className="mt-0.5 text-[16px] font-semibold text-[#151C2B]">
                {nextQuestion}
              </p>
            </div>
          </div>

          <VoiceCaptureBar
            locale={data.practiceLanguage}
            currentText={turnDraft}
            enableLongNote={false}
            onTranscript={(transcript) => {
              setTurnDraft((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
              setResponseMedium("voice");
            }}
            onAppendText={(combined) => {
              setTurnDraft(combined);
              setResponseMedium("voice");
            }}
          />

          <label htmlFor="rehearsal-turn-input" className="sr-only">
            Your rehearsal response
          </label>
          <textarea
            id="rehearsal-turn-input"
            rows={3}
            value={turnDraft}
            onChange={(e) => setTurnDraft(e.target.value)}
            placeholder="Speak above or type what you would actually say..."
            className="v2-input w-full"
          />

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving || !turnDraft.trim()}
              onClick={handleSubmitTurn}
              className="v2-btn-primary"
            >
              <Send className="h-4 w-4" />
              <span>{saving ? "Evaluating..." : `Submit Turn ${data.turns.length + 1}`}</span>
            </button>
          </div>
        </section>
      )}

      {/* Saved Takeaways */}
      <section className="v2-panel p-5 space-y-3" aria-label="Saved rehearsal takeaways">
        <h3 className="v2-section-title">Saved script &amp; next step</h3>
        <div className="space-y-3">
          <div>
            <label htmlFor="rehearsal-opening" className="block text-[13px] font-semibold text-[#151C2B]">
              Opening line
            </label>
            <textarea
              id="rehearsal-opening"
              rows={2}
              disabled={!canEdit}
              value={data.savedOpeningLine}
              onChange={(e) => setData((p) => ({ ...p, savedOpeningLine: e.target.value }))}
              className="v2-input mt-1 w-full"
            />
          </div>
          <div>
            <label htmlFor="rehearsal-improvement" className="block text-[13px] font-semibold text-[#151C2B]">
              Key improvement
            </label>
            <textarea
              id="rehearsal-improvement"
              rows={2}
              disabled={!canEdit}
              value={data.keyImprovement}
              onChange={(e) => setData((p) => ({ ...p, keyImprovement: e.target.value }))}
              className="v2-input mt-1 w-full"
            />
          </div>
          <div>
            <label htmlFor="rehearsal-next" className="block text-[13px] font-semibold text-[#151C2B]">
              Next step
            </label>
            <input
              id="rehearsal-next"
              type="text"
              disabled={!canEdit}
              value={data.nextStep}
              onChange={(e) => setData((p) => ({ ...p, nextStep: e.target.value }))}
              className="v2-input mt-1 w-full"
            />
          </div>
        </div>

        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSaveRehearsal(data)}
              className="v2-btn-secondary"
            >
              Save edits
            </button>
            <button
              type="button"
              disabled={saving || (!data.savedOpeningLine.trim() && data.turns.length === 0)}
              onClick={() => void onAcceptSummary(data)}
              className="v2-btn-primary"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Accept rehearsal summary</span>
            </button>
          </div>
        )}
      </section>

      {spokenSummary && (
        <SpokenSummaryPlayer
          sourceText={spokenSummary}
          targetLanguage={data.practiceLanguage}
          label="Listen to your opening line & takeaway"
          showLanguagePicker
        />
      )}

      {/* Content Studio (S10 Sarvam Dubbing & SRT Captions Fallback) */}
      <section className="v2-panel p-5 space-y-3" aria-label="Content studio captions and dubbing">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-[#526071]" />
            <h3 className="text-[15px] font-semibold text-[#151C2B]">
              Content Studio — Captions &amp; Dubbing (S10)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowStudio((v) => !v)}
            className="v2-btn-secondary"
          >
            {showStudio ? "Hide studio" : "Prepare localized captions"}
          </button>
        </div>

        {showStudio && (
          <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
            <p className="text-[13px] text-[#475569]">
              {contentStudioDubbingEnabled
                ? "Sarvam Dubbing (S10) is live for owned, consented clips up to 15 seconds (max 4.0 MB), alongside editable SRT captions."
                : "Edit and export SRT captions locally right now."}
            </p>
            <label className="flex items-center gap-2 text-[13px] text-[#0F172A]">
              <input
                type="checkbox"
                checked={ownedConsent}
                onChange={(e) => setOwnedConsent(e.target.checked)}
                className="h-4 w-4 accent-[#2563EB]"
              />
              <span>I own or have explicit speaker consent for this short clip (&le; 15s, &le; 4.0 MB).</span>
            </label>

            {contentStudioDubbingEnabled && (
              <div className="grid gap-3 sm:grid-cols-2 rounded-[12px] border border-[#E2E8F0] bg-white/80 p-3">
                <div>
                  <label htmlFor="dub-clip-file" className="block text-[12.5px] font-semibold text-[#0F172A]">
                    Audio or video clip (&le; 15s, &le; 4 MB)
                  </label>
                  <input
                    id="dub-clip-file"
                    type="file"
                    accept="audio/*,video/mp4,video/webm"
                    onChange={(e) => setDubFile(e.target.files?.[0] ?? null)}
                    className="mt-1 block w-full text-[13px] text-[#475569]"
                  />
                </div>
                <div>
                  <label htmlFor="dub-target-lang" className="block text-[12.5px] font-semibold text-[#0F172A]">
                    Dub target language
                  </label>
                  <select
                    id="dub-target-lang"
                    value={dubTargetLang}
                    onChange={(e) => setDubTargetLang(e.target.value as IndicLangCode)}
                    className="v2-input mt-1 w-full text-[13px]"
                  >
                    {INDIC_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.nativeName} · {l.englishName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <textarea
              rows={4}
              aria-label="Editable SRT captions"
              placeholder="Write or paste SRT captions for your clip..."
              value={captionsSrt}
              onChange={(e) => setCaptionsSrt(e.target.value)}
              className="v2-input w-full font-mono text-[13px]"
            />

            {dubStatusMsg && (
              <p role="status" className="text-[13px] font-medium text-[#047857]">
                {dubStatusMsg}
              </p>
            )}
            {dubErrorMsg && (
              <p role="alert" className="text-[13px] font-medium text-[#B91C1C]">
                {dubErrorMsg}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              {contentStudioDubbingEnabled && (
                <button
                  type="button"
                  disabled={!dubFile || !ownedConsent || dubSubmitting}
                  onClick={() => void handleStartDubbing()}
                  className="v2-btn-primary"
                >
                  {dubSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>{dubSubmitting ? "Starting dub..." : "Start Sarvam Dubbing"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={!captionsSrt.trim()}
                onClick={handleDownloadSrt}
                className="v2-btn-secondary"
              >
                <Download className="h-4 w-4" />
                <span>Download captions (.srt)</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
