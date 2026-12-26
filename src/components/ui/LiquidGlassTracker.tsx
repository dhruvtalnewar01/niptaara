"use client";

import { useEffect } from "react";

const TRACKER_SELECTOR =
  ".niptaara-landing .glass-hover, .niptaara-app-bg .glass-specular, .niptaara-v2-shell .v2-glass-card";

export function LiquidGlassTracker() {
  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.matches) return;

    let rafId: number | null = null;
    let lastEvent: PointerEvent | null = null;
    let reducedMotion = false;

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };

    const updateGlow = () => {
      rafId = null;
      if (reducedMotion || !lastEvent) return;

      const target = lastEvent.target;
      if (!(target instanceof Element)) return;

      const glassEl = target.closest(TRACKER_SELECTOR);
      if (!(glassEl instanceof HTMLElement)) return;

      const rect = glassEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const xPct = Math.max(
        0,
        Math.min(100, ((lastEvent.clientX - rect.left) / rect.width) * 100)
      );
      const yPct = Math.max(
        0,
        Math.min(100, ((lastEvent.clientY - rect.top) / rect.height) * 100)
      );

      glassEl.style.setProperty("--gx", `${xPct.toFixed(1)}%`);
      glassEl.style.setProperty("--gy", `${yPct.toFixed(1)}%`);
      glassEl.style.setProperty("--mx", `${xPct.toFixed(1)}%`);
      glassEl.style.setProperty("--my", `${yPct.toFixed(1)}%`);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion || event.pointerType === "touch") return;
      lastEvent = event;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateGlow);
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    motionQuery.addEventListener?.("change", handleMotionChange);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      motionQuery.removeEventListener?.("change", handleMotionChange);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return null;
}
