"use client";

import React from "react";

interface VoiceAiOrbProps {
  size?: "sm" | "md" | "lg";
  active?: boolean;
  label?: string;
  className?: string;
}

const SIZE_MAP = {
  sm: "h-16 w-16",
  md: "h-24 w-24",
  lg: "h-36 w-36 sm:h-40 sm:w-40",
} as const;

/**
 * Renders the transparent, uncropped Niptaara Voice AI orb animation naturally.
 * Strictly avoids cropping, zooming, or cutting off the outer glow.
 */
export function VoiceAiOrb({
  size = "md",
  active = false,
  label = "Niptaara Voice AI",
  className = "",
}: VoiceAiOrbProps) {
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${SIZE_MAP[size]} ${className}`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1.5 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.28)_0%,rgba(124,58,237,0.18)_45%,transparent_72%)] blur-md"
        />
      )}
      <img
        src="/assets/voice-ai-orb.webp"
        alt={label}
        draggable={false}
        decoding="async"
        className="relative z-[1] h-full w-full object-contain select-none"
      />
    </div>
  );
}
