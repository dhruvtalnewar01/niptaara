"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Mic,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { encodeBlobToWav16kMono } from "@/lib/audio/wav-encoder";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { VoiceAiOrb } from "@/components/ui/VoiceAiOrb";
import type { ExtractedDoc } from "@/types/case";

export interface SarvamErrorState {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

export async function parseSarvamHttpError(
  res: Response
): Promise<SarvamErrorState> {
  let code = res.status === 402 ? "INSUFFICIENT_CREDITS" : res.status === 429 ? "RATE_LIMITED" : "UPSTREAM_ERROR";
  let message = `Request failed with HTTP ${res.status}.`;
  let retryable = res.status === 429 || res.status >= 500;
  let retryAfterSeconds: number | undefined;

  const retryHeader = res.headers.get("retry-after");
  if (retryHeader) {
    const parsedHeader = Number(retryHeader);
    if (Number.isFinite(parsedHeader) && parsedHeader > 0) {
      retryAfterSeconds = Math.ceil(parsedHeader);
    }
  }

  try {
    const json = (await res.json()) as {
      error?: {
        code?: string;
        message?: string;
        retryable?: boolean;
        retryAfterSeconds?: number;
      };
    };
    if (json?.error) {
      if (json.error.code) code = json.error.code;
      if (json.error.message) message = json.error.message;
      if (typeof json.error.retryable === "boolean") retryable = json.error.retryable;
      if (
        typeof json.error.retryAfterSeconds === "number" &&
        json.error.retryAfterSeconds > 0
      ) {
        retryAfterSeconds = Math.ceil(json.error.retryAfterSeconds);
      }
    }
  } catch {
    // Response was not JSON; retain HTTP status fallback message.
  }

  if (res.status === 402) {
    retryable = false;
  }

  return {
    status: res.status,
    code,
    message,
    retryable,
    retryAfterSeconds,
  };
}

export function SarvamErrorBanner({
  error,
  onDismiss,
  onRetry,
}: {
  error: SarvamErrorState;
  onDismiss?: () => void;
  onRetry?: () => void;
}) {
  const [countdown, setCountdown] = useState<number>(
    error.status === 429 ? error.retryAfterSeconds ?? 5 : 0
  );

  useEffect(() => {
    if (error.status !== 429) {
      setCountdown(0);
      return;
    }
    const initial = error.retryAfterSeconds ?? 5;
    setCountdown(initial);
    if (initial <= 0) return;

    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [error]);

  const isCredits = error.status === 402 || error.code === "INSUFFICIENT_CREDITS";
  const isRateLimit = error.status === 429 || error.code === "RATE_LIMITED";

  const surfaceClass = isRateLimit
    ? "bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]"
    : "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]";

  return (
    <div
      role="alert"
      className={`glass-panel-sub rounded-[6px] border p-3.5 text-sm ${surfaceClass}`}
    >
      <div className="flex items-start gap-2.5">
        {isCredits ? (
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
        ) : isRateLimit ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
        ) : (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="glass-badge border border-current/25 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider">
              HTTP {error.status} {error.code}
            </span>
            {isCredits && (
              <span className="text-xs font-semibold">
                Credit Exhaustion (Auto-Retry Halted)
              </span>
            )}
            {isRateLimit && (
              <span className="font-mono text-xs font-semibold tabular-nums">
                {countdown > 0
                  ? `Retry ready in ${countdown}s`
                  : "Cooldown complete, ready to retry"}
              </span>
            )}
          </div>
          <p className="text-[13px] leading-relaxed">{error.message}</p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onRetry && !isCredits && error.retryable && (
              <button
                type="button"
                onClick={onRetry}
                disabled={isRateLimit && countdown > 0}
                className="glass-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0F172A]"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isRateLimit && countdown > 0
                  ? `Wait ${countdown}s`
                  : "Retry This Step"}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="glass-btn-secondary px-2.5 py-1 text-xs font-medium text-[#334155]"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_SHORT_VOICE_SECONDS = 28;

const SCENARIO_PRESETS = [
  {
    id: "telecom",
    label: "Telecom Overcharge (AUTO_READY)",
    fileName: "sample-telecom-bill.pdf",
    url: "/samples/sample-telecom-bill.pdf",
    presetComplaint:
      "Mera Airtel postpaid bill INV-MH-2026-0847291 Rs. 4,299 ka aaya hai, ismein bina double consent ke international roaming aur VAS-245 pack laga diya hai.",
  },
  {
    id: "bank",
    label: "Bank Fee Mismatch (CONTRADICTION HOLD)",
    fileName: "sample-bank-dispute.pdf",
    url: "/samples/sample-bank-dispute.pdf",
    presetComplaint:
      "Mera HDFC Bank statement UTR-634819204512 mein unauthorized UPI debit Rs. 29,500 ka dikha raha hai, kripya RBI Zero Liability ke tahat turant reversal karein.",
  },
  {
    id: "insurance",
    label: "Insurance Delay (CLARIFY_REQUIRED)",
    fileName: "sample-insurance-query.pdf",
    url: "/samples/sample-insurance-query.pdf",
    presetComplaint:
      "Star Health reimbursement claim delay ho raha hai, Rs. 14,300 consumables disallow kiye hain par claim reference aur deadline clear nahi hai.",
  },
] as const;

type DocStep = "idle" | "uploading" | "extracting" | "parsing" | "done";
type VoiceEngine = "stt" | "dictate";

interface IntakePanelProps {
  extractedDoc: ExtractedDoc | null;
  sourceFileName: string;
  docByteSize: number | null;
  docPageCount: number | null;
  voiceTranscript: string;
  detectedVoiceLanguage?: string;
  telemetryMs: Record<string, number>;
  isRunningGate: boolean;
  apiError: SarvamErrorState | null;
  onDocumentExtracted: (payload: {
    extracted: ExtractedDoc;
    fileName: string;
    byteSize: number;
    pageCount: number | null;
    latencyMs: number;
  }) => void;
  onClearDocument: () => void;
  onTranscriptChange: (nextText: string) => void;
  onVoiceTranscribed: (payload: {
    transcript: string;
    detectedLanguage?: string;
    latencyMs: number;
    engine: VoiceEngine;
    degradedReason?: string | null;
  }) => void;
  onRunRiskGate: () => void;
  onError: (err: SarvamErrorState | null) => void;
  onRetryLastAction?: () => void;
}

function formatByteSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "--";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSecondsMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

export default function IntakePanel({
  extractedDoc,
  sourceFileName,
  docByteSize,
  docPageCount,
  voiceTranscript,
  detectedVoiceLanguage,
  telemetryMs,
  isRunningGate,
  apiError,
  onDocumentExtracted,
  onClearDocument,
  onTranscriptChange,
  onVoiceTranscribed,
  onRunRiskGate,
  onError,
  onRetryLastAction,
}: IntakePanelProps) {
  const { languageCode } = useNiptaaraLanguage();

  // Document extraction state
  const [isDragging, setIsDragging] = useState(false);
  const [docStep, setDocStep] = useState<DocStep>("idle");
  const [pendingFileName, setPendingFileName] = useState<string>("");
  const [pendingByteSize, setPendingByteSize] = useState<number | null>(null);
  const [docElapsedMs, setDocElapsedMs] = useState<number>(0);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);

  // Voice recording & dictation state
  const [voiceMode, setVoiceMode] = useState<VoiceEngine>("stt");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isProcessingVoice, setIsProcessingVoice] = useState(false);
  const [voiceStatusNote, setVoiceStatusNote] = useState<string>("");
  const [degradedWarning, setDegradedWarning] = useState<string | null>(null);
  const [localError, setLocalError] = useState<SarvamErrorState | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortDocRef = useRef<AbortController | null>(null);
  const abortVoiceRef = useRef<AbortController | null>(null);
  const docElapsedIntervalRef = useRef<number | null>(null);

  // WebAudio / MediaRecorder refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingStartMsRef = useRef<number>(0);
  const activeRecordingModeRef = useRef<VoiceEngine>("stt");

  const cleanupAudioHardware = useCallback(() => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      abortDocRef.current?.abort();
      abortVoiceRef.current?.abort();
      if (docElapsedIntervalRef.current !== null) {
        window.clearInterval(docElapsedIntervalRef.current);
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      cleanupAudioHardware();
    };
  }, [cleanupAudioHardware]);

  const stopElapsedTimer = () => {
    if (docElapsedIntervalRef.current !== null) {
      window.clearInterval(docElapsedIntervalRef.current);
      docElapsedIntervalRef.current = null;
    }
  };

  const processDocumentFile = async (file: File, sampleTag?: string) => {
    setLocalError(null);
    onError(null);

    const lowerName = file.name.toLowerCase();
    const validMime =
      file.type === "application/pdf" ||
      file.type === "image/png" ||
      file.type === "image/jpeg" ||
      file.type === "image/jpg" ||
      lowerName.endsWith(".pdf") ||
      lowerName.endsWith(".png") ||
      lowerName.endsWith(".jpg") ||
      lowerName.endsWith(".jpeg");

    if (!validMime) {
      setLocalError({
        status: 400,
        code: "BAD_REQUEST",
        message: "Unsupported file type. Upload a PDF, PNG, or JPEG document.",
        retryable: false,
      });
      return;
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      setLocalError({
        status: 400,
        code: "FILE_TOO_LARGE",
        message:
          "Document exceeds the 4.0 MB serverless upload limit. Upload a PDF or image under 4.0 MB.",
        retryable: false,
      });
      return;
    }

    abortDocRef.current?.abort();
    const controller = new AbortController();
    abortDocRef.current = controller;

    const startedAt = Date.now();
    setPendingFileName(file.name);
    setPendingByteSize(file.size);
    setDocElapsedMs(0);
    setDocStep("uploading");
    setActiveSampleId(sampleTag ?? null);

    stopElapsedTimer();
    docElapsedIntervalRef.current = window.setInterval(() => {
      setDocElapsedMs(Date.now() - startedAt);
    }, 250);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("language", "en-IN");

      const startRes = await fetch("/api/sarvam/doc/start", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (!startRes.ok) {
        const parsedErr = await parseSarvamHttpError(startRes);
        setLocalError(parsedErr);
        onError(parsedErr);
        setDocStep("idle");
        stopElapsedTimer();
        setActiveSampleId(null);
        return;
      }

      const startJson = (await startRes.json()) as {
        jobId: string;
        status: string;
      };
      setDocStep("extracting");

      const maxPolls = 60;
      for (let attempt = 0; attempt < maxPolls; attempt += 1) {
        if (controller.signal.aborted) return;

        await new Promise<void>((resolve, reject) => {
          const id = window.setTimeout(() => resolve(), 3000);
          controller.signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(id);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true }
          );
        });

        const statusRes = await fetch(
          `/api/sarvam/doc/status?jobId=${encodeURIComponent(startJson.jobId)}`,
          { signal: controller.signal }
        );

        if (!statusRes.ok) {
          const parsedErr = await parseSarvamHttpError(statusRes);
          setLocalError(parsedErr);
          onError(parsedErr);
          setDocStep("idle");
          stopElapsedTimer();
          setActiveSampleId(null);
          return;
        }

        const statusJson = (await statusRes.json()) as {
          status: "processing" | "completed" | "failed";
          extracted?: ExtractedDoc;
          pageCount?: number;
          error?: string;
          latencyMs?: number;
        };

        if (statusJson.status === "completed" && statusJson.extracted) {
          setDocStep("parsing");
          const totalMs = Date.now() - startedAt;
          stopElapsedTimer();
          setDocElapsedMs(totalMs);
          setDocStep("done");
          setActiveSampleId(null);

          onDocumentExtracted({
            extracted: statusJson.extracted,
            fileName: file.name,
            byteSize: file.size,
            pageCount:
              typeof statusJson.pageCount === "number"
                ? statusJson.pageCount
                : statusJson.extracted.rawProvenancePages.length || null,
            latencyMs: totalMs,
          });
          return;
        }

        if (statusJson.status === "failed") {
          const failErr: SarvamErrorState = {
            status: 502,
            code: "DOC_EXTRACT_FAILED",
            message: statusJson.error || "Document AI extraction failed.",
            retryable: true,
          };
          setLocalError(failErr);
          onError(failErr);
          setDocStep("idle");
          stopElapsedTimer();
          setActiveSampleId(null);
          return;
        }
      }

      const timeoutErr: SarvamErrorState = {
        status: 504,
        code: "DOC_POLL_TIMEOUT",
        message: "Document AI extraction timed out while polling status.",
        retryable: true,
      };
      setLocalError(timeoutErr);
      onError(timeoutErr);
      setDocStep("idle");
      stopElapsedTimer();
      setActiveSampleId(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        stopElapsedTimer();
        setDocStep("idle");
        setActiveSampleId(null);
        return;
      }
      const netErr: SarvamErrorState = {
        status: 502,
        code: "NETWORK_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to communicate with Document AI service.",
        retryable: true,
      };
      setLocalError(netErr);
      onError(netErr);
      setDocStep("idle");
      stopElapsedTimer();
      setActiveSampleId(null);
    }
  };

