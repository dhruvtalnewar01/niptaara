"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { encodeBlobToWav16kMono } from "@/lib/audio/wav-encoder";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import {
  t,
  verifyTranslationFidelity,
  type TranslationFidelityResult,
} from "@/lib/i18n/messages";
import { truncateAtSentenceBoundary } from "@/lib/sarvam/schemas";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";

const MAX_AUDIO_UPLOAD_BYTES = 4 * 1024 * 1024; // 4.0 MB strict guard
const MAX_SHORT_CAPTURE_SECONDS = 28; // Saaras v4 short capture limit
const MAX_BULBUL_CHARS = 1800; // Bulbul v4 Flash sentence-boundary cap

export type VoiceCaptureEngine = "stt" | "dictate";

export interface VoiceCaptureResult {
  transcript: string;
  rawTranscript?: string;
  detectedLanguage?: string;
  latencyMs: number;
  engine: VoiceCaptureEngine;
  structuredOutput?: Record<string, unknown> | null;
  degradedReason?: string | null;
}

export interface VoiceCaptureBarProps {
  locale?: IndicLangCode;
  /** Current composer text — always preserved on permission refusal or audio failure */
  currentText?: string;
  onTranscript: (transcript: string, meta: VoiceCaptureResult) => void;
  onAppendText?: (combinedText: string, meta: VoiceCaptureResult) => void;
  enableLongNote?: boolean;
  disabled?: boolean;
  className?: string;
}

interface ParsedHttpError {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
}

