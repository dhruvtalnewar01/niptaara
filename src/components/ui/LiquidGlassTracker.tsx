"use client";

import { useEffect } from "react";

const GLASS_SURFACE_SELECTOR = [
  ".glass-interactive",
  ".glass-interactive-visible",
  ".glass-card",
  ".glass-btn-primary",
  ".glass-btn-secondary",
  ".glass-nav-pill",
  ".niptaara-landing .glass-hover",
].join(", ");

export function LiquidGlassTracker() {
  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = mediaQuery.matches;
    let rafId: number | null = null;
    let pendingTarget: HTMLElement | null = null;
    let pendingX = 0;
    let pendingY = 0;

    const flushCoordinates = () => {
      rafId = null;
      if (!pendingTarget || reducedMotion || !pendingTarget.isConnected) {
        pendingTarget = null;
        return;
      }

      const rect = pendingTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const gx = Math.max(0, Math.min(100, ((pendingX - rect.left) / rect.width) * 100));
        const gy = Math.max(0, Math.min(100, ((pendingY - rect.top) / rect.height) * 100));
        pendingTarget.style.setProperty("--gx", `${gx.toFixed(2)}%`);
        pendingTarget.style.setProperty("--gy", `${gy.toFixed(2)}%`);
      }

      pendingTarget = null;
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion) return;
      if (!(event.target instanceof Element)) return;

      const surface = event.target.closest<HTMLElement>(GLASS_SURFACE_SELECTOR);
      if (!surface) return;

      pendingTarget = surface;
      pendingX = event.clientX;
      pendingY = event.clientY;

      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushCoordinates);
      }
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (reducedMotion && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
        pendingTarget = null;
      }
    };

    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    mediaQuery.addEventListener("change", handleMotionChange);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      mediaQuery.removeEventListener("change", handleMotionChange);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return null;
}
