"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  HardDrive,
  LogOut,
  Trash2,
} from "lucide-react";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { LOCALE_REVIEW_STATUS, t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";

export default function SettingsPage() {
  const { languageCode, setLanguageCode } = useNiptaaraLanguage();
  const {
    authenticated,
    user,
    devicePersistence,
    toggleDevicePersistence,
    capabilities,
    tasks,
    artifacts,
    reminders,
    events,
    refreshAll,
    signOut,
    clearGuestData,
  } = useNiptaaraV2();

  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [outputLanguage, setOutputLanguage] = useState<IndicLangCode>(
    user?.outputLanguage ?? languageCode
  );
  const [timeZone, setTimeZone] = useState(user?.timeZone ?? "Asia/Kolkata");
  const [quietStart, setQuietStart] = useState(user?.quietHoursStart ?? "");
  const [quietEnd, setQuietEnd] = useState(user?.quietHoursEnd ?? "");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      setStatusMsg("Interface language updated for this browser.");
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/v2/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim() || user?.displayName,
          locale: languageCode,
          outputLanguage,
          timeZone,
          quietHoursStart: quietStart || null,
          quietHoursEnd: quietEnd || null,
        }),
      });
      if (res.ok) {
        await refreshAll();
        setStatusMsg("Preferences saved.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = async () => {
    let payload: unknown = {
      exportedAtIso: new Date().toISOString(),
      mode: "guest_local",
      tasks,
      artifacts,
      reminders,
      events,
    };
    if (authenticated) {
      const res = await fetch("/api/v2/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export" }),
      });
      if (res.ok) {
        payload = await res.json();
      }
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `niptaara-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Exported workspace JSON.");
  };

  const handleDeleteData = async () => {
    if (authenticated) {
      const res = await fetch("/api/v2/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmDelete: true }),
      });
      if (res.ok) {
        setConfirmDeleteOpen(false);
        await refreshAll();
        setStatusMsg("Account and associated Personal data deleted.");
      }
      return;
    }
    await clearGuestData();
    setConfirmDeleteOpen(false);
    setStatusMsg("Cleared all guest tasks and drafts from this browser.");
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div>
          <h1 className="v2-page-title">{t(languageCode, "navSettings")}</h1>
          <p className="mt-1 text-[14px] text-[#526071]">
            Manage language, quiet hours, local privacy storage, Sarvam connections, and data
            export.
          </p>
        </div>

        {statusMsg && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[10px] border border-[#B7E1CD] bg-[#EAF6F0] px-4 py-3 text-[13.5px] text-[#116344]"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Account & Storage Mode */}
        <section className="v2-panel p-5 space-y-4" aria-label="Account and local storage">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="v2-section-title">Account &amp; privacy</h2>
              <p className="text-[13.5px] text-[#526071]">
                {authenticated && user
                  ? `Signed in as ${user.displayName} (${user.email})`
                  : "Using private guest mode on this device."}
              </p>
            </div>
            {authenticated ? (
              <button type="button" onClick={() => void signOut()} className="v2-btn-secondary">
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            ) : (
              <Link href="/auth?returnTo=/settings" className="v2-btn-primary no-underline">
                Sign in or create account
              </Link>
            )}
          </div>

          {!authenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4">
              <div className="flex items-start gap-2.5">
                <HardDrive className="mt-0.5 h-4 w-4 text-[#1749C6]" />
                <div>
                  <p className="text-[14px] font-semibold text-[#151C2B]">
                    Keep guest tasks on this device
                  </p>
                  <p className="text-[13px] text-[#526071]">
                    Off by default (ephemeral memory). Turn on to persist private guest tasks in
                    this browser&apos;s IndexedDB.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void toggleDevicePersistence(!devicePersistence)}
                className="v2-btn-secondary"
              >
                {devicePersistence ? "Turn off device storage" : "Enable device storage"}
              </button>
            </div>
          )}
        </section>

        {/* Language & Quiet Hours Preferences */}
        <section className="v2-panel p-5 space-y-4" aria-label="Language and schedule preferences">
          <h2 className="v2-section-title">Language &amp; quiet hours</h2>
          <form onSubmit={handleSavePreferences} className="grid gap-4 sm:grid-cols-2">
            {authenticated && (
              <div>
                <label htmlFor="pref-name" className="block text-[13px] font-semibold text-[#151C2B]">
                  Display name
                </label>
                <input
                  id="pref-name"
                  type="text"
                  value={displayName || user?.displayName || ""}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="v2-input mt-1 w-full"
                />
              </div>
            )}

            <div>
              <label htmlFor="pref-ui-lang" className="block text-[13px] font-semibold text-[#151C2B]">
                Interface language
              </label>
              <select
                id="pref-ui-lang"
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value as IndicLangCode)}
                className="v2-input mt-1 w-full"
              >
                {INDIC_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} · {l.englishName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-out-lang" className="block text-[13px] font-semibold text-[#151C2B]">
                Default output / audio language
              </label>
              <select
                id="pref-out-lang"
                value={outputLanguage}
                onChange={(e) => setOutputLanguage(e.target.value as IndicLangCode)}
                className="v2-input mt-1 w-full"
              >
                {INDIC_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} · {l.englishName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-tz" className="block text-[13px] font-semibold text-[#151C2B]">
                Time zone
              </label>
              <input
                id="pref-tz"
                type="text"
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="v2-input mt-1 w-full"
              />
            </div>

            <div>
              <label htmlFor="pref-q-start" className="block text-[13px] font-semibold text-[#151C2B]">
                Quiet hours start
              </label>
              <input
                id="pref-q-start"
                type="time"
                value={quietStart}
                onChange={(e) => setQuietStart(e.target.value)}
                className="v2-input mt-1 w-full"
              />
            </div>

            <div>
              <label htmlFor="pref-q-end" className="block text-[13px] font-semibold text-[#151C2B]">
                Quiet hours end
              </label>
              <input
                id="pref-q-end"
                type="time"
                value={quietEnd}
                onChange={(e) => setQuietEnd(e.target.value)}
                className="v2-input mt-1 w-full"
              />
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <button type="submit" disabled={saving} className="v2-btn-primary">
                {saving ? "Saving..." : "Save preferences"}
              </button>
            </div>
          </form>
        </section>

        {/* 11-Locale Review Transparency Table */}
        <section className="v2-panel p-5 space-y-3" aria-label="Language review coverage">
          <h2 className="v2-section-title">Indian language coverage (10 Indian languages + English)</h2>
          <div className="overflow-x-auto rounded-[10px] border border-[#E2E6EC]">
            <table className="w-full border-collapse text-[13.5px]">
              <thead className="bg-[#F7F8FA] text-left text-[12px] text-[#526071]">
                <tr>
                  <th className="px-3 py-2">Language</th>
                  <th className="px-3 py-2">Script</th>
                  <th className="px-3 py-2">Audio</th>
                  <th className="px-3 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {INDIC_LANGUAGES.map((lang) => {
                  const meta = LOCALE_REVIEW_STATUS[lang.code];
                  return (
                    <tr key={lang.code}>
                      <td className="px-3 py-2 font-medium text-[#151C2B]">
                        {lang.nativeName} ({lang.englishName})
                      </td>
                      <td className="px-3 py-2 text-[#116344]">
                        {meta?.scriptVerified ? "Verified" : "Draft"}
                      </td>
                      <td className="px-3 py-2 text-[#116344]">
                        {meta?.audioVerified ? "Bulbul v4" : "Pending"}
                      </td>
                      <td className="px-3 py-2 text-[#526071]">{meta?.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Sarvam Capabilities Summary */}
        {capabilities && (
          <section className="v2-panel p-5 space-y-3" aria-label="Connected Sarvam capabilities">
            <div className="flex items-center justify-between">
              <h2 className="v2-section-title">Sarvam AI connections</h2>
              <Link
                href="/evals"
                className="text-[13px] font-semibold text-[#1749C6] hover:underline"
              >
                Full evidence ledger
              </Link>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 text-[13px]">
              {capabilities.integrations.map((entry) => (
                <div
                  key={entry.id}
                  className="v2-glass-card flex items-center justify-between px-3.5 py-2.5"
                >
                  <span className="font-medium text-[#0F172A]">
                    {entry.id} · {entry.name}
                  </span>
                  <span
                    className={`v2-badge ${
                      entry.status === "live_verified"
                        ? "v2-badge-success"
                        : "v2-badge-neutral"
                    }`}
                  >
                    {entry.status === "live_verified"
                      ? "Live verified"
                      : entry.status.replace(/_/g, " ")}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Export & Delete Data */}
        <section className="v2-panel p-5 space-y-3" aria-label="Data export and deletion">
          <h2 className="v2-section-title">Your data</h2>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={handleExportJson} className="v2-btn-secondary">
              <Download className="h-4 w-4" />
              <span>Export workspace JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="v2-btn-danger"
            >
              <Trash2 className="h-4 w-4" />
              <span>{authenticated ? "Delete account & data" : "Clear browser guest data"}</span>
            </button>
          </div>

          {confirmDeleteOpen && (
            <div className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-4 space-y-3 text-[13.5px] text-[#B42318]">
              <p className="font-semibold">
                {authenticated
                  ? "Permanently delete your account and Personal tasks?"
                  : "Clear all private guest tasks, drafts, and reminders from this browser?"}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="v2-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteData}
                  className="v2-btn-danger"
                >
                  Yes, permanently delete
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