  const handleLoadSample = async (sample: (typeof SCENARIO_PRESETS)[number]) => {
    setLocalError(null);
    onError(null);
    onTranscriptChange(sample.presetComplaint);
    setActiveSampleId(sample.id);
    setDocStep("uploading");
    setPendingFileName(sample.fileName);

    try {
      const response = await fetch(sample.url);
      if (!response.ok) {
        throw new Error(`Unable to load sample PDF (${response.status}).`);
      }
      const blob = await response.blob();
      const file = new File([blob], sample.fileName, {
        type: "application/pdf",
      });
      await processDocumentFile(file, sample.id);
    } catch (err) {
      setActiveSampleId(null);
      setDocStep("idle");
      setLocalError({
        status: 500,
        code: "SAMPLE_LOAD_FAILED",
        message:
          err instanceof Error
            ? err.message
            : "Could not fetch test document PDF.",
        retryable: true,
      });
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processDocumentFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processDocumentFile(file);
    }
  };

  const submitVoiceRecording = async (
    audioBlob: Blob,
    _mimeType: string,
    elapsedSeconds: number,
    engine: VoiceEngine,
    reachedCutoff = false
  ) => {
    abortVoiceRef.current?.abort();
    const controller = new AbortController();
    abortVoiceRef.current = controller;

    setIsProcessingVoice(true);
    setDegradedWarning(
      reachedCutoff
        ? "Saaras v4 reached the 28-second clip cutoff automatically. Use Long Voice Note (Dictate) for longer statements."
        : null
    );
    setLocalError(null);
    onError(null);

    try {
      setVoiceStatusNote("Encoding 16 kHz mono PCM WAV audio...");
      const { file: audioFile, durationSeconds } =
        await encodeBlobToWav16kMono(audioBlob);

      if (audioFile.size <= 0 || audioFile.size > MAX_UPLOAD_BYTES) {
        const sizeErr: SarvamErrorState = {
          status: 400,
          code: "AUDIO_TOO_LARGE",
          message:
            "Recorded audio exceeds the 4.0 MB serverless upload limit. Record a shorter segment under 4.0 MB.",
          retryable: false,
        };
        setLocalError(sizeErr);
        onError(sizeErr);
        setIsProcessingVoice(false);
        setVoiceStatusNote("");
        return;
      }

      const effectiveSeconds = Math.max(elapsedSeconds, Math.round(durationSeconds));

      if (engine === "stt") {
        setVoiceStatusNote("Transcribing 16 kHz WAV via Saaras v4...");
        const formData = new FormData();
        formData.append("audio", audioFile);
        formData.append("languageCode", "unknown");

        const res = await fetch("/api/sarvam/stt", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        if (!res.ok) {
          const parsedErr = await parseSarvamHttpError(res);
          setLocalError(parsedErr);
          onError(parsedErr);
          setIsProcessingVoice(false);
          setVoiceStatusNote("");
          return;
        }

        const data = (await res.json()) as {
          transcript: string;
          detectedLanguage?: string;
          latencyMs: number;
        };

        onVoiceTranscribed({
          transcript: data.transcript ?? "",
          detectedLanguage: data.detectedLanguage,
          latencyMs: data.latencyMs ?? 0,
          engine: "stt",
        });
        setVoiceStatusNote("");
        setIsProcessingVoice(false);
        return;
      }

      // Dictate mode (clip <= 28s or async job > 28s)
      setVoiceStatusNote(
        effectiveSeconds > 28
          ? "Uploading long WAV note to Sarvam Dictate async job..."
          : "Cleaning 16 kHz WAV voice note via Sarvam Dictate..."
      );
      const formData = new FormData();
      formData.append("audio", audioFile);
      formData.append(
        "languageCode",
        languageCode === "en-IN" ? "en-IN" : "unknown"
      );
      formData.append("mode", effectiveSeconds > 28 ? "job" : "clip");

      const res = await fetch("/api/sarvam/dictate", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (!res.ok) {
        const parsedErr = await parseSarvamHttpError(res);
        setLocalError(parsedErr);
        onError(parsedErr);
        setIsProcessingVoice(false);
        setVoiceStatusNote("");
        return;
      }

      const data = (await res.json()) as {
        cleanedText: string;
        rawTranscript: string;
        degraded: string | null;
        jobId: string | null;
        status: "completed" | "processing" | "failed";
        latencyMs: number;
        error?: string;
      };

      if (data.status === "completed") {
        const textOut = data.cleanedText || data.rawTranscript || "";
        if (data.degraded) {
          setDegradedWarning(
            `Dictate cleanup fallback (${data.degraded}); raw ASR transcript populated.`
          );
        }
        onVoiceTranscribed({
          transcript: textOut,
          latencyMs: data.latencyMs ?? 0,
          engine: "dictate",
          degradedReason: data.degraded,
        });
        setIsProcessingVoice(false);
        setVoiceStatusNote("");
        return;
      }

      if (data.jobId) {
        const jobStartedAt = Date.now();
        setVoiceStatusNote(
          `Dictate job ${data.jobId.slice(0, 8)} processing (polling every 5s)...`
        );

        const maxPolls = 120;
        for (let i = 0; i < maxPolls; i += 1) {
          if (controller.signal.aborted) return;

          await new Promise<void>((resolve, reject) => {
            const id = window.setTimeout(() => resolve(), 5000);
            controller.signal.addEventListener(
              "abort",
              () => {
                window.clearTimeout(id);
                reject(new DOMException("Aborted", "AbortError"));
              },
              { once: true }
            );
          });

          const pollRes = await fetch(
            `/api/sarvam/dictate?jobId=${encodeURIComponent(data.jobId)}`,
            { signal: controller.signal }
          );

          if (!pollRes.ok) {
            const parsedErr = await parseSarvamHttpError(pollRes);
            setLocalError(parsedErr);
            onError(parsedErr);
            setIsProcessingVoice(false);
            setVoiceStatusNote("");
            return;
          }

          const pollJson = (await pollRes.json()) as {
            cleanedText: string;
            rawTranscript: string;
            degraded: string | null;
            status: "completed" | "processing" | "failed";
            latencyMs: number;
            error?: string;
          };

          if (pollJson.status === "completed") {
            const textOut = pollJson.cleanedText || pollJson.rawTranscript || "";
            if (pollJson.degraded) {
              setDegradedWarning(
                `Dictate cleanup fallback (${pollJson.degraded}); raw ASR transcript populated.`
              );
            }
            onVoiceTranscribed({
              transcript: textOut,
              latencyMs: Date.now() - jobStartedAt,
              engine: "dictate",
              degradedReason: pollJson.degraded,
            });
            setIsProcessingVoice(false);
            setVoiceStatusNote("");
            return;
          }

          if (pollJson.status === "failed") {
            const failErr: SarvamErrorState = {
              status: 502,
              code: "DICTATE_JOB_FAILED",
              message: pollJson.error || "Sarvam Dictate long-note job failed.",
              retryable: true,
            };
            setLocalError(failErr);
            onError(failErr);
            setIsProcessingVoice(false);
            setVoiceStatusNote("");
            return;
          }
        }

        setLocalError({
          status: 504,
          code: "DICTATE_TIMEOUT",
          message: "Dictate job polling timed out.",
          retryable: true,
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      const netErr: SarvamErrorState = {
        status: 502,
        code: "VOICE_NETWORK_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to transcribe audio recording.",
        retryable: true,
      };
      setLocalError(netErr);
      onError(netErr);
    } finally {
      setIsProcessingVoice(false);
      setVoiceStatusNote("");
    }
  };

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setIsRecording(false);
    cleanupAudioHardware();
  }, [cleanupAudioHardware]);

  const startRecording = async (engine: VoiceEngine) => {
    setLocalError(null);
    onError(null);
    setDegradedWarning(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setLocalError({
        status: 400,
        code: "MICROPHONE_UNAVAILABLE",
        message:
          "Browser microphone capture is unavailable. Type or paste your complaint directly below.",
        retryable: false,
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      activeRecordingModeRef.current = engine;
      setVoiceMode(engine);
      chunksRef.current = [];

      // Setup WebAudio AnalyserNode for horizontal level meter
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateMeter = () => {
          analyser.getByteTimeDomainData(dataArray);
          let sumSquares = 0;
          for (let i = 0; i < dataArray.length; i += 1) {
            const centered = (dataArray[i] - 128) / 128;
            sumSquares += centered * centered;
          }
          const rms = Math.sqrt(sumSquares / dataArray.length);
          const pct = Math.min(100, Math.round(rms * 320));
          setAudioLevel(pct);
          animFrameRef.current = window.requestAnimationFrame(updateMeter);
        };
        animFrameRef.current = window.requestAnimationFrame(updateMeter);
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const elapsedSec = Math.max(
          1,
          Math.round((Date.now() - recordingStartMsRef.current) / 1000)
        );
        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const recordedBlob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];
        cleanupAudioHardware();
        setIsRecording(false);

        if (recordedBlob.size > 0) {
          const hitCutoff =
            activeRecordingModeRef.current === "stt" &&
            elapsedSec >= MAX_SHORT_VOICE_SECONDS;
          void submitVoiceRecording(
            recordedBlob,
            actualMime,
            elapsedSec,
            activeRecordingModeRef.current,
            hitCutoff
          );
        }
      };

      recordingStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start(250);

      recTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor(
          (Date.now() - recordingStartMsRef.current) / 1000
        );
        setRecordingSeconds(elapsed);
        if (
          activeRecordingModeRef.current === "stt" &&
          elapsed >= MAX_SHORT_VOICE_SECONDS
        ) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      cleanupAudioHardware();
      setIsRecording(false);
      setLocalError({
        status: 400,
        code: "MIC_PERMISSION_DENIED",
        message:
          err instanceof Error
            ? `Microphone access error: ${err.message}. You can type your complaint directly below.`
            : "Microphone permission was denied. Type your complaint directly below.",
        retryable: false,
      });
    }
  };

  const isExtractingDoc =
    docStep === "uploading" ||
    docStep === "extracting" ||
    docStep === "parsing";
  const canRunRiskGate =
    !isExtractingDoc &&
    !isRecording &&
    !isProcessingVoice &&
    !isRunningGate &&
    (Boolean(extractedDoc) || voiceTranscript.trim().length > 0);

  const displayError = apiError ?? localError;

  const stepIndex =
    docStep === "uploading"
      ? 1
      : docStep === "extracting"
        ? 2
        : docStep === "parsing"
          ? 3
          : docStep === "done"
            ? 4
            : 0;

  return (
    <aside className="space-y-4">
      {displayError && (
        <SarvamErrorBanner
          error={displayError}
          onDismiss={() => {
            setLocalError(null);
            onError(null);
          }}
          onRetry={onRetryLastAction}
        />
      )}

      {/* Block A: Document Upload Zone */}
      <section className="glass-card glass-specular glass-accent-sapphire p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="glass-badge badge-sapphire px-2 py-0.5 font-mono text-[11px] font-semibold">
              A
            </span>
            <h2 className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
              Document Evidence
            </h2>
          </div>
          {telemetryMs.docAi ? (
            <span className="glass-badge badge-sapphire px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums">
              Doc AI {telemetryMs.docAi} ms
            </span>
          ) : null}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          className="hidden"
          onChange={handleFileInputChange}
        />

        <div
          role="button"
          tabIndex={0}
          aria-label="Upload PDF, PNG, or JPEG document"
          onClick={() => {
            if (!isExtractingDoc) fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !isExtractingDoc) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isExtractingDoc) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`glass-panel-sub rounded-[6px] border border-dashed p-4 text-center transition-colors cursor-pointer ${
            isDragging
              ? "border-[#0F4C81] bg-[#EFF6FF]"
              : "border-[#CBD5E1] hover:border-[#0F4C81]"
          }`}
        >
          <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E2E8F0] bg-white text-[#0F4C81]">
            {isExtractingDoc ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <FileUp className="h-4 w-4" strokeWidth={1.75} />
            )}
          </div>
          <p className="text-sm font-medium text-[#0F172A]">
            {isExtractingDoc
              ? "Processing Document..."
              : "Drop PDF, PNG, or JPEG here"}
          </p>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Click to browse local file (max 4.0 MB serverless limit)
          </p>
        </div>

        {/* Load Real Test Scenario Presets */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Load Real Test Scenario
            </span>
            <span className="font-mono text-[11px] text-[#64748B]">
              PDF + complaint live run
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {SCENARIO_PRESETS.map((sample) => {
              const isLoadingThis =
                isExtractingDoc && activeSampleId === sample.id;
              const pillStyle =
                sample.id === "telecom"
                  ? "badge-emerald"
                  : sample.id === "bank"
                    ? "border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
                    : "badge-amber";
              const shortTag =
                sample.id === "telecom"
                  ? "AUTO_READY"
                  : sample.id === "bank"
                    ? "HOLD"
                    : "CLARIFY";
              return (
                <button
                  key={sample.id}
                  type="button"
                  disabled={isExtractingDoc}
                  onClick={() => void handleLoadSample(sample)}
                  className="glass-btn-secondary flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[#0F172A]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {isLoadingThis ? (
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2563EB]"
                        strokeWidth={1.85}
                      />
                    ) : (
                      <FileText
                        className="h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                        strokeWidth={1.85}
                      />
                    )}
                    <span className="truncate">{sample.label}</span>
                  </span>
                  <span
                    className={`glass-badge shrink-0 px-1.5 py-0.5 font-mono text-[10px] font-semibold ${pillStyle}`}
                  >
                    {shortTag}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Document Extraction Progress & Metadata */}
        {isExtractingDoc && (
          <div className="glass-panel-sub rounded-[6px] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-[#0F172A]">
                {pendingFileName}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-[#0F4C81] tabular-nums">
                {docElapsedMs} ms
              </span>
            </div>

            <div className="space-y-1 text-[11px]">
              <div
                className={`flex items-center gap-1.5 ${
                  stepIndex >= 1 ? "text-[#0F172A] font-medium" : "text-[#64748B]"
                }`}
              >
                <Upload className="h-3 w-3 text-[#0F4C81]" strokeWidth={1.75} />
                <span>1. Uploading document</span>
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  stepIndex >= 2 ? "text-[#0F172A] font-medium" : "text-[#64748B]"
                }`}
              >
                <Loader2
                  className={`h-3 w-3 ${
                    stepIndex === 2
                      ? "animate-spin text-[#0F4C81]"
                      : "text-[#64748B]"
                  }`}
                  strokeWidth={1.75}
                />
                <span>2. Running Sarvam Vision Extract (3s poll)</span>
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  stepIndex >= 3 ? "text-[#0F172A] font-medium" : "text-[#64748B]"
                }`}
              >
                <CheckCircle2
                  className="h-3 w-3 text-[#64748B]"
                  strokeWidth={1.75}
                />
                <span>3. Parsing structured fields</span>
              </div>
            </div>

            <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
              <div
                className="h-full rounded-[6px] bg-[#0F4C81] transition-all duration-300"
                style={{
                  width:
                    stepIndex === 1
                      ? "28%"
                      : stepIndex === 2
                        ? "68%"
                        : stepIndex >= 3
                          ? "94%"
                          : "10%",
                }}
              />
            </div>

            {/* Skeleton rows matching final extracted geometry */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="h-8 animate-pulse rounded-[6px] bg-slate-200/80" />
              <div className="h-8 animate-pulse rounded-[6px] bg-slate-200/80" />
              <div className="h-8 animate-pulse rounded-[6px] bg-slate-200/80" />
              <div className="h-8 animate-pulse rounded-[6px] bg-slate-200/80" />
            </div>
          </div>
        )}

        {!isExtractingDoc && extractedDoc && sourceFileName && (
          <div className="glass-panel-sub rounded-[6px] p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[#065F46]"
                    strokeWidth={1.75}
                  />
                  <span className="truncate text-xs font-semibold text-[#0F172A]">
                    {sourceFileName}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#64748B] tabular-nums">
                  <span>{formatByteSize(docByteSize ?? pendingByteSize)}</span>
                  <span>
                    {docPageCount ? `${docPageCount} pg` : "1+ pg"}
                  </span>
                  {telemetryMs.docAi ? (
                    <span className="text-[#065F46] font-medium">
                      {telemetryMs.docAi} ms
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearDocument}
                aria-label="Remove extracted document"
                className="glass-btn-secondary p-1.5 text-[#64748B] hover:text-[#991B1B]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Block B: Voice / Text Complaint Capture */}
      <section className="glass-card glass-specular glass-accent-iris p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="glass-badge badge-iris px-2 py-0.5 font-mono text-[11px] font-semibold">
              B
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
                Voice or Text Complaint
              </h2>
              <p className="text-[11px] text-[#64748B]">
                Saaras v4 codemix &amp; Sarvam Dictate
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {detectedVoiceLanguage && (
              <span className="glass-badge badge-iris px-2 py-0.5 font-mono text-[11px] font-semibold">
                {detectedVoiceLanguage}
              </span>
            )}
            {telemetryMs.voice ? (
              <span className="glass-badge border border-[#E2E8F0] bg-white/85 px-2 py-0.5 font-mono text-[11px] text-[#334155] tabular-nums">
                {telemetryMs.voice} ms
              </span>
            ) : null}
            <VoiceAiOrb
              size="sm"
              active={isRecording || isProcessingVoice}
              label="Voice AI Capture Orb"
            />
          </div>
        </div>

        {/* Voice Engine Controls */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {isRecording && voiceMode === "stt" ? (
            <button
              type="button"
              onClick={stopRecording}
              className="glass-btn-secondary flex items-center justify-center gap-2 border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]"
            >
              <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
              <span className="font-mono tabular-nums">
                Stop ({formatSecondsMmSs(MAX_SHORT_VOICE_SECONDS - recordingSeconds)})
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isRecording || isProcessingVoice}
              onClick={() => void startRecording("stt")}
              className="glass-btn-secondary flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A]"
            >
              <Mic className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
              <span>Record Voice (28s max)</span>
            </button>
          )}

          {isRecording && voiceMode === "dictate" ? (
            <button
              type="button"
              onClick={stopRecording}
              className="glass-btn-secondary flex items-center justify-center gap-2 border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]"
            >
              <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
              <span className="font-mono tabular-nums">
                Stop Dictate ({formatSecondsMmSs(recordingSeconds)})
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isRecording || isProcessingVoice}
              onClick={() => void startRecording("dictate")}
              className="glass-btn-secondary flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A]"
            >
              <Volume2
                className="h-3.5 w-3.5 text-[#0F4C81]"
                strokeWidth={1.75}
              />
              <span>Long Voice Note (Dictate)</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-[#64748B]">
          Saaras v4 captures up to 28s as 16 kHz mono WAV; use Long Voice Note
          (Dictate) for recordings longer than 28s (max 4.0 MB).
        </p>

        {/* Flat Horizontal Audio Level Meter + Countdown / Elapsed */}
        {(isRecording || isProcessingVoice) && (
          <div className="glass-panel-sub rounded-[6px] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-[#0F172A]">
                {isProcessingVoice ? (
                  <>
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin text-[#0F4C81]"
                      strokeWidth={1.75}
                    />
                    <span>{voiceStatusNote || "Processing audio..."}</span>
                  </>
                ) : (
                  <>
                    <Mic
                      className="h-3.5 w-3.5 text-[#991B1B]"
                      strokeWidth={1.75}
                    />
                    <span>
                      {voiceMode === "stt"
                        ? "Recording Saaras v4 Clip"
                        : "Recording Dictate Voice Note"}
                    </span>
                  </>
                )}
              </span>
              {isRecording && (
                <span className="font-mono text-xs font-semibold text-[#0F4C81] tabular-nums">
                  {voiceMode === "stt"
                    ? formatSecondsMmSs(
                        MAX_SHORT_VOICE_SECONDS - recordingSeconds
                      )
                    : formatSecondsMmSs(recordingSeconds)}
                </span>
              )}
            </div>

            {isRecording && (
              <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
                <div
                  className="h-full rounded-[6px] bg-[#0F4C81] transition-all duration-75"
                  style={{ width: `${Math.max(4, audioLevel)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {degradedWarning && (
          <div className="glass-panel-sub rounded-[6px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
            {degradedWarning}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="complaint-transcript-input"
              className="text-xs font-medium text-[#334155]"
            >
              Spoken Transcript or Typed Complaint
            </label>
            <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
              {voiceTranscript.length} chars
            </span>
          </div>
          <textarea
            id="complaint-transcript-input"
            rows={5}
            value={voiceTranscript}
            onChange={(e) => onTranscriptChange(e.target.value)}
            placeholder="Speak in Hindi, Hinglish, Marathi, Tamil, Telugu, or any Indian language, or type your billing/claim discrepancy here..."
            className="glass-input w-full rounded-[6px] p-3 text-sm leading-relaxed text-[#0F172A] placeholder:text-[#64748B]"
          />
        </div>
      </section>

      {/* Block C: Primary Action Trigger */}
      <section className="glass-card glass-specular glass-accent-prism p-5 space-y-2.5">
        <button
          type="button"
          disabled={!canRunRiskGate}
          onClick={onRunRiskGate}
          className="glass-btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold"
        >
          {isRunningGate ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              <span>Verifying Facts & Running Risk Gate...</span>
            </>
          ) : (
            <span>Verify &amp; Run Risk Gate</span>
          )}
        </button>
        <p className="text-center text-[11px] text-[#64748B]">
          Runs deterministic cross-modal check, embedding retrieval, and Sarvam
          Prism calibration.
        </p>
      </section>
    </aside>
  );
}
