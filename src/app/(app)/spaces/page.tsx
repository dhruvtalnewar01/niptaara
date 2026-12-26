"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Lock, Plus, Users } from "lucide-react";
import type { SpaceKind } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { SpaceKindBadge } from "@/components/v2/TaskStatusBadge";

export default function SpacesIndexPage() {
  const { languageCode } = useNiptaaraLanguage();
  const { authenticated, spaces, tasks, refreshAll } = useNiptaaraV2();

  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<Exclude<SpaceKind, "personal">>("work");
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v2/spaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: newKind, name: newName.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(body?.error?.message ?? "Could not create space.");
      }
      setNewName("");
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create space.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div>
          <h1 className="v2-page-title">{t(languageCode, "navSpaces")}</h1>
          <p className="mt-1 text-[14px] text-[#526071]">
            Organize responsibilities across Personal, Family, Study, and Work spaces with clear
            privacy boundaries.
          </p>
        </div>

        {/* 4 Space Types Overview */}
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["Personal", "Always private to you. New voice/text captures start here.", "v2-accent-sapphire", "text-[#1D4ED8]"],
              ["Family", "Share household bills, appointments, and errands selectively.", "v2-accent-amber", "text-[#B45309]"],
              ["Study", "Coordinate group slides, notes, and assignment milestones.", "v2-accent-emerald", "text-[#059669]"],
              ["Work", "Delegate client follow-ups and meeting agendas with explicit handoffs.", "v2-accent-violet", "text-[#6D28D9]"],
            ] as const
          ).map(([title, desc, accent, color]) => (
            <div key={title} className={`v2-glass-card ${accent} p-4`}>
              <p className={`text-[15px] font-semibold ${color}`}>{title}</p>
              <p className="mt-1 text-[13px] text-[#475569]">{desc}</p>
            </div>
          ))}
        </div>

        {!authenticated ? (
          <section className="v2-panel p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#1749C6]" />
              <div className="space-y-1">
                <h2 className="text-[17px] font-semibold text-[#151C2B]">
                  Shared Spaces require an account
                </h2>
                <p className="text-[14px] text-[#526071]">
                  {t(languageCode, "emptySpacesGuest")}
                </p>
              </div>
            </div>
            <div>
              <Link href="/auth?returnTo=/spaces" className="v2-btn-primary no-underline">
                Sign in or create account
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Create Shared Space Form */}
            <section className="v2-panel p-5 space-y-3" aria-label="Create a shared space">
              <h2 className="v2-section-title">Create a shared Space</h2>
              <form
                onSubmit={handleCreateSpace}
                className="flex flex-wrap items-end gap-3"
              >
                <div className="flex-1 min-w-[200px]">
                  <label
                    htmlFor="create-space-name"
                    className="block text-[13px] font-semibold text-[#151C2B]"
                  >
                    Space name
                  </label>
                  <input
                    id="create-space-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Design Studio, Home Admin, Final Year Project"
                    className="v2-input mt-1 w-full"
                  />
                </div>
                <div>
                  <label
                    htmlFor="create-space-kind"
                    className="block text-[13px] font-semibold text-[#151C2B]"
                  >
                    Space type
                  </label>
                  <select
                    id="create-space-kind"
                    value={newKind}
                    onChange={(e) =>
                      setNewKind(e.target.value as Exclude<SpaceKind, "personal">)
                    }
                    className="v2-input mt-1"
                  >
                    <option value="work">Work</option>
                    <option value="family">Family</option>
                    <option value="study">Study</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="v2-btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  <span>{creating ? "Creating..." : "Create Space"}</span>
                </button>
              </form>
              {errorMsg && (
                <p role="alert" className="text-[13px] text-[#B42318]">
                  {errorMsg}
                </p>
              )}
            </section>

            {/* Existing Spaces List */}
            <section className="space-y-2.5" aria-label="Your spaces">
              <h2 className="v2-section-title">Your Spaces</h2>
              <div className="v2-panel overflow-hidden">
                {spaces.map((sp) => {
                  const count = tasks.filter(
                    (task) => !task.archived && task.spaceId === sp.id
                  ).length;
                  return (
                    <div key={sp.id} className="v2-row">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] text-[#1749C6]">
                          {sp.kind === "personal" ? (
                            <Lock className="h-4 w-4 text-[#526071]" />
                          ) : (
                            <Users className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[15.5px] font-semibold text-[#151C2B]">
                              {sp.name}
                            </span>
                            <SpaceKindBadge kind={sp.kind} />
                          </div>
                          <p className="text-[13px] text-[#526071]">
                            {count} active task{count === 1 ? "" : "s"}
                          </p>
                        </div>
                      </div>
                      <Link
                        href={`/spaces/${sp.id}`}
                        className="v2-btn-secondary no-underline"
                      >
                        <span>Open</span>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
