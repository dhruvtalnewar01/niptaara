"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Languages,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { VoiceAiOrb } from "@/components/ui/VoiceAiOrb";
import {
  INDIC_LANGUAGES,
  type IndicLangCode,
  type NativeBriefing,
} from "@/types/case";

interface NativeAudioBriefProps {
  briefing: NativeBriefing | null;
  telemetryMs: Record<string, number>;
  isLocalizing?: boolean;
  isSynthesizingAudio?: boolean;
  onRegenerate: (targetLanguage: IndicLangCode) => void;
}

function formatAudioClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function base64ToMp3BlobUrl(base64: string): string | null {
  try {
    const clean = base64.replace(/^data:audio\/[a-z0-9+.-]+;base64,/i, "");
    const binary = window.atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "audio/mpeg" });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export default function NativeAudioBrief({
  briefing,
  telemetryMs,
  isLocalizing = false,
  isSynthesizingAudio = false,
  onRegenerate,
}: NativeAudioBriefProps) {
  const { languageCode } = useNiptaaraLanguage();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const activeLangMeta = useMemo(
    () =>
      INDIC_LANGUAGES.find((l) => l.code === languageCode) ??
      INDIC_LANGUAGES[0],
    [languageCode]
  );

  const briefingLangMeta = useMemo(
    () =>
      INDIC_LANGUAGES.find((l) => l.code === briefing?.languageCode) ??
      activeLangMeta,
    [briefing?.languageCode, activeLangMeta]
  );

  useEffect(() => {
    const audioEl = audioRef.current;
    audioEl?.pause();
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }

    if (!briefing?.audioBase64) {
      setAudioUrl(null);
      return;
    }

    const url = base64ToMp3BlobUrl(briefing.audioBase64);
    activeObjectUrlRef.current = url;
    setAudioUrl(url);

    return () => {
      audioEl?.pause();
      if (url) {
        URL.revokeObjectURL(url);
      }
      if (activeObjectUrlRef.current === url) {
        activeObjectUrlRef.current = null;
      }
    };
  }, [briefing?.audioBase64, briefing?.languageCode]);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  if (!briefing && !isLocalizing && !isSynthesizingAudio) {
    return null;
  }

  const languageMismatch = Boolean(
    briefing && briefing.languageCode !== languageCode
  );
  const isBusy = isLocalizing || isSynthesizingAudio;

  const togglePlayPause = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleReplay = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    el.currentTime = 0;
    setCurrentTime(0);
    try {
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    const el = audioRef.current;
    if (el && Number.isFinite(nextTime)) {
      el.currentTime = nextTime;
      setCurrentTime(nextTime);
    }
  };

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const telemetryItems = [
    { label: "Doc AI", value: telemetryMs.docAi },
    { label: "Voice", value: telemetryMs.voice },
    { label: "Retrieve", value: telemetryMs.retrieve },
    { label: "Prism", value: telemetryMs.prism },
    { label: "105B", value: telemetryMs.execute },
    { label: "Audit", value: telemetryMs.audit },
    { label: "Localize", value: telemetryMs.localize },
    { label: "Bulbul", value: telemetryMs.tts },
  ];

  return (
    <section className="glass-card glass-specular glass-accent-coral p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0]/80 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="glass-badge badge-coral px-2 py-0.5 font-mono text-xs font-semibold">
            04
          </span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
              Native-Script Approval Briefing
            </h2>
            <p className="text-xs text-[#64748B]">
              Mayura formal native translation and Bulbul v4 Flash spoken
              approval audio
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="glass-badge badge-coral px-2.5 py-0.5 text-xs font-medium">
            <Languages
              className="mr-1.5 h-3.5 w-3.5 text-[#0F4C81]"
              strokeWidth={1.75}
            />
            {briefingLangMeta.nativeName} ({briefingLangMeta.code})
          </span>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRegenerate(languageCode)}
            className={`glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ${
              languageMismatch
                ? "border-[#0F4C81] text-[#0F4C81]"
                : "text-[#0F172A]"
            }`}
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>
              {languageMismatch
                ? `Regenerate in ${activeLangMeta.englishName}`
                : "Regenerate in Current Language"}
            </span>
          </button>
        </div>
      </div>

      {/* Native Script 3-Sentence Summary */}
      {isLocalizing ? (
        <div className="glass-panel-sub rounded-[6px] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F4C81]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            <span>
              Translating approval summary to {activeLangMeta.nativeName} via
              Mayura...
            </span>
          </div>
          <div className="h-4 w-11/12 animate-pulse rounded-[6px] bg-slate-200/80" />
          <div className="h-4 w-4/5 animate-pulse rounded-[6px] bg-slate-200/80" />
        </div>
      ) : briefing?.text ? (
        <div
          lang={briefing.languageCode}
          className="glass-panel-sub rounded-[6px] p-4"
        >
          <p className="text-[16px] leading-[1.65] text-[#0F172A]">
            {briefing.text}
          </p>
        </div>
      ) : null}

      {/* Bulbul v4 Flash HTML5 Audio Controller with Natural Voice AI Orb */}
      <div className="glass-panel-sub p-4 flex flex-col sm:flex-row items-center gap-4">
        <VoiceAiOrb
          size="md"
          active={isPlaying || isSynthesizingAudio}
          label="Bulbul v4 Flash Spoken Briefing Orb"
        />

        <div className="min-w-0 flex-1 w-full space-y-2.5">
          {audioUrl && (
            <audio
              ref={audioRef}
              src={audioUrl}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d)) setDuration(d);
              }}
              onTimeUpdate={(e) => {
                setCurrentTime(e.currentTarget.currentTime);
              }}
              onEnded={() => {
                setIsPlaying(false);
              }}
              onPause={() => {
                setIsPlaying(false);
              }}
              onPlay={() => {
                setIsPlaying(true);
              }}
            />
          )}

          <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!audioUrl || isBusy}
            onClick={() => void togglePlayPause()}
            className="glass-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            {isSynthesizingAudio ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                <span>Synthesizing Bulbul Audio...</span>
              </>
            ) : isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Play Briefing</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!audioUrl || isBusy}
            onClick={() => void handleReplay()}
            aria-label="Replay spoken briefing from start"
            className="glass-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Replay</span>
          </button>

          {/* Interactive Scrub Bar */}
          <div className="flex min-w-[160px] flex-1 items-center gap-2.5">
            <Volume2
              className="h-4 w-4 shrink-0 text-[#0F4C81]"
              strokeWidth={1.75}
            />
            <div className="relative flex flex-1 items-center">
              <div className="h-[6px] w-full overflow-hidden rounded-[6px] bg-slate-200">
                <div
                  className="h-full rounded-[6px] bg-[#0F4C81] transition-all duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                aria-label="Audio briefing playback progress"
                min={0}
                max={duration > 0 ? duration : 0}
                step={0.1}
                value={currentTime}
                disabled={!audioUrl || duration <= 0}
                onChange={handleSeek}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>
            <span className="shrink-0 font-mono text-xs text-[#334155] tabular-nums">
              {formatAudioClock(currentTime)} / {formatAudioClock(duration)}
            </span>
          </div>
        </div>
        </div>
      </div>

      {/* 12px JetBrains Mono Telemetry Footer Breakdown */}
      <div className="border-t border-slate-200/80 pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[12px] text-[#64748B] tabular-nums">
          {telemetryItems.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1">
              <span className="text-[#334155]">{item.label}:</span>
              <span className="font-semibold text-[#0F172A]">
                {typeof item.value === "number" && item.value > 0
                  ? `${item.value} ms`
                  : "--"}
              </span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
