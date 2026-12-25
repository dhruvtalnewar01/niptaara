"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpLeft, FileCheck2, FolderKanban, Gauge } from "lucide-react";
import { LanguageSelector } from "@/components/layout/LanguageSelector";

const APP_NAV_ITEMS = [
  { href: "/workspace", label: "Workspace", icon: FileCheck2 },
  { href: "/cases", label: "Cases", icon: FolderKanban },
  { href: "/evals", label: "Benchmarks", icon: Gauge },
];

export function AppHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 w-full backdrop-blur-xl bg-white/75 border-b border-slate-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_6px_24px_-12px_rgba(15,23,42,0.08)]">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="glass-nav-pill inline-flex h-9 items-center gap-2.5 rounded-[6px] px-2 text-[#0F172A] shrink-0"
        >
          <span className="relative z-[1] flex h-7 w-7 items-center justify-center rounded-[6px] border border-slate-200/90 bg-white/85 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,1)]">
            <img
              src="/assets/logo.webp"
              alt="Niptaara"
              className="h-full w-full object-contain"
            />
          </span>
          <span className="relative z-[1] text-[15px] font-semibold tracking-[-0.02em] text-[#0F172A]">
            Niptaara
          </span>
        </Link>

        <nav
          aria-label="Workspace navigation"
          className="hidden md:flex h-full items-center gap-1"
        >
          {APP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <div
                key={item.href}
                className={`flex h-full items-center border-b-2 transition-colors duration-150 ${
                  isActive ? "border-[#0F4C81]" : "border-transparent"
                }`}
              >
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`glass-nav-pill inline-flex h-9 items-center gap-2 rounded-[6px] px-3 text-[13.5px] ${
                    isActive
                      ? "bg-[#EFF6FF]/85 font-semibold text-[#0F4C81]"
                      : "font-medium text-[#334155] hover:text-[#0F172A]"
                  }`}
                >
                  <Icon
                    className={`relative z-[1] h-4 w-4 ${
                      isActive ? "text-[#0F4C81]" : "text-[#64748B]"
                    }`}
                    strokeWidth={1.75}
                  />
                  <span className="relative z-[1]">{item.label}</span>
                </Link>
              </div>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <LanguageSelector />
          <Link
            href="/"
            aria-label="Overview"
            className="glass-btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[6px] px-2.5 sm:px-3 text-[13px] font-medium text-[#334155]"
          >
            <ArrowUpLeft
              className="relative z-[1] h-4 w-4 text-[#0F4C81]"
              strokeWidth={1.75}
            />
            <span className="relative z-[1] hidden sm:inline">Overview</span>
          </Link>
        </div>
      </div>

      <nav
        aria-label="Mobile workspace navigation"
        className="flex md:hidden items-center justify-between gap-1 border-t border-slate-200/70 bg-white/70 px-3 py-1 backdrop-blur-lg"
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
              className={`glass-nav-pill flex flex-1 items-center justify-center gap-1.5 rounded-[6px] border-b-2 px-2 py-1.5 text-[12.5px] ${
                isActive
                  ? "border-[#0F4C81] bg-[#EFF6FF]/85 font-semibold text-[#0F4C81]"
                  : "border-transparent font-medium text-[#334155]"
              }`}
            >
              <Icon
                className={`relative z-[1] h-3.5 w-3.5 ${
                  isActive ? "text-[#0F4C81]" : "text-[#64748B]"
                }`}
                strokeWidth={1.75}
              />
              <span className="relative z-[1]">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
