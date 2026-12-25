"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

interface MetricItem {
  glyph: string;
  target: number;
  label: string;
}

const LANDING_METRICS: MetricItem[] = [
  { glyph: "<", target: 10, label: "Indian Languages" },
  { glyph: "%", target: 8, label: "Sarvam AI Engines" },
  { glyph: "*", target: 30, label: "Verified Eval Cases" },
  { glyph: "#", target: 4, label: "Regulatory Frameworks" },
];

const NAV_LINKS = [
  { href: "/", label: "Home", active: true },
  { href: "/workspace", label: "Workspace", active: false },
  { href: "/cases", label: "Cases", active: false },
  { href: "/evals", label: "Benchmarks", active: false },
];

const CLOUDFRONT_VIDEO_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260809_012548_ef22562c-c0ae-4816-ad9d-f8922af4e6a7.mp4";

export function HeroLanding() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [counts, setCounts] = useState<number[]>(() =>
    LANDING_METRICS.map(() => 0)
  );
  const footerRef = useRef<HTMLElement | null>(null);
  const animatedRef = useRef(false);

  // IntersectionObserver count-up with easeOutCubic and reduced-motion guard
  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) {
      setCounts(LANDING_METRICS.map((item) => item.target));
      animatedRef.current = true;
      return;
    }

    const node = footerRef.current;
    if (!node) return;

    let rafId: number | null = null;

    const startAnimation = () => {
      if (animatedRef.current) return;
      animatedRef.current = true;

      const durationMs = 1050;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);

        setCounts(
          LANDING_METRICS.map((item) => Math.round(item.target * eased))
        );

        if (t < 1) {
          rafId = window.requestAnimationFrame(step);
        } else {
          setCounts(LANDING_METRICS.map((item) => item.target));
        }
      };

      rafId = window.requestAnimationFrame(step);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            startAnimation();
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  // Close mobile drawer on Escape key or desktop resize (> 720px)
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };

    const handleResize = () => {
      if (window.innerWidth > 720) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileMenuOpen]);

  return (
    <div className="niptaara-landing">
      <div className="bg" aria-hidden="true">
        <video
          className="bg-video"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
        >
          <source src={CLOUDFRONT_VIDEO_URL} type="video/mp4" />
        </video>
        <div className="bg-vignette" />
      </div>

      <div className="page">
        <header className="site-header">
          <Link href="/" className="logo-btn glass-hover" aria-label="Niptaara Home">
            <img src="/assets/logo.webp" alt="Niptaara logo" />
          </Link>

          <nav className="desktop-nav glass-hover" aria-label="Primary navigation">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={link.active ? "is-active" : undefined}
              >
                {link.label}
                {link.active && (
                  <span className="nav-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                )}
              </Link>
            ))}
          </nav>

          <Link href="/workspace" className="desktop-launch glass-hover">
            <span>Launch App</span>
          </Link>

          <button
            type="button"
            className={`mobile-menu-btn glass-hover${mobileMenuOpen ? " is-open" : ""}`}
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="niptaara-mobile-sheet"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            <span className="burger-line" />
            <span className="burger-line" />
          </button>
        </header>

        <main className="hero">
          <div className="trust-row">
            <div className="trust-rings" aria-hidden="true">
              <div
                className="trust-ring trust-ring--1"
                title="Document verification"
              >
                <span className="trust-ring-inner">
                  <i className="fa-solid fa-file-shield" />
                </span>
              </div>
              <div
                className="trust-ring trust-ring--2"
                title="Multilingual voice capture"
              >
                <span className="trust-ring-inner">
                  <i className="fa-solid fa-microphone-lines" />
                </span>
              </div>
              <div
                className="trust-ring trust-ring--3"
                title="Statutory rule checks"
              >
                <span className="trust-ring-inner">
                  <i className="fa-solid fa-scale-balanced" />
                </span>
              </div>
            </div>
            <div className="trust-pill glass-hover">
              <span>10 Indian Languages · TRAI, RBI &amp; IRDAI</span>
            </div>
          </div>

          <h1 className="hero-title">
            <span className="hero-line-1">Admin Tasks</span>
            <span className="hero-line-2">Cleared In Minutes</span>
          </h1>

          <p className="hero-sub">
            Upload Indian bills, notices, or claims and speak in your language to
            verify facts, check rules, and generate ready-to-send escalations.
          </p>

          <div className="hero-cta-wrap">
            <Link href="/workspace" className="hero-cta glass-hover">
              <span>Open Workspace</span>
            </Link>
          </div>
        </main>

        <footer
          ref={footerRef}
          className="stats-footer"
          aria-label="System telemetry summary"
        >
          {LANDING_METRICS.map((metric, idx) => (
            <div key={metric.label} className="stat-tile glass-hover">
              <div className="stat-top">
                <span className="stat-glyph" aria-hidden="true">
                  {metric.glyph}
                </span>
                <span className="stat-value">{counts[idx]}</span>
              </div>
              <div className="stat-label">{metric.label}</div>
            </div>
          ))}
        </footer>
      </div>

      {mobileMenuOpen && (
        <div
          className="mobile-drawer-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileMenuOpen(false);
            }
          }}
        >
          <nav id="niptaara-mobile-sheet" className="mobile-drawer-sheet">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`mobile-sheet-link${link.active ? " is-active" : ""}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <span>{link.label}</span>
              </Link>
            ))}
            <Link
              href="/workspace"
              className="mobile-sheet-launch"
              onClick={() => setMobileMenuOpen(false)}
            >
              Launch App
            </Link>
          </nav>
        </div>
      )}
    </div>
  );
}
