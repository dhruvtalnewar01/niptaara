"use client";

import { useEffect } from "react";

const LANDING_TRACKER_SELECTOR = ".niptaara-landing .glass-hover";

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

      const glassEl = target.closest(LANDING_TRACKER_SELECTOR);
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
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion) return;
      lastEvent = event;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateGlow);
      }
    };

    motionQuery.addEventListener("change", handleMotionChange);
    document.addEventListener("pointermove", handlePointerMove, {
      passive: true,
    });

    return () => {
      motionQuery.removeEventListener("change", handleMotionChange);
      document.removeEventListener("pointermove", handlePointerMove);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return null;
}
