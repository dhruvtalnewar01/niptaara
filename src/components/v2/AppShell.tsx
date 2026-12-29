"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  Globe,
  HardDrive,
  Home,
  Lock,
  LogIn,
  Menu,
  Settings,
  Sun,
  User,
  Users,
  X,
} from "lucide-react";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t, type MessageKey } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";

interface NavItem {
  href: string;
  labelKey: MessageKey;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  accentClass: string;
  matchPrefix?: string[];
}

const RAIL_ITEMS: readonly NavItem[] = [
  {
    href: "/workspace",
    labelKey: "navToday",
    icon: Sun,
    accentClass: "text-[#2563EB]",
    matchPrefix: ["/workspace", "/assistant"],
  },
  {
    href: "/cases",
    labelKey: "navTasks",
    icon: CheckSquare,
    accentClass: "text-[#059669]",
    matchPrefix: ["/cases", "/tasks"],
  },
  {
    href: "/spaces",
    labelKey: "navSpaces",
    icon: Users,
    accentClass: "text-[#7C3AED]",
    matchPrefix: ["/spaces", "/invite"],
  },
  {
    href: "/library",
    labelKey: "navLibrary",
    icon: BookOpen,
    accentClass: "text-[#0D9488]",
    matchPrefix: ["/library"],
  },
  {
    href: "/follow-ups",
    labelKey: "navFollowUps",
    icon: CalendarClock,
    accentClass: "text-[#D97706]",
    matchPrefix: ["/follow-ups"],
  },
  {
    href: "/activity",
    labelKey: "navActivity",
    icon: Activity,
    accentClass: "text-[#E11D48]",
    matchPrefix: ["/activity"],
  },
  {
    href: "/settings",
    labelKey: "navSettings",
    icon: Settings,
    accentClass: "text-[#475569]",
    matchPrefix: ["/settings", "/auth"],
  },
];

