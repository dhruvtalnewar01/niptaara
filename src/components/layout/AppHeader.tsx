"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpLeft, FileCheck2, FolderKanban, Gauge } from "lucide-react";
import { LanguageSelector } from "@/components/layout/LanguageSelector";

const APP_NAV_ITEMS = [
  {
    href: "/workspace",
    label: "Workspace",
    icon: FileCheck2,
    activeColor: "text-[#1D4ED8]",
    activeBg: "bg-gradient-to-r from-[#EFF6FF] to-[#EEF2FF] border-[#BFDBFE]/80",
    activeBar: "bg-gradient-to-r from-[#06B6D4] via-[#2563EB] to-[#4F46E5]",
  },
  {
    href: "/cases",
    label: "Cases",
    icon: FolderKanban,
    activeColor: "text-[#047857]",
    activeBg: "bg-gradient-to-r from-[#ECFDF5] to-[#F0FDFA] border-[#A7F3D0]/80",
    activeBar: "bg-gradient-to-r from-[#10B981] to-[#0EA5E9]",
  },
  {
    href: "/evals",
    label: "Benchmarks",
    icon: Gauge,
    activeColor: "text-[#6D28D9]",
    activeBg: "bg-gradient-to-r from-[#F5F3FF] to-[#FDF2F8] border-[#DDD6FE]/80",
    activeBar: "bg-gradient-to-r from-[#7C3AED] to-[#EC4899]",
  },
];

export function AppHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 w-full bg-white/76 backdrop-blur-xl border-b border-white/90 shadow-[0_1px_0_rgba(15,23,42,0.06),0_10px_28px_-14px_rgba(37,99,235,0.14)]">
      {/* Subtle Prismatic Hairline Accent */}
      <div
        aria-hidden="true"
        className="h-[2.5px] w-full bg-gradient-to-r from-[#06B6D4] via-[#2563EB] via-[#7C3AED] to-[#EC4899]"
      />
      <div className="mx-auto flex h-[60px] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="glass-nav-pill inline-flex h-10 items-center gap-2.5 px-2 text-[#0F172A] shrink-0"
        >
          <span className="relative z-[1] flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/95 bg-white/90 p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_4px_12px_-4px_rgba(79,70,229,0.22)]">
            <img
              src="/assets/logo.webp"
              alt="Niptaara"
              className="h-full w-full object-contain"
            />
          </span>
          <div className="relative z-[1] flex flex-col leading-none">
            <span className="text-[15.5px] font-bold tracking-[-0.025em] text-[#0F172A]">
              Niptaara
            </span>
            <span className="hidden sm:block mt-0.5 font-mono text-[10px] font-medium tracking-wide text-[#64748B]">
              INDIC ADMIN ENGINE
            </span>
          </div>
        </Link>

        <nav
          aria-label="Workspace navigation"
          className="hidden md:flex h-full items-center gap-1.5"
        >
          {APP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <div
                key={item.href}
                className="relative flex h-full items-center"
              >
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`glass-nav-pill inline-flex h-9 items-center gap-2 border px-3.5 text-[13.5px] ${
                    isActive
                      ? `${item.activeBg} font-semibold ${item.activeColor} shadow-[0_4px_14px_-6px_rgba(37,99,235,0.25)]`
                      : "border-transparent font-medium text-[#334155] hover:text-[#0F172A]"
                  }`}
                >
                  <Icon
                    className={`relative z-[1] h-4 w-4 ${
                      isActive ? item.activeColor : "text-[#64748B]"
                    }`}
                    strokeWidth={1.85}
                  />
                  <span className="relative z-[1]">{item.label}</span>
                </Link>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 left-2 right-2 h-[2.5px] rounded-full ${item.activeBar}`}
                  />
                )}
              </div>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <LanguageSelector />
          <Link
            href="/"
            aria-label="Overview"
            className="glass-btn-secondary inline-flex h-9 items-center gap-1.5 px-2.5 sm:px-3 text-[13px] font-medium text-[#334155]"
          >
            <ArrowUpLeft
              className="relative z-[1] h-4 w-4 text-[#2563EB]"
              strokeWidth={1.85}
            />
            <span className="relative z-[1] hidden sm:inline">Overview</span>
          </Link>
        </div>
      </div>

      <nav
        aria-label="Mobile workspace navigation"
        className="flex md:hidden items-center justify-between gap-1.5 border-t border-slate-200/75 bg-white/80 px-3 py-1.5 backdrop-blur-lg"
      >
        {APP_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`glass-nav-pill flex flex-1 items-center justify-center gap-1.5 border px-2 py-1.5 text-[12.5px] ${
                isActive
                  ? `${item.activeBg} font-semibold ${item.activeColor}`
                  : "border-transparent font-medium text-[#334155]"
              }`}
            >
              <Icon
                className={`relative z-[1] h-3.5 w-3.5 ${
                  isActive ? item.activeColor : "text-[#64748B]"
                }`}
                strokeWidth={1.85}
              />
              <span className="relative z-[1]">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
