"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Loader2,
  Phone,
  PhoneOff,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";
import { encodeBlobToWav16kMono } from "@/lib/audio/wav-encoder";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";

export type VoiceAgentPersona =
  | "assistant"
  | "interview_coach"
  | "customer_call"
  | "study_coach";

interface VoiceTurnItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  audioBase64?: string | null;
}

const PERSONA_OPTIONS: ReadonlyArray<{
  id: VoiceAgentPersona;
  label: string;
}> = [
  { id: "assistant", label: "Assistant" },
  { id: "interview_coach", label: "Interview" },
  { id: "customer_call", label: "Client call" },
  { id: "study_coach", label: "Study" },
];

// Real-time Voice Activity Detection (VAD) tuning
const SPEECH_START_RMS = 0.022;
const BARGE_IN_RMS = 0.048;
const SILENCE_COMMIT_MS = 1050;
const MIN_UTTERANCE_MS = 380;
const MAX_UTTERANCE_MS = 24_000;

function pickRecorderMimeType(): string {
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

function base64ToAudioUrl(base64: string, mime = "audio/mpeg"): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function mapIndicLangToVoiceAgentName(lang: IndicLangCode): string {
  switch (lang) {
    case "hi-IN":
      return "Hindi";
    case "bn-IN":
      return "Bengali";
    case "ta-IN":
      return "Tamil";
    case "te-IN":
      return "Telugu";
    case "mr-IN":
      return "Marathi";
    case "gu-IN":
      return "Gujarati";
    case "kn-IN":
      return "Kannada";
    case "ml-IN":
      return "Malayalam";
    case "pa-IN":
      return "Punjabi";
    case "od-IN":
      return "Odia";
    default:
      return "English";
  }
}

interface HostedAgentHandle {
  stop: () => Promise<void>;
}

interface HostedAudioHandle {
  setOutputGain: (gain: number) => void;
  interrupt: () => void;
}

export interface VoiceAiStudioProps {
  defaultOpen?: boolean;
  defaultPersona?: VoiceAgentPersona;
}

/**
 * Minimal Live Voice Studio
 * Connects to the hosted Voice Agent when configured in Assistant mode,
 * with live duplex speech detection and typed fallback across all modes.
 */
export function VoiceAiStudio({
  defaultPersona = "assistant",
}: VoiceAiStudioProps) {
  const router = useRouter();
  const { languageCode } = useNiptaaraLanguage();
  const { setComposerDraft, capabilities } = useNiptaaraV2();

  const [persona, setPersona] = useState<VoiceAgentPersona>(defaultPersona);
  const [voiceLang, setVoiceLang] = useState<IndicLangCode>(languageCode);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [turns, setTurns] = useState<VoiceTurnItem[]>([]);
  const [textInput, setTextInput] = useState("");

  const [callActive, setCallActive] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "listening" | "capturing" | "thinking" | "speaking"
  >("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const callActiveRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const voiceLangRef = useRef(voiceLang);
  voiceLangRef.current = voiceLang;
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const autoSpeakRef = useRef(autoSpeak);
  autoSpeakRef.current = autoSpeak;

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vadRafRef = useRef<number | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechStartedAtRef = useRef<number>(0);
  const lastVoiceAtRef = useRef<number>(0);
  const isCapturingRef = useRef<boolean>(false);
  const bargeInFramesRef = useRef<number>(0);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const hostedAgentRef = useRef<HostedAgentHandle | null>(null);
  const hostedAudioRef = useRef<HostedAudioHandle | null>(null);

  useEffect(() => {
    setVoiceLang(languageCode);
  }, [languageCode]);

  useEffect(() => {
    hostedAudioRef.current?.setOutputGain(autoSpeak ? 1.0 : 0.0);
  }, [autoSpeak]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length]);

  const stopAudioPlayback = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      el.pause();
      el.currentTime = 0;
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  const stopUtteranceRecorder = useCallback((discard = false) => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    isCapturingRef.current = false;
    if (!rec) return;
    if (discard) {
      rec.ondataavailable = null;
      rec.onstop = null;
      chunksRef.current = [];
    }
    if (rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Ignore stop error
      }
    }
  }, []);

  const endLiveCall = useCallback(() => {
    callActiveRef.current = false;
    setCallActive(false);
    setPhase("idle");
    setMicLevel(0);
    abortRef.current?.abort();
    stopUtteranceRecorder(true);
    stopAudioPlayback();

    const hostedAgent = hostedAgentRef.current;
    hostedAgentRef.current = null;
    hostedAudioRef.current = null;
    if (hostedAgent) {
      hostedAgent.stop().catch(() => {});
    }

    if (vadRafRef.current !== null) {
      window.cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, [stopAudioPlayback, stopUtteranceRecorder]);

  useEffect(() => {
    const handlePageHide = () => {
      if (callActiveRef.current) {
        endLiveCall();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      endLiveCall();
    };
  }, [endLiveCall]);

  const playBase64Reply = useCallback(
    async (base64: string) => {
      stopAudioPlayback();
      const url = base64ToAudioUrl(base64, "audio/mpeg");
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioElRef.current = audio;
      setPhase("speaking");
      bargeInFramesRef.current = 0;

      audio.onended = () => {
        stopAudioPlayback();
        setPhase(callActiveRef.current ? "listening" : "idle");
      };
      audio.onerror = () => {
        stopAudioPlayback();
        setPhase(callActiveRef.current ? "listening" : "idle");
      };

      try {
        await audio.play();
      } catch {
        stopAudioPlayback();
        setPhase(callActiveRef.current ? "listening" : "idle");
      }
    },
    [stopAudioPlayback]
  );

  const sendTurn = useCallback(
    async (payload: { audioFile?: File; text?: string }) => {
      setErrorMsg(null);
      setPhase("thinking");
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const historyPayload = turnsRef.current.slice(-10).map((item) => ({
          role: item.role,
          content: item.text,
        }));

        let res: Response;
        if (payload.audioFile) {
          const fd = new FormData();
          fd.append("audio", payload.audioFile, payload.audioFile.name);
          fd.append("languageCode", voiceLangRef.current);
          fd.append("persona", personaRef.current);
          fd.append("speakReply", autoSpeakRef.current ? "true" : "false");
          fd.append("history", JSON.stringify(historyPayload));
          res = await fetch("/api/v2/voice-agent/turn", {
            method: "POST",
            body: fd,
            signal: controller.signal,
          });
        } else {
          res = await fetch("/api/v2/voice-agent/turn", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: payload.text,
              languageCode: voiceLangRef.current,
              persona: personaRef.current,
              speakReply: autoSpeakRef.current,
              history: historyPayload,
            }),
            signal: controller.signal,
          });
        }

        const body = (await res.json().catch(() => null)) as {
          noSpeech?: boolean;
          userTranscript?: string;
          replyText?: string;
          audioBase64?: string | null;
          error?: { message?: string };
        } | null;

        if (!res.ok) {
          throw new Error(body?.error?.message ?? "Could not complete this turn. Please retry.");
        }

        if (body?.noSpeech || !body?.replyText) {
          setPhase(callActiveRef.current ? "listening" : "idle");
          return;
        }

        const nowKey = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const nextTurns: VoiceTurnItem[] = [
          {
            id: `u_${nowKey}`,
            role: "user",
            text: body.userTranscript || payload.text || "",
          },
          {
            id: `a_${nowKey}`,
            role: "assistant",
            text: body.replyText,
            audioBase64: body.audioBase64 ?? null,
          },
        ];

        setTurns((prev) => [...prev, ...nextTurns]);

        if (autoSpeakRef.current && body.audioBase64) {
          await playBase64Reply(body.audioBase64);
        } else {
          setPhase(callActiveRef.current ? "listening" : "idle");
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setPhase(callActiveRef.current ? "listening" : "idle");
        setErrorMsg(err instanceof Error ? err.message : "Voice turn failed.");
      }
    },
    [playBase64Reply]
  );

  const beginUtteranceCapture = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || isCapturingRef.current || !callActiveRef.current) return;

    const mimeType = pickRecorderMimeType();
    try {
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32000,
      });
      chunksRef.current = [];
      recorderRef.current = recorder;
      isCapturingRef.current = true;
      speechStartedAtRef.current = Date.now();
      lastVoiceAtRef.current = Date.now();
      setPhase("capturing");

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        chunksRef.current = [];
        isCapturingRef.current = false;
        recorderRef.current = null;

        if (!callActiveRef.current) return;

        const durationMs = Date.now() - speechStartedAtRef.current;
        if (durationMs < MIN_UTTERANCE_MS || blob.size < 400) {
          setPhase("listening");
          return;
        }

        try {
          const { file } = await encodeBlobToWav16kMono(blob);
          await sendTurn({ audioFile: file });
        } catch {
          if (callActiveRef.current) setPhase("listening");
        }
      };

      recorder.start(150);
    } catch {
      isCapturingRef.current = false;
      setPhase("listening");
    }
  }, [sendTurn]);

  const startLiveCall = async () => {
    setErrorMsg(null);
    stopAudioPlayback();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg("Microphone access is unavailable in this browser. Type your message below.");
      return;
    }

    const hostedCfg = capabilities?.hostedVoiceAgentConfig;
    if (hostedCfg?.enabled && personaRef.current === "assistant") {
      try {
        setPhase("thinking");
        const sdk = await import("@sarvam/voice-agents-sdk/browser");
        const audioInterface = new sdk.BrowserAudioInterface(16000, {
          outputGain: autoSpeakRef.current ? 1.0 : 0.0,
        });
        hostedAudioRef.current = audioInterface;

        const pseudonymousUserId =
          typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto
            ? `niptaara_u_${globalThis.crypto.randomUUID().slice(0, 12)}`
            : `niptaara_u_${Date.now().toString(36)}`;

        const brokerBaseUrl = hostedCfg.brokerBaseUrl.endsWith("/")
          ? hostedCfg.brokerBaseUrl
          : `${hostedCfg.brokerBaseUrl}/`;

        const agent = new sdk.ConversationAgent({
          apiKey: "",
          baseUrl: brokerBaseUrl,
          platform: "browser",
          audioInterface,
          config: {
            org_id: hostedCfg.orgId,
            workspace_id: hostedCfg.workspaceId,
            app_id: hostedCfg.appId,
            version: hostedCfg.version,
            interaction_type: sdk.InteractionType.CALL,
            user_identifier_type: "custom",
            user_identifier: pseudonymousUserId,
            input_sample_rate: 16000,
            output_sample_rate: 16000,
            initial_language_name: mapIndicLangToVoiceAgentName(
              voiceLangRef.current
            ) as never,
          },
          audioLevelCallback: (level) => {
            if (!callActiveRef.current) return;
            setMicLevel(Math.min(1, level.rms * 10));
          },
          stateCallback: (nextState) => {
            if (!callActiveRef.current) return;
            if (nextState === sdk.AgentState.SPEAKING) {
              setPhase("speaking");
            } else if (
              nextState === sdk.AgentState.LISTENING ||
              nextState === sdk.AgentState.CONNECTED
            ) {
              setPhase("listening");
            } else if (nextState === sdk.AgentState.CONNECTING) {
              setPhase("thinking");
            } else if (nextState === sdk.AgentState.ERROR) {
              setErrorMsg(
                "Live call disconnected unexpectedly. You can restart or type below."
              );
              endLiveCall();
            } else if (nextState === sdk.AgentState.IDLE) {
              callActiveRef.current = false;
              setCallActive(false);
              setPhase("idle");
              setMicLevel(0);
            }
          },
          eventCallback: async (event) => {
            if (!callActiveRef.current) return;
            const evtType = String((event as { type?: string }).type ?? "");
            if (evtType === "server.event.user_speech_start") {
              setPhase("capturing");
            } else if (evtType === "server.event.user_speech_end") {
              setPhase("thinking");
            }
          },
          transcriptCallback: async (msg) => {
            const cleaned = (msg.content ?? "").trim();
            if (!cleaned) return;
            const role: "user" | "assistant" =
              String(msg.role).toLowerCase() === "user" ? "user" : "assistant";
            setTurns((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === role && last.text === cleaned) {
                return prev;
              }
              return [
                ...prev,
                {
                  id: `${role === "user" ? "u" : "a"}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  role,
                  text: cleaned,
                },
              ];
            });
          },
          endCallback: async () => {
            hostedAgentRef.current = null;
            hostedAudioRef.current = null;
            callActiveRef.current = false;
            setCallActive(false);
            setPhase("idle");
            setMicLevel(0);
          },
        });

        hostedAgentRef.current = agent;
        callActiveRef.current = true;
        setCallActive(true);
        // Prevent third-party @sarvam/voice-agents-sdk debug logs from printing signed wss:// URLs to console
        const originalConsoleLog = console.log;
        console.log = (...args: unknown[]) => {
          const joined = args.map((a) => (typeof a === "string" ? a : "")).join(" ");
          if (
            /\[SDK\]\s+(?:Got signed URL|Final WebSocket URL)/i.test(joined) ||
            /wss?:\/\/[^\s]*(?:token|sig|signature|auth)=/i.test(joined)
          ) {
            return;
          }
          originalConsoleLog.apply(console, args);
        };
        let connected = false;
        try {
          await agent.start();
          connected = await agent.waitForConnect(15);
        } finally {
          console.log = originalConsoleLog;
        }
        if (!connected && callActiveRef.current) {
          throw new Error("Could not connect to the voice call right now.");
        }
        if (callActiveRef.current) {
          setPhase("listening");
        }
        return;
      } catch (err) {
        endLiveCall();
        const msg = err instanceof Error ? err.message : "";
        if (/notallowed|permission|denied/i.test(msg)) {
          setErrorMsg(
            "Microphone permission was denied. Allow mic access for voice calls, or type below."
          );
        } else {
          setErrorMsg(
            msg || "Could not start the voice call right now. Please retry or type below."
          );
        }
        return;
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);
      analyserRef.current = analyser;

      callActiveRef.current = true;
      setCallActive(true);
      setPhase("listening");

      const dataArray = new Float32Array(analyser.fftSize);
      let lastLevelUiUpdate = 0;

      const tickVad = () => {
        if (!callActiveRef.current || !analyserRef.current) return;

        analyserRef.current.getFloatTimeDomainData(dataArray);
        let sumSq = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          sumSq += dataArray[i]! * dataArray[i]!;
        }
        const rms = Math.sqrt(sumSq / dataArray.length);
        const now = Date.now();

        if (now - lastLevelUiUpdate > 65) {
          lastLevelUiUpdate = now;
          setMicLevel(Math.min(1, rms * 10));
        }

        const currentPhase = phaseRef.current;

        if (currentPhase === "speaking") {
          if (rms > BARGE_IN_RMS) {
            bargeInFramesRef.current += 1;
            if (bargeInFramesRef.current >= 5) {
              bargeInFramesRef.current = 0;
              stopAudioPlayback();
              setPhase("listening");
              beginUtteranceCapture();
            }
          } else {
            bargeInFramesRef.current = 0;
          }
        } else if (currentPhase === "listening") {
          if (rms > SPEECH_START_RMS) {
            beginUtteranceCapture();
          }
        } else if (currentPhase === "capturing" && isCapturingRef.current) {
          if (rms > SPEECH_START_RMS * 0.72) {
            lastVoiceAtRef.current = now;
          }
          const silenceElapsed = now - lastVoiceAtRef.current;
          const totalElapsed = now - speechStartedAtRef.current;
          if (
            (silenceElapsed >= SILENCE_COMMIT_MS && totalElapsed >= MIN_UTTERANCE_MS) ||
            totalElapsed >= MAX_UTTERANCE_MS
          ) {
            stopUtteranceRecorder(false);
          }
        }

        vadRafRef.current = window.requestAnimationFrame(tickVad);
      };

      vadRafRef.current = window.requestAnimationFrame(tickVad);
    } catch {
      endLiveCall();
      setErrorMsg(
        "Microphone permission was denied. Allow mic access for voice calls, or type below."
      );
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = textInput.trim();
    if (!cleaned || phase === "thinking") return;
    setTextInput("");
    await sendTurn({ text: cleaned });
  };

  const handleConvertToTasks = () => {
    const userSummary = turns
      .filter((item) => item.role === "user")
      .map((item) => item.text)
      .join(". ");
    if (!userSummary.trim()) return;
    endLiveCall();
    setComposerDraft(userSummary);
    router.push("/assistant");
  };

  const headlineText =
    phase === "listening"
      ? "Listening..."
      : phase === "capturing"
        ? "Hearing you..."
        : phase === "thinking"
          ? "Thinking..."
          : phase === "speaking"
            ? "Speaking"
            : "Talk it out";

  const sublineText =
    phase === "listening"
      ? "Speak naturally. Pause when you finish a thought."
      : phase === "capturing"
        ? "Keep going. Niptaara replies as soon as you pause."
        : phase === "thinking"
          ? "Preparing a response..."
          : phase === "speaking"
            ? "Speak anytime to interrupt."
            : "Start a live call to think aloud, practise a conversation, or sort out your day.";

  const orbStateClasses = [
    callActive ? "is-active" : "",
    phase === "capturing" ? "is-capturing" : "",
    phase === "speaking" ? "is-speaking" : "",
    phase === "thinking" ? "is-thinking" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      aria-label="Live Voice Studio"
      className="v2-voice-studio px-5 py-6 sm:px-8 sm:py-7 space-y-6"
    >
      {/* Minimal Single-Row Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="v2-voice-segmented"
          role="group"
          aria-label="Conversation mode"
        >
          {PERSONA_OPTIONS.map((opt) => {
            const active = persona === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  if (callActiveRef.current) {
                    endLiveCall();
                  }
                  setPersona(opt.id);
                }}
                className={`v2-voice-seg-btn ${active ? "is-active" : ""}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <label htmlFor="voice-studio-lang" className="sr-only">
              Voice conversation language
            </label>
            <select
              id="voice-studio-lang"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as IndicLangCode)}
              className="min-h-[38px] appearance-none rounded-full border border-[#0F172A]/10 bg-white/85 pl-3.5 pr-8 text-[13px] font-medium text-[#0F172A] shadow-xs transition-colors hover:border-[#2563EB]/30 cursor-pointer"
            >
              {INDIC_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeName} · {l.englishName}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#64748B]"
              aria-hidden="true"
            />
          </div>

          <button
            type="button"
            onClick={() => setAutoSpeak((v) => !v)}
            aria-pressed={autoSpeak}
            aria-label={autoSpeak ? "Mute spoken replies" : "Unmute spoken replies"}
            title={autoSpeak ? "Voice reply on" : "Voice reply muted"}
            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-[#0F172A]/10 bg-white/85 text-[#0F172A] shadow-xs transition-all hover:border-[#2563EB]/30 hover:scale-105 cursor-pointer"
          >
            {autoSpeak ? (
              <Volume2 className="h-4 w-4 text-[#059669]" />
            ) : (
              <VolumeX className="h-4 w-4 text-[#64748B]" />
            )}
          </button>
        </div>
      </div>

      {/* Centered Ultra-Realistic Floating Orb Stage */}
      <div className="flex flex-col items-center text-center pt-1 pb-2">
        <button
          type="button"
          onClick={() => {
            if (callActive) {
              endLiveCall();
            } else if (phase !== "thinking") {
              void startLiveCall();
            }
          }}
          aria-label={callActive ? "End live call" : "Start live call"}
          className={`v2-voice-orb-hero ${orbStateClasses}`}
        >
          <span className="v2-voice-orb-aura" aria-hidden="true" />
          <span className="v2-voice-ring v2-voice-ring-1" aria-hidden="true" />
          <span className="v2-voice-ring v2-voice-ring-2" aria-hidden="true" />
          <span
            className="v2-voice-orb-core"
            style={{
              transform:
                callActive && micLevel > 0.06
                  ? `scale(${(1 + micLevel * 0.095).toFixed(3)})`
                  : undefined,
            }}
          >
            <img
              src="/assets/voice-ai-orb.webp"
              alt="Niptaara voice sphere"
              className="v2-voice-orb-img"
            />
          </span>
        </button>

        <h2 className="mt-2 text-[22px] font-semibold tracking-[-0.02em] text-[#0F172A]">
          {headlineText}
        </h2>
        <p className="mt-1 max-w-[440px] text-[13.5px] leading-relaxed text-[#64748B]">
          {sublineText}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!callActive ? (
            <button
              type="button"
              disabled={phase === "thinking"}
              onClick={() => void startLiveCall()}
              className="v2-btn-primary rounded-full px-7 min-h-[46px]"
            >
              {phase === "thinking" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Phone className="h-4 w-4" />
                  <span>Start Live Call</span>
                </>
              )}
            </button>
          ) : (
            <>
              {phase === "speaking" && (
                <button
                  type="button"
                  onClick={() => {
                    if (hostedAudioRef.current) {
                      hostedAudioRef.current.interrupt();
                    } else {
                      stopAudioPlayback();
                    }
                    setPhase("listening");
                  }}
                  className="v2-btn-secondary rounded-full px-5 min-h-[46px]"
                >
                  <Square className="h-3.5 w-3.5 text-[#E11D48]" />
                  <span>Interrupt</span>
                </button>
              )}
              <button
                type="button"
                onClick={endLiveCall}
                className="v2-btn-danger rounded-full px-6 min-h-[46px]"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End Live Call</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Progressive Conversation Transcript (Appears cleanly once you speak or type) */}
      {turns.length > 0 && (
        <div className="mx-auto w-full max-w-[680px] space-y-3 pt-2 border-t border-[#0F172A]/6">
          <div className="max-h-[240px] overflow-y-auto space-y-2.5 pr-1">
            {turns.map((item) => (
              <div
                key={item.id}
                className={`rounded-[16px] px-4 py-2.5 text-[13.5px] leading-relaxed ${
                  item.role === "user"
                    ? "ml-10 bg-[#EFF6FF]/90 text-[#0F172A] border border-[#BFDBFE]/70"
                    : "mr-10 bg-white/90 text-[#0F172A] border border-[#0F172A]/8"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5 text-[11.5px] font-medium text-[#64748B]">
                  <span>{item.role === "user" ? "You" : "Niptaara"}</span>
                  {item.audioBase64 && (
                    <button
                      type="button"
                      onClick={() => void playBase64Reply(item.audioBase64!)}
                      className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Replay</span>
                    </button>
                  )}
                </div>
                <p>{item.text}</p>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                stopAudioPlayback();
                setTurns([]);
              }}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-[12.5px] font-medium text-[#64748B] hover:bg-[#0F172A]/5 hover:text-[#0F172A] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              onClick={handleConvertToTasks}
              className="v2-btn-primary rounded-full px-5 min-h-[40px] text-[13.5px]"
            >
              <span>Turn into tasks</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Minimal Floating Glass Message Bar */}
      <form
        onSubmit={handleSendText}
        className="mx-auto w-full max-w-[600px]"
      >
        <div className="v2-voice-input-pill">
          <label htmlFor="voice-ai-text-turn" className="sr-only">
            Message Niptaara
          </label>
          <input
            id="voice-ai-text-turn"
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Or type what is on your mind..."
            className="w-full border-0 bg-transparent text-[14px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
          />
          <button
            type="submit"
            disabled={phase === "thinking" || !textInput.trim()}
            aria-label="Send message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-white transition-all hover:bg-[#1E40AF] hover:scale-105 disabled:opacity-40 disabled:hover:scale-100 cursor-pointer"
          >
            {phase === "thinking" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="mx-auto flex w-full max-w-[600px] items-center gap-2 rounded-[14px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[13px] text-[#B91C1C]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </section>
  );
}