function isPathActive(pathname: string, item: NavItem): boolean {
  if (pathname === item.href) return true;
  return (item.matchPrefix ?? [item.href]).some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { languageCode, setLanguageCode } = useNiptaaraLanguage();
  const {
    authenticated,
    user,
    spaces,
    activeSpace,
    setActiveSpaceId,
    devicePersistence,
    guestImportCandidate,
    importSelectedGuestTasks,
    dismissGuestImport,
  } = useNiptaaraV2();

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [selectedImportIds, setSelectedImportIds] = useState<Record<string, boolean>>({});
  const [importingGuest, setImportingGuest] = useState(false);

  const pageTitle = useMemo(() => {
    if (pathname.startsWith("/assistant")) return "Review split";
    if (pathname.startsWith("/tasks/")) return "Task workbench";
    if (pathname.startsWith("/spaces/")) return "Space";
    if (pathname.startsWith("/invite/")) return "Invitation";
    if (pathname.startsWith("/auth")) return "Account";
    const matched = RAIL_ITEMS.find((item) => isPathActive(pathname, item));
    return matched ? t(languageCode, matched.labelKey) : "Niptaara";
  }, [pathname, languageCode]);

  const handleConfirmGuestImport = async () => {
    if (!guestImportCandidate) return;
    setImportingGuest(true);
    try {
      const chosen = guestImportCandidate.tasks
        .filter((task) => selectedImportIds[task.id] !== false)
        .map((task) => task.id);
      await importSelectedGuestTasks(chosen);
    } finally {
      setImportingGuest(false);
    }
  };

  return (
    <div className="niptaara-v2-shell">
      <a href="#main-content" className="v2-skip-link">
        Skip to main content
      </a>

      <div className="v2-layout">
        {/* Desktop & Tablet Liquid Glass Left Rail */}
        <aside className="v2-rail" aria-label="Workspace navigation">
          <div className="flex flex-col gap-5 w-full">
            <div className="flex items-center justify-between px-1.5">
              <Link
                href="/"
                prefetch={false}
                className="inline-flex items-center gap-2.5 text-[#0F172A] no-underline rounded-[12px] py-1 px-1.5 transition-transform duration-200 hover:scale-[1.03]"
                title="Back to Niptaara home"
              >
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[#E2E8F0] bg-white p-1 shadow-xs">
                  <img
                    src="/assets/logo.webp"
                    alt="Niptaara logo"
                    className="h-full w-full object-contain"
                  />
                </span>
                <span className="v2-rail-label text-[17px] font-bold tracking-tight text-[#0F172A]">
                  Niptaara
                </span>
              </Link>
              <Link
                href="/"
                prefetch={false}
                aria-label="Home landing page"
                title="Landing page"
                className="v2-rail-meta inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-transparent text-[#475569] transition-all hover:border-[#CBD5E1] hover:bg-white/90 hover:text-[#0F172A] hover:scale-105"
              >
                <Home className="h-4 w-4" strokeWidth={1.9} />
              </Link>
            </div>

            <nav className="flex flex-col gap-1.5 w-full" aria-label="Primary sections">
              {RAIL_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isPathActive(pathname, item);
                const label = t(languageCode, item.labelKey);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    aria-current={active ? "page" : undefined}
                    title={label}
                    className={`v2-nav-link ${active ? "is-active" : ""}`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${item.accentClass}`}
                      strokeWidth={active ? 2.2 : 1.85}
                    />
                    <span className="v2-rail-label truncate">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Rail Footer: Privacy & Session Indicator */}
          <div className="v2-rail-meta mt-4 border-t border-[#E2E8F0]/80 pt-3 px-0.5 flex flex-col gap-2">
            {authenticated && user ? (
              <Link
                href="/settings"
                prefetch={false}
                className="v2-glass-card flex min-h-[48px] items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-[#0F172A] no-underline"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white font-semibold shadow-xs">
                  {user.displayName.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-[#0F172A]">
                    {user.displayName}
                  </span>
                  <span className="block truncate text-[12px] text-[#475569]">
                    {user.email}
                  </span>
                </span>
              </Link>
            ) : (
              <div className="v2-glass-card p-3 text-[12.5px] text-[#475569]">
                <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                  {devicePersistence ? (
                    <HardDrive className="h-3.5 w-3.5 text-[#059669]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
                  )}
                  <span>
                    {devicePersistence ? "Saved on this device" : "Private session"}
                  </span>
                </div>
                <p className="mt-1 leading-snug text-[12px]">
                  {devicePersistence
                    ? "Stored locally in this browser."
                    : "In-memory only until you save or sign in."}
                </p>
                <Link
                  href="/auth"
                  prefetch={false}
                  className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1D4ED8] hover:underline"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign in to share tasks</span>
                </Link>
              </div>
            )}
          </div>
        </aside>

        {/* Main Column Container */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 66px Liquid Glass Utility Top Bar */}
          <header className="v2-topbar">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile Logo Badge */}
              <Link
                href="/"
                prefetch={false}
                className="inline-flex md:hidden h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white p-1"
                aria-label="Niptaara Home"
              >
                <img
                  src="/assets/logo.webp"
                  alt="Niptaara"
                  className="h-full w-full object-contain"
                />
              </Link>

              {/* Space Switcher */}
              <div className="relative flex min-w-0 items-center">
                <label htmlFor="v2-space-switcher" className="sr-only">
                  Active space
                </label>
                <select
                  id="v2-space-switcher"
                  value={activeSpace.id}
                  onChange={(e) => setActiveSpaceId(e.target.value)}
                  className="min-h-[40px] min-w-0 max-w-full truncate appearance-none rounded-[12px] border border-[#CBD5E1]/80 bg-white/90 pl-3.5 pr-8 text-[13.5px] font-semibold text-[#0F172A] shadow-xs transition-all hover:border-[#2563EB]/40 hover:shadow-sm cursor-pointer"
                >
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name.trim().toLowerCase() === sp.kind ? sp.name : sp.name + " (" + sp.kind + ")"}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2.5 h-4 w-4 text-[#475569]"
                  aria-hidden="true"
                />
              </div>

              <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline truncate text-[14px] font-semibold text-[#475569]">
                {pageTitle}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {/* UI Language Picker */}
              <div className="relative flex items-center">
                <Globe
                  className="pointer-events-none absolute left-2.5 h-4 w-4 text-[#2563EB]"
                  aria-hidden="true"
                />
                <label htmlFor="v2-ui-language" className="sr-only">
                  Interface language
                </label>
                <select
                  id="v2-ui-language"
                  value={languageCode}
                  onChange={(e) => setLanguageCode(e.target.value as IndicLangCode)}
                  className="min-h-[40px] appearance-none rounded-[12px] border border-[#CBD5E1]/80 bg-white/90 pl-8 pr-7 text-[13px] font-medium text-[#0F172A] shadow-xs transition-all hover:border-[#2563EB]/40 cursor-pointer"
                >
                  {INDIC_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.nativeName} · {lang.englishName}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#475569]"
                  aria-hidden="true"
                />
              </div>

              {/* Account Button */}
              <Link
                href={authenticated ? "/settings" : "/auth"}
                prefetch={false}
                aria-label={authenticated ? "Account settings" : "Sign in"}
                className="v2-btn-secondary min-h-[40px] px-3 text-[13.5px] no-underline"
              >
                <User className="h-4 w-4 text-[#7C3AED]" />
                <span className="hidden max-w-[120px] truncate md:inline-block">
                  {authenticated && user ? user.displayName : "Sign in"}
                </span>
              </Link>
            </div>
          </header>

          {/* Main Workspace Content */}
          <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Sticky Bottom Navigation (< 900px) */}
      <nav className="v2-mobile-bar" aria-label="Mobile navigation">
        <Link
          href="/workspace"
          prefetch={false}
          className={`flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 text-[11.5px] font-medium no-underline ${
            isPathActive(pathname, RAIL_ITEMS[0]!)
              ? "text-[#1D4ED8] font-semibold bg-[#EFF6FF]"
              : "text-[#475569]"
          }`}
        >
          <Sun className="h-5 w-5" strokeWidth={1.9} />
          <span>{t(languageCode, "navToday")}</span>
        </Link>
        <Link
          href="/cases"
          prefetch={false}
          className={`flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 text-[11.5px] font-medium no-underline ${
            isPathActive(pathname, RAIL_ITEMS[1]!)
              ? "text-[#059669] font-semibold bg-[#ECFDF5]"
              : "text-[#475569]"
          }`}
        >
          <CheckSquare className="h-5 w-5" strokeWidth={1.9} />
          <span>{t(languageCode, "navTasks")}</span>
        </Link>
        <Link
          href="/spaces"
          prefetch={false}
          className={`flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 text-[11.5px] font-medium no-underline ${
            isPathActive(pathname, RAIL_ITEMS[2]!)
              ? "text-[#7C3AED] font-semibold bg-[#F5F3FF]"
              : "text-[#475569]"
          }`}
        >
          <Users className="h-5 w-5" strokeWidth={1.9} />
          <span>{t(languageCode, "navSpaces")}</span>
        </Link>
        <button
          type="button"
          onClick={() => setMoreMenuOpen((prev) => !prev)}
          aria-expanded={moreMenuOpen}
          className="flex min-h-[48px] min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 text-[11.5px] font-medium text-[#475569]"
        >
          <Menu className="h-5 w-5" strokeWidth={1.9} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile "More" Sheet */}
      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/25 backdrop-blur-xs md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More sections"
        >
          <div className="w-full rounded-t-[20px] border-t border-white/80 bg-white/95 backdrop-blur-xl p-4 pb-8 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-[16px] font-semibold text-[#0F172A]">More</h2>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                aria-label="Close menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-2 flex flex-col gap-1">
              {RAIL_ITEMS.slice(3).map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={() => setMoreMenuOpen(false)}
                    className="flex min-h-[48px] items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-[#0F172A] hover:bg-[#F1F5F9] no-underline"
                  >
                    <Icon className={`h-5 w-5 ${item.accentClass}`} />
                    <span>{t(languageCode, item.labelKey)}</span>
                  </Link>
                );
              })}
              <Link
                href="/"
                prefetch={false}
                onClick={() => setMoreMenuOpen(false)}
                className="flex min-h-[48px] items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-[#475569] hover:bg-[#F1F5F9] no-underline"
              >
                <Home className="h-5 w-5" />
                <span>Home page</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Guest-to-Personal Import Preview Modal (Never silent!) */}
      {guestImportCandidate && guestImportCandidate.tasks.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-import-title"
        >
          <div className="v2-panel w-full max-w-[540px] p-6">
            <h2 id="guest-import-title" className="text-[20px] font-semibold text-[#0F172A]">
              Import guest tasks into Personal?
            </h2>
            <p className="mt-2 text-[14px] text-[#475569]">
              You have {guestImportCandidate.tasks.length} private guest task
              {guestImportCandidate.tasks.length === 1 ? "" : "s"} in this browser. Select which
              items to copy into your signed-in Personal space. Nothing is merged automatically.
            </p>

            <div className="mt-4 max-h-[240px] overflow-y-auto rounded-[12px] border border-[#E2E8F0] divide-y divide-[#E2E8F0] bg-white/90">
              {guestImportCandidate.tasks.map((task) => {
                const checked = selectedImportIds[task.id] !== false;
                return (
                  <label
                    key={task.id}
                    className="flex min-h-[52px] cursor-pointer items-center gap-3 px-3 py-2 text-[14px] text-[#0F172A]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedImportIds((prev) => ({
                          ...prev,
                          [task.id]: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span className="flex-1 truncate font-medium">{task.title}</span>
                    <span className="text-[12px] text-[#475569]">{task.skill}</span>
                  </label>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={dismissGuestImport}
                className="v2-btn-secondary"
              >
                Keep separate for now
              </button>
              <button
                type="button"
                disabled={importingGuest}
                onClick={handleConfirmGuestImport}
                className="v2-btn-primary"
              >
                {importingGuest ? "Importing..." : "Import selected to Personal"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