async function readApiError(res: Response): Promise<ParsedHttpError> {
  let code =
    res.status === 402
      ? "INSUFFICIENT_CREDITS"
      : res.status === 429
        ? "RATE_LIMITED"
        : "AUDIO_ERROR";
  let message = `Audio request failed (HTTP ${res.status}).`;
  let retryable = res.status === 429 || res.status >= 500;

  try {
    const body = (await res.json()) as {
      error?: {
        code?: string;
        message?: string;
        retryable?: boolean;
      };
    };
    if (body?.error) {
      if (body.error.code) code = body.error.code;
      if (body.error.message) message = body.error.message;
      if (typeof body.error.retryable === "boolean") {
        retryable = body.error.retryable;
      }
    }
  } catch {
    // Non-JSON response; keep safe HTTP fallback message
  }

  if (res.status === 402) {
    retryable = false;
  }

  return { status: res.status, code, message, retryable };
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

function base64ToAudioObjectUrl(base64: string, mimeType = "audio/mpeg"): string | null {
  try {
    const stripped = base64.replace(/^data:audio\/[a-z0-9+.-]+;base64,/i, "");
    const binary = window.atob(stripped);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function VoiceCaptureBar({
  locale,
  currentText,
  onTranscript,
  onAppendText,
  enableLongNote = true,
  disabled = false,
  className = "",
}: VoiceCaptureBarProps) {
  const { languageCode: contextLocale } = useNiptaaraLanguage();
  const activeLocale = locale ?? contextLocale;

  const [recordingEngine, setRecordingEngine] = useState<VoiceCaptureEngine | null>(
    null
  );
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerIdRef = useRef<number | null>(null);
  const startedAtMsRef = useRef<number>(0);
  const reachedCutoffRef = useRef<boolean>(false);
  const activeEngineRef = useRef<VoiceCaptureEngine>("stt");
  const abortControllerRef = useRef<AbortController | null>(null);

  const stopAllMediaTracks = useCallback(() => {
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop error during unmount cleanup
        }
      }
      stopAllMediaTracks();
    };
  }, [stopAllMediaTracks]);

  const deliverTranscript = useCallback(
    (cleanTranscript: string, meta: VoiceCaptureResult) => {
      const trimmed = cleanTranscript.trim();
      if (!trimmed) {
        setErrorBanner(
          hasSavedDraft(currentText)
            ? `${t(activeLocale, "retrySaved")} (No speech detected.)`
            : "No speech was detected in that audio clip. Try speaking closer to the microphone."
        );
        return;
      }
      onTranscript(trimmed, meta);
      if (onAppendText) {
        const prefix = currentText?.trim() ?? "";
        const combined = prefix ? `${prefix} ${trimmed}` : trimmed;
        onAppendText(combined, meta);
      }
    },
    [activeLocale, currentText, onAppendText, onTranscript]
  );

  const submitDictateAudio = useCallback(
    async (fileToSend: File, approxDurationSec: number) => {
      if (fileToSend.size <= 0) {
        setErrorBanner("Selected audio file is empty.");
        return;
      }
      if (fileToSend.size > MAX_AUDIO_UPLOAD_BYTES) {
        setErrorBanner(
          `Audio size (${formatMegabytes(fileToSend.size)}) exceeds the 4.0 MB limit. Your typed draft is intact.`
        );
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsBusy(true);
      setErrorBanner(null);
      setInfoNotice(null);

      const useAsyncJob = approxDurationSec > MAX_SHORT_CAPTURE_SECONDS;
      setStatusMessage(
        useAsyncJob
          ? "Uploading long audio note to Sarvam Dictate async job..."
          : "Cleaning voice note with Sarvam Dictate..."
      );

      try {
        const formData = new FormData();
        formData.append("audio", fileToSend);
        formData.append(
          "languageCode",
          activeLocale === "en-IN" ? "en-IN" : "unknown"
        );
        formData.append("mode", useAsyncJob ? "job" : "clip");

        const res = await fetch("/api/sarvam/dictate", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        if (!res.ok) {
          const err = await readApiError(res);
          const draftHint = hasSavedDraft(currentText)
            ? ` ${t(activeLocale, "retrySaved")}`
            : "";
          setErrorBanner(`${err.message}${draftHint}`);
          return;
        }

        const payload = (await res.json()) as {
          cleanedText: string;
          rawTranscript: string;
          structuredOutput: Record<string, unknown> | null;
          degraded: string | null;
          jobId: string | null;
          status: "completed" | "processing" | "failed";
          latencyMs: number;
          error?: string;
        };

        if (payload.status === "completed") {
          const transcriptOut = payload.cleanedText || payload.rawTranscript || "";
          if (payload.degraded) {
            setInfoNotice(
              "Dictate returned raw ASR transcript so you can review numbers and names directly."
            );
          }
          deliverTranscript(transcriptOut, {
            transcript: transcriptOut,
            rawTranscript: payload.rawTranscript,
            latencyMs: payload.latencyMs ?? 0,
            engine: "dictate",
            structuredOutput: payload.structuredOutput,
            degradedReason: payload.degraded,
          });
          return;
        }

        if (payload.status === "failed" || !payload.jobId) {
          setErrorBanner(
            payload.error || "Sarvam Dictate could not process this audio note."
          );
          return;
        }

        // Poll async Dictate job (>28s notes or server-promoted clip)
        const jobId = payload.jobId;
        const pollStartedAt = Date.now();
        const maxPolls = 90;

        for (let attempt = 0; attempt < maxPolls; attempt += 1) {
          if (controller.signal.aborted) return;
          setStatusMessage(
            `Processing long note (job ${jobId.slice(0, 8)}, ${Math.round(
              (Date.now() - pollStartedAt) / 1000
            )}s)...`
          );

          await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => resolve(), 3500);
            controller.signal.addEventListener(
              "abort",
              () => {
                window.clearTimeout(timeout);
                reject(new DOMException("Aborted", "AbortError"));
              },
              { once: true }
            );
          });

          const pollRes = await fetch(
            `/api/sarvam/dictate?jobId=${encodeURIComponent(jobId)}`,
            { signal: controller.signal }
          );

          if (!pollRes.ok) {
            const err = await readApiError(pollRes);
            setErrorBanner(err.message);
            return;
          }

          const pollData = (await pollRes.json()) as {
            cleanedText: string;
            rawTranscript: string;
            structuredOutput: Record<string, unknown> | null;
            degraded: string | null;
            status: "completed" | "processing" | "failed";
            latencyMs: number;
            error?: string;
          };

          if (pollData.status === "completed") {
            const transcriptOut =
              pollData.cleanedText || pollData.rawTranscript || "";
            deliverTranscript(transcriptOut, {
              transcript: transcriptOut,
              rawTranscript: pollData.rawTranscript,
              latencyMs: Date.now() - pollStartedAt,
              engine: "dictate",
              structuredOutput: pollData.structuredOutput,
              degradedReason: pollData.degraded,
            });
            return;
          }

          if (pollData.status === "failed") {
            setErrorBanner(
              pollData.error || "Sarvam Dictate job failed. Typed text is untouched."
            );
            return;
          }
        }

        setErrorBanner(
          "Dictate job polling timed out. Your typed draft remains intact."
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setInfoNotice("Audio upload cancelled. Your typed text is preserved.");
          return;
        }
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Network error while contacting Sarvam Dictate."
        );
      } finally {
        setIsBusy(false);
        setStatusMessage("");
      }
    },
    [activeLocale, currentText, deliverTranscript]
  );

  const handleRecordedBlob = useCallback(
    async (
      rawBlob: Blob,
      engine: VoiceCaptureEngine,
      elapsedSec: number,
      hitShortCutoff: boolean
    ) => {
      if (rawBlob.size === 0) {
        setErrorBanner("No audio frames were captured. Check your microphone.");
        return;
      }

      setIsBusy(true);
      setErrorBanner(null);
      setInfoNotice(
        hitShortCutoff
          ? "Reached the 28-second short capture limit. Use Long Note for longer recordings."
          : null
      );
      setStatusMessage("Encoding 16 kHz mono WAV...");

      let wavFile: File;
      let decodedSeconds = elapsedSec;
      try {
        const encoded = await encodeBlobToWav16kMono(rawBlob);
        wavFile = encoded.file;
        decodedSeconds = Math.max(elapsedSec, Math.round(encoded.durationSeconds));
      } catch (encodeErr) {
        setIsBusy(false);
        setStatusMessage("");
        setErrorBanner(
          encodeErr instanceof Error
            ? `${encodeErr.message} Your typed text is preserved.`
            : "Could not encode 16 kHz WAV audio in this browser."
        );
        return;
      }

      if (wavFile.size <= 0 || wavFile.size > MAX_AUDIO_UPLOAD_BYTES) {
        setIsBusy(false);
        setStatusMessage("");
        setErrorBanner(
          `Encoded WAV (${formatMegabytes(
            wavFile.size
          )}) exceeds the 4.0 MB limit. Record a shorter segment; your typed draft is preserved.`
        );
        return;
      }

      if (engine === "dictate") {
        await submitDictateAudio(wavFile, decodedSeconds);
        return;
      }

      // Short voice capture via Saaras v4 (/api/sarvam/stt)
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        setStatusMessage("Transcribing with Saaras v4...");
        const formData = new FormData();
        formData.append("audio", wavFile);
        formData.append("languageCode", "unknown");

        const res = await fetch("/api/sarvam/stt", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        if (!res.ok) {
          const err = await readApiError(res);
          const draftHint = hasSavedDraft(currentText)
            ? ` ${t(activeLocale, "retrySaved")}`
            : "";
          setErrorBanner(`${err.message}${draftHint}`);
          return;
        }

        const data = (await res.json()) as {
          transcript: string;
          detectedLanguage?: string;
          latencyMs: number;
        };

        deliverTranscript(data.transcript ?? "", {
          transcript: data.transcript ?? "",
          detectedLanguage: data.detectedLanguage,
          latencyMs: data.latencyMs ?? 0,
          engine: "stt",
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setInfoNotice("Transcription cancelled. Your typed draft is intact.");
          return;
        }
        setErrorBanner(
          err instanceof Error
            ? `${err.message} Your typed draft is preserved.`
            : "Could not reach Speech-to-Text service."
        );
      } finally {
        setIsBusy(false);
        setStatusMessage("");
      }
    },
    [activeLocale, currentText, deliverTranscript, submitDictateAudio]
  );

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stopAllMediaTracks();
        setRecordingEngine(null);
      }
    } else {
      stopAllMediaTracks();
      setRecordingEngine(null);
    }
  }, [stopAllMediaTracks]);

  const startRecording = useCallback(
    async (engine: VoiceCaptureEngine) => {
      setErrorBanner(null);
      setInfoNotice(null);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function" ||
        typeof MediaRecorder === "undefined"
      ) {
        setErrorBanner(
          "Microphone capture is not supported in this browser. You can continue typing directly."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });

        stopAllMediaTracks();
        mediaStreamRef.current = stream;
        chunksRef.current = [];
        reachedCutoffRef.current = false;
        activeEngineRef.current = engine;

        const mimeType = pickRecorderMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;
        startedAtMsRef.current = Date.now();
        setElapsedSeconds(0);
        setRecordingEngine(engine);

        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onerror = () => {
          stopAllMediaTracks();
          setRecordingEngine(null);
          setErrorBanner(
            "Microphone recording was interrupted. Your typed draft is untouched."
          );
        };

        recorder.onstop = () => {
          const finalElapsed = Math.max(
            1,
            Math.round((Date.now() - startedAtMsRef.current) / 1000)
          );
          const recordedMime = recorder.mimeType || mimeType || "audio/webm";
          const recordedBlob = new Blob(chunksRef.current, {
            type: recordedMime,
          });
          const usedEngine = activeEngineRef.current;
          const hitCutoff = reachedCutoffRef.current;

          chunksRef.current = [];
          mediaRecorderRef.current = null;
          stopAllMediaTracks();
          setRecordingEngine(null);
          setElapsedSeconds(0);

          void handleRecordedBlob(recordedBlob, usedEngine, finalElapsed, hitCutoff);
        };

        recorder.start(250);

        timerIdRef.current = window.setInterval(() => {
          const secs = Math.floor((Date.now() - startedAtMsRef.current) / 1000);
          setElapsedSeconds(secs);

          // Short capture strictly stops at 28s; Long Note stops safely at 115s (~3.6 MB @ 16kHz 16-bit mono WAV)
          const ceilingSeconds =
            engine === "stt" ? MAX_SHORT_CAPTURE_SECONDS : 115;
          if (secs >= ceilingSeconds) {
            if (engine === "stt") {
              reachedCutoffRef.current = true;
            }
            if (
              mediaRecorderRef.current &&
              mediaRecorderRef.current.state !== "inactive"
            ) {
              try {
                mediaRecorderRef.current.stop();
              } catch {
                // Handled by cleanup
              }
            }
          }
        }, 250);
      } catch (err) {
        stopAllMediaTracks();
        setRecordingEngine(null);
        const denied =
          err instanceof DOMException &&
          (err.name === "NotAllowedError" ||
            err.name === "PermissionDeniedError" ||
            err.name === "SecurityError");

        setErrorBanner(
          denied
            ? "Microphone permission was declined. Your typed text is preserved—continue typing or allow microphone access to try again."
            : "Could not access a microphone. Your typed text is preserved."
        );
      }
    },
    [handleRecordedBlob, stopAllMediaTracks]
  );

  const handleAudioFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;

    setErrorBanner(null);
    setInfoNotice(null);

    if (picked.size <= 0) {
      setErrorBanner("Selected audio file is empty. Your typed text is preserved.");
      return;
    }

    if (picked.size > MAX_AUDIO_UPLOAD_BYTES) {
      setErrorBanner(
        `Selected file (${formatMegabytes(
          picked.size
        )}) exceeds the 4.0 MB upload budget. Choose an audio file under 4.0 MB.`
      );
      return;
    }

    // Approximate duration heuristic: > 900 KB compressed or > 28s WAV uses async Dictate job safely
    const approxSeconds =
      picked.name.toLowerCase().endsWith(".wav") && picked.size > 32000 * 28
        ? 45
        : picked.size > 900 * 1024
          ? 45
          : 20;
    await submitDictateAudio(picked, approxSeconds);
  };

  const handleCancelBusy = () => {
    abortControllerRef.current?.abort();
  };

  const isShortRecording = recordingEngine === "stt";
  const isLongRecording = recordingEngine === "dictate";
  const isAnyRecording = recordingEngine !== null;
  const remainingShortSeconds = Math.max(
    0,
    MAX_SHORT_CAPTURE_SECONDS - elapsedSeconds
  );

  return (
    <div className={`space-y-2 ${className}`.trim()}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Explicit Start / Stop Short Voice Capture (Saaras v4, 28s countdown, 16 kHz mono WAV) */}
        <button
          type="button"
          disabled={disabled || isBusy || isLongRecording}
          aria-pressed={isShortRecording}
          onClick={() => {
            if (isShortRecording) {
              stopRecording();
            } else {
              void startRecording("stt");
            }
          }}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border px-3.5 text-[14px] font-medium transition-colors duration-150 ${
            isShortRecording
              ? "border-[#B42318] bg-[#FEF3F2] text-[#B42318]"
              : "border-[#CBD2DC] bg-[#FFFFFF] text-[#151C2B] hover:bg-[#F7F8FA]"
          } disabled:cursor-not-allowed disabled:opacity-50`}
        >
          {isShortRecording ? (
            <>
              <Square className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
              <span>{t(activeLocale, "stopRecording")}</span>
              <span
                aria-live="off"
                className="rounded-[6px] border border-[#FECDCA] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[12px] font-semibold text-[#B42318] tabular-nums"
              >
                {formatClock(remainingShortSeconds)}
              </span>
            </>
          ) : (
            <>
              <Mic className="h-[18px] w-[18px] shrink-0 text-[#1749C6]" strokeWidth={1.85} />
              <span>{t(activeLocale, "speakButton")}</span>
              <span className="font-mono text-[12px] text-[#526071] tabular-nums">
                28s
              </span>
            </>
          )}
        </button>

        {/* Optional Long Note (>28s Dictate recording) & Audio File Picker (<= 4.0 MB budget shown upfront) */}
        {enableLongNote && (
          <>
            <button
              type="button"
              disabled={disabled || isBusy || isShortRecording}
              aria-pressed={isLongRecording}
              onClick={() => {
                if (isLongRecording) {
                  stopRecording();
                } else {
                  void startRecording("dictate");
                }
              }}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border px-3.5 text-[14px] font-medium transition-colors duration-150 ${
                isLongRecording
                  ? "border-[#B42318] bg-[#FEF3F2] text-[#B42318]"
                  : "border-[#CBD2DC] bg-[#FFFFFF] text-[#151C2B] hover:bg-[#F7F8FA]"
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {isLongRecording ? (
                <>
                  <Square className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
                  <span>{t(activeLocale, "stopRecording")} (Long note)</span>
                  <span className="rounded-[6px] border border-[#FECDCA] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[12px] font-semibold text-[#B42318] tabular-nums">
                    {formatClock(elapsedSeconds)}
                  </span>
                </>
              ) : (
                <>
                  <Mic className="h-[18px] w-[18px] shrink-0 text-[#526071]" strokeWidth={1.85} />
                  <span>Long note</span>
                </>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".wav,.mp3,.m4a,.webm,.ogg,.aac,.flac,audio/*"
              onChange={(e) => void handleAudioFileSelected(e)}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              disabled={disabled || isBusy || isAnyRecording}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#CBD2DC] bg-[#FFFFFF] px-3.5 text-[14px] font-medium text-[#151C2B] transition-colors duration-150 hover:bg-[#F7F8FA] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileAudio className="h-[18px] w-[18px] shrink-0 text-[#526071]" strokeWidth={1.85} />
              <span>Audio file</span>
              <span
                title="Maximum supported upload size per audio file"
                className="rounded-[6px] border border-[#E2E6EC] bg-[#F7F8FA] px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-[#526071] tabular-nums"
              >
                Max 4.0 MB
              </span>
            </button>
          </>
        )}

        {/* Active Processing Step Feedback */}
        {isBusy && (
          <div
            role="status"
            aria-live="polite"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] px-3 text-[13.5px] text-[#151C2B]"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#1749C6]" strokeWidth={2} />
            <span>{statusMessage || "Processing audio..."}</span>
            <button
              type="button"
              onClick={handleCancelBusy}
              aria-label="Cancel audio processing"
              className="ml-1 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-[8px] border border-[#CBD2DC] bg-[#FFFFFF] px-2 text-[12px] font-medium text-[#526071] hover:bg-[#F7F8FA]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Non-blocking informational notice */}
      {infoNotice && !errorBanner && (
        <div
          role="status"
          className="flex items-start justify-between gap-2.5 rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-3.5 py-2.5 text-[13.5px] text-[#855000]"
        >
          <span>{infoNotice}</span>
          <button
            type="button"
            onClick={() => setInfoNotice(null)}
            aria-label="Dismiss audio notice"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[#855000] hover:bg-[#FFFFFF]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}

      {/* Accessible error state preserving typed draft */}
      {errorBanner && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2.5 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[13.5px] text-[#B42318]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss audio error"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[#B42318] hover:bg-[#FFFFFF]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  );
}

function hasSavedDraft(text: string | undefined): boolean {
  return typeof text === "string" && text.trim().length > 0;
}

export interface SpokenSummaryPlayerProps {
  sourceText: string;
  sourceLanguage?: IndicLangCode;
  targetLanguage?: IndicLangCode;
  prelocalizedText?: string | null;
  speaker?: string;
  label?: string;
  showLanguagePicker?: boolean;
  className?: string;
}

interface LocalizedTranscriptState {
  key: string;
  displayedText: string;
  displayedLanguage: IndicLangCode;
  fidelity: TranslationFidelityResult | null;
  driftedToOriginal: boolean;
}

/**
 * Editorial-white companion audio briefing player using Mayura/Translate
 * (/api/sarvam/localize) + verifyTranslationFidelity + Bulbul v4 Flash
 * (/api/sarvam/tts, <= 1,800-char sentence boundary cap).
 * Always renders a readable text transcript equivalent and revokes blob URLs
 * on language switch and unmount.
 */
export function SpokenSummaryPlayer({
  sourceText,
  sourceLanguage = "en-IN",
  targetLanguage,
  prelocalizedText = null,
  speaker,
  label = "Spoken summary",
  showLanguagePicker = false,
  className = "",
}: SpokenSummaryPlayerProps) {
  const { languageCode: contextLanguage } = useNiptaaraLanguage();
  const [selectedLang, setSelectedLang] = useState<IndicLangCode>(
    targetLanguage ?? contextLanguage
  );

  useEffect(() => {
    if (targetLanguage) {
      setSelectedLang(targetLanguage);
    } else {
      setSelectedLang(contextLanguage);
    }
  }, [targetLanguage, contextLanguage]);

  const cappedSource = useMemo(
    () => truncateAtSentenceBoundary(sourceText, MAX_BULBUL_CHARS),
    [sourceText]
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const audioCacheKeyRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [localizedState, setLocalizedState] =
    useState<LocalizedTranscriptState | null>(null);

  const revokeActiveObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const stopAndReleaseAudio = useCallback(() => {
    abortRef.current?.abort();
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    audioCacheKeyRef.current = "";
    revokeActiveObjectUrl();
    setAudioUrl(null);
  }, [revokeActiveObjectUrl]);

  // Guaranteed blob URL cleanup whenever target language or source summary changes
  useEffect(() => {
    stopAndReleaseAudio();
    setPlayerError(null);
  }, [selectedLang, cappedSource, stopAndReleaseAudio]);

  // Guaranteed cleanup on unmount
  useEffect(() => {
    const audioEl = audioRef.current;
    return () => {
      abortRef.current?.abort();
      if (audioEl) {
        audioEl.pause();
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const activeCacheKey = `${selectedLang}::${cappedSource}`;

  const effectiveTranscript = useMemo(() => {
    if (localizedState && localizedState.key === activeCacheKey) {
      return localizedState;
    }

    if (prelocalizedText && selectedLang !== sourceLanguage) {
      const cappedPrelocalized = truncateAtSentenceBoundary(
        prelocalizedText,
        MAX_BULBUL_CHARS
      );
      const fidelity = verifyTranslationFidelity(
        cappedSource,
        cappedPrelocalized,
        selectedLang
      );
      if (fidelity.valid) {
        return {
          key: activeCacheKey,
          displayedText: cappedPrelocalized,
          displayedLanguage: selectedLang,
          fidelity,
          driftedToOriginal: false,
        };
      }
      return {
        key: activeCacheKey,
        displayedText: cappedSource,
        displayedLanguage: sourceLanguage,
        fidelity,
        driftedToOriginal: true,
      };
    }

    return {
      key: activeCacheKey,
      displayedText: cappedSource,
      displayedLanguage:
        selectedLang === sourceLanguage ? selectedLang : sourceLanguage,
      fidelity: null,
      driftedToOriginal: false,
    };
  }, [
    activeCacheKey,
    cappedSource,
    localizedState,
    prelocalizedText,
    selectedLang,
    sourceLanguage,
  ]);

  const langMeta = useMemo(
    () =>
      INDIC_LANGUAGES.find((item) => item.code === selectedLang) ??
      INDIC_LANGUAGES[INDIC_LANGUAGES.length - 1],
    [selectedLang]
  );

  const resolveTextForSpeech = useCallback(
    async (
      signal: AbortSignal
    ): Promise<{ text: string; lang: IndicLangCode }> => {
      if (selectedLang === sourceLanguage) {
        return { text: cappedSource, lang: selectedLang };
      }

      if (localizedState && localizedState.key === activeCacheKey) {
        return {
          text: localizedState.displayedText,
          lang: localizedState.displayedLanguage,
        };
      }

      if (prelocalizedText) {
        const cappedPre = truncateAtSentenceBoundary(
          prelocalizedText,
          MAX_BULBUL_CHARS
        );
        const check = verifyTranslationFidelity(
          cappedSource,
          cappedPre,
          selectedLang
        );
        if (check.valid) {
          return { text: cappedPre, lang: selectedLang };
        }
        return { text: cappedSource, lang: sourceLanguage };
      }

      const locRes = await fetch("/api/sarvam/localize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText: cappedSource,
          targetLanguage: selectedLang,
        }),
        signal,
      });

      if (!locRes.ok) {
        const err = await readApiError(locRes);
        throw new Error(err.message);
      }

      const locJson = (await locRes.json()) as {
        translatedText: string;
        targetLanguage: IndicLangCode;
      };

      const candidate = truncateAtSentenceBoundary(
        locJson.translatedText ?? "",
        MAX_BULBUL_CHARS
      );
      const fidelity = verifyTranslationFidelity(
        cappedSource,
        candidate,
        selectedLang
      );

      if (!fidelity.valid) {
        // PRD §07 S07: On token drift show original so numbers/IDs are never misrepresented
        const fallbackState: LocalizedTranscriptState = {
          key: activeCacheKey,
          displayedText: cappedSource,
          displayedLanguage: sourceLanguage,
          fidelity,
          driftedToOriginal: true,
        };
        setLocalizedState(fallbackState);
        return { text: cappedSource, lang: sourceLanguage };
      }

      const verifiedState: LocalizedTranscriptState = {
        key: activeCacheKey,
        displayedText: candidate,
        displayedLanguage: selectedLang,
        fidelity,
        driftedToOriginal: false,
      };
      setLocalizedState(verifiedState);
      return { text: candidate, lang: selectedLang };
    },
    [
      activeCacheKey,
      cappedSource,
      localizedState,
      prelocalizedText,
      selectedLang,
      sourceLanguage,
    ]
  );

  const handlePlayOrPause = async () => {
    setPlayerError(null);

    const existingEl = audioRef.current;
    if (
      audioUrl &&
      existingEl &&
      audioCacheKeyRef.current === activeCacheKey
    ) {
      if (existingEl.paused) {
        try {
          await existingEl.play();
          setIsPlaying(true);
        } catch {
          setPlayerError("Browser blocked audio playback. Click Play again.");
        }
      } else {
        existingEl.pause();
        setIsPlaying(false);
      }
      return;
    }

    if (!cappedSource) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsSynthesizing(true);

    try {
      const { text: speechText, lang: speechLang } = await resolveTextForSpeech(
        controller.signal
      );

      const safeSpeechText = truncateAtSentenceBoundary(
        speechText,
        MAX_BULBUL_CHARS
      );

      const ttsRes = await fetch("/api/sarvam/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nativeText: safeSpeechText,
          languageCode: speechLang,
          ...(speaker ? { speaker } : {}),
        }),
        signal: controller.signal,
      });

      if (!ttsRes.ok) {
        const err = await readApiError(ttsRes);
        setPlayerError(
          `${err.message} Transcript remains available below.`
        );
        return;
      }

      const ttsData = (await ttsRes.json()) as {
        audioBase64: string;
        mimeType?: string;
      };

      revokeActiveObjectUrl();
      const nextUrl = base64ToAudioObjectUrl(
        ttsData.audioBase64,
        ttsData.mimeType || "audio/mpeg"
      );

      if (!nextUrl) {
        setPlayerError(
          "Received invalid audio stream. Read the verified transcript below."
        );
        return;
      }

      objectUrlRef.current = nextUrl;
      audioCacheKeyRef.current = activeCacheKey;
      setAudioUrl(nextUrl);

      window.requestAnimationFrame(() => {
        const el = audioRef.current;
        if (el) {
          el.play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setPlayerError(
        err instanceof Error
          ? `${err.message} Transcript remains readable below.`
          : "Audio synthesis unavailable. Read the transcript below."
      );
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleStop = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextSec = Number(event.target.value);
    const el = audioRef.current;
    if (el && Number.isFinite(nextSec)) {
      el.currentTime = nextSec;
      setCurrentTime(nextSec);
    }
  };

  if (!cappedSource) {
    return null;
  }

  return (
    <section
      aria-label={label}
      className={`rounded-[10px] border border-[#E2E6EC] bg-[#FFFFFF] p-4 space-y-3 ${className}`.trim()}
    >
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}

      {/* Top Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSynthesizing}
            onClick={() => void handlePlayOrPause()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#1749C6] bg-[#1749C6] px-4 text-[14px] font-semibold text-[#FFFFFF] transition-colors duration-150 hover:bg-[#123BA3] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSynthesizing ? (
              <>
                <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={2} />
                <span>Preparing audio...</span>
              </>
            ) : isPlaying ? (
              <>
                <Pause className="h-[18px] w-[18px]" strokeWidth={2} />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-[18px] w-[18px]" strokeWidth={2} />
                <span>Play ({langMeta.nativeName})</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!audioUrl || (!isPlaying && currentTime === 0)}
            onClick={handleStop}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#CBD2DC] bg-[#FFFFFF] px-3.5 text-[14px] font-medium text-[#151C2B] transition-colors duration-150 hover:bg-[#F7F8FA] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Square className="h-4 w-4" strokeWidth={2} />
            <span>Stop</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showLanguagePicker ? (
            <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#526071]">
              <span>Language</span>
              <select
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value as IndicLangCode)}
                className="min-h-[44px] rounded-[10px] border border-[#CBD2DC] bg-[#FFFFFF] px-3 text-[14px] text-[#151C2B]"
              >
                {INDIC_LANGUAGES.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.nativeName} ({opt.englishName})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E2E6EC] bg-[#F7F8FA] px-2.5 py-1 text-[12.5px] font-medium text-[#526071]">
              <Volume2 className="h-4 w-4 text-[#1749C6]" strokeWidth={1.85} />
              <span>
                {langMeta.nativeName} · {cappedSource.length}/{MAX_BULBUL_CHARS} chars
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Progress & Scrubber */}
      {audioUrl && (
        <div className="flex items-center gap-3">
          <input
            type="range"
            aria-label="Spoken summary playback position"
            min={0}
            max={duration > 0 ? duration : 0}
            step={0.1}
            value={currentTime}
            disabled={duration <= 0}
            onChange={handleSeek}
            className="h-2 flex-1 cursor-pointer accent-[#1749C6]"
          />
          <span className="font-mono text-[12.5px] text-[#526071] tabular-nums">
            {formatClock(currentTime)} / {formatClock(duration)}
          </span>
        </div>
      )}

      {/* Fidelity Verification Notice if Translation Drifted */}
      {effectiveTranscript.driftedToOriginal &&
        effectiveTranscript.fidelity &&
        effectiveTranscript.fidelity.warnings.length > 0 && (
          <div
            role="status"
            className="rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-3 py-2 text-[13px] text-[#855000]"
          >
            Showing verified original text so figures and reference IDs stay exact (
            {effectiveTranscript.fidelity.warnings.join(" ")})
          </div>
        )}

      {/* Verified Fidelity Badge when Localized Cleanly */}
      {!effectiveTranscript.driftedToOriginal &&
        effectiveTranscript.fidelity?.valid &&
        effectiveTranscript.displayedLanguage !== sourceLanguage && (
          <div className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#B7E1CD] bg-[#EAF6F0] px-2.5 py-1 text-[12.5px] font-medium text-[#116344]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>Numbers, reference IDs, and native script verified</span>
          </div>
        )}

      {/* Error Notice (Transcript Always Remains Visible Below) */}
      {playerError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2 text-[13px] text-[#B42318]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
          <span>{playerError}</span>
        </div>
      )}

      {/* Always-Visible Accessible Text Transcript Equivalent */}
      <div
        lang={effectiveTranscript.displayedLanguage}
        className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] px-3.5 py-3 text-[15px] leading-[1.65] text-[#151C2B]"
      >
        <div className="mb-1 text-[12px] font-semibold tracking-wide text-[#526071]">
          {label} ({effectiveTranscript.displayedLanguage})
        </div>
        <p className="whitespace-pre-wrap">{effectiveTranscript.displayedText}</p>
      </div>
    </section>
  );
}

export default VoiceCaptureBar;
