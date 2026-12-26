"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Link2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type {
  SpaceInvitation,
  SpaceMembership,
  SpaceRecord,
  SpaceRole,
  TaskAssignment,
  TaskRecord,
} from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import {
  formatShortDate,
  SpaceKindBadge,
  TaskStateBadge,
} from "@/components/v2/TaskStatusBadge";

interface SpaceDetailPayload {
  space: SpaceRecord;
  role: SpaceRole;
  members: SpaceMembership[];
  invitations: SpaceInvitation[];
  assignments: TaskAssignment[];
  tasks: TaskRecord[];
}

export default function SpaceDetailPage() {
  const params = useParams<{ id: string }>();
  const spaceId = typeof params?.id === "string" ? params.id : "";
  const { languageCode } = useNiptaaraLanguage();
  const { hydrated, user } = useNiptaaraV2();

  const [detail, setDetail] = useState<SpaceDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [inviting, setInviting] = useState(false);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadSpace = useCallback(async () => {
    if (!spaceId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v2/spaces/${encodeURIComponent(spaceId)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setDetail(null);
        setUnavailable(true);
        return;
      }
      const data = (await res.json()) as SpaceDetailPayload;
      setDetail(data);
      setUnavailable(false);
    } finally {
      setLoading(false);
    }
  }, [spaceId]);

  useEffect(() => {
    if (hydrated) {
      void loadSpace();
    }
  }, [hydrated, loadSpace]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim()) return;
    setInviting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/v2/spaces/${encodeURIComponent(spaceId)}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intendedName: inviteName.trim(),
          intendedEmail: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        invitePath?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok || !body?.invitePath) {
        throw new Error(body?.error?.message ?? "Could not create invite.");
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setLatestInviteUrl(`${origin}${body.invitePath}`);
      setInviteName("");
      setInviteEmail("");
      setStatusMsg("Created 48-hour single-use invite link.");
      await loadSpace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invite failed.");
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (memberUserId: string, displayName: string) => {
    setErrorMsg(null);
    const res = await fetch(
      `/api/v2/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setErrorMsg(err?.error?.message ?? "Could not remove member.");
      return;
    }
    setStatusMsg(`Removed ${displayName} and revoked pending access to this Space.`);
    await loadSpace();
  };

  if (loading) {
    return (
      <div className="v2-workspace-body">
        <div className="v2-main-col">
          <div className="v2-panel p-8 text-[14px] text-[#526071]">Loading space...</div>
        </div>
      </div>
    );
  }

  if (unavailable || !detail) {
    return (
      <div className="v2-workspace-body">
        <div className="v2-main-col">
          <div className="v2-panel p-8 space-y-3" data-testid="space-not-found">
            <h1 className="v2-page-title">Space unavailable</h1>
            <p className="text-[14.5px] text-[#526071]">
              This space does not exist or is not accessible with your current account.
            </p>
            <Link href="/spaces" className="v2-btn-primary no-underline">
              Back to Spaces
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isOwner = detail.role === "owner";

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <Link
          href="/spaces"
          className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#526071] hover:text-[#151C2B] no-underline"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Spaces</span>
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h1 className="v2-page-title">{detail.space.name}</h1>
              <SpaceKindBadge kind={detail.space.kind} />
            </div>
            <p className="text-[14px] text-[#526071]">
              Your role: <strong className="capitalize text-[#151C2B]">{detail.role}</strong> ·{" "}
              {detail.members.length} member{detail.members.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-[13.5px] text-[#B42318]"
          >
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div
            role="status"
            className="rounded-[10px] border border-[#B7E1CD] bg-[#EAF6F0] px-4 py-3 text-[13.5px] text-[#116344]"
          >
            {statusMsg}
          </div>
        )}

        {/* Shared Tasks in this Space */}
        <section className="space-y-2.5" aria-label="Tasks in this space">
          <h2 className="v2-section-title">Tasks in {detail.space.name}</h2>
          {detail.tasks.length === 0 ? (
            <div className="v2-panel p-6 text-[14px] text-[#526071]">
              No tasks in this space yet. Open any Personal task and click &ldquo;Share task&rdquo;
              to copy only the fields you choose here.
            </div>
          ) : (
            <div className="v2-panel overflow-hidden">
              {detail.tasks.map((task) => (
                <div key={task.id} className="v2-row">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/tasks/${task.id}`}
                      className="truncate text-[15.5px] font-semibold text-[#151C2B] hover:text-[#1749C6] no-underline"
                    >
                      {task.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#526071]">
                      <TaskStateBadge state={task.state} locale={languageCode} />
                      <span>Owner: {task.ownerLabel}</span>
                      {task.dueDate && <span>Due {formatShortDate(task.dueDate)}</span>}
                    </div>
                  </div>
                  <Link
                    href={`/tasks/${task.id}`}
                    className="v2-btn-secondary no-underline"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Members Roster */}
        <section className="space-y-2.5" aria-label="Space members">
          <h2 className="v2-section-title">Members</h2>
          <div className="v2-panel overflow-hidden">
            {detail.members.map((member) => (
              <div key={member.id} className="v2-row">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[#151C2B]">
                    {member.displayName}
                    {member.userId === user?.id ? " (You)" : ""}
                  </p>
                  <p className="text-[13px] text-[#526071]">
                    {member.email} · <span className="capitalize">{member.role}</span>
                  </p>
                </div>
                {isOwner && member.role !== "owner" && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleRemoveMember(member.userId, member.displayName)
                    }
                    className="v2-btn-danger"
                  >
                    <UserMinus className="h-4 w-4" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Invite Form (Owner only, non-personal spaces) */}
        {isOwner && detail.space.kind !== "personal" && (
          <section className="v2-panel p-5 space-y-4" aria-label="Invite someone to this space">
            <h2 className="v2-section-title">Invite a member (48-hour single-use link)</h2>
            <form onSubmit={handleCreateInvite} className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="invite-name" className="block text-[13px] font-semibold text-[#151C2B]">
                  Name
                </label>
                <input
                  id="invite-name"
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Riya"
                  className="v2-input mt-1 w-full"
                />
              </div>
              <div>
                <label htmlFor="invite-email" className="block text-[13px] font-semibold text-[#151C2B]">
                  Email
                </label>
                <input
                  id="invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="riya@example.com"
                  className="v2-input mt-1 w-full"
                />
              </div>
              <div>
                <label htmlFor="invite-role" className="block text-[13px] font-semibold text-[#151C2B]">
                  Role
                </label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                  className="v2-input mt-1 w-full"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button type="submit" disabled={inviting} className="v2-btn-primary">
                  <UserPlus className="h-4 w-4" />
                  <span>{inviting ? "Generating..." : "Create invite link"}</span>
                </button>
              </div>
            </form>

            {latestInviteUrl && (
              <div className="rounded-[10px] border border-[#C9D8FB] bg-[#EEF3FF] p-3.5 space-y-2">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#1749C6]">
                  <Link2 className="h-4 w-4" />
                  Share this link directly with the recipient:
                </p>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={latestInviteUrl}
                    className="v2-input flex-1 font-mono text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(latestInviteUrl)}
                    className="v2-btn-secondary"
                  >
                    <Copy className="h-4 w-4" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            )}

            {detail.invitations.length > 0 && (
              <div className="pt-2 border-t border-[#E2E6EC] space-y-2">
                <p className="text-[13px] font-semibold text-[#526071]">Recent invitations</p>
                {detail.invitations.map((inv) => {
                  const state = inv.revokedAtIso
                    ? "Revoked"
                    : inv.consumedAtIso
                      ? "Accepted"
                      : new Date(inv.expiresAtIso).getTime() < Date.now()
                        ? "Expired"
                        : "Pending";
                  return (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#E2E6EC] px-3 py-2 text-[13px]"
                    >
                      <span>
                        <strong>{inv.intendedName}</strong> ({inv.intendedEmail}) · {inv.role}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="v2-badge v2-badge-neutral">{state}</span>
                        {state === "Pending" && (
                          <Link
                            href={`/invite/${inv.token}`}
                            className="text-[12.5px] font-semibold text-[#1749C6] hover:underline"
                          >
                            Open link
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
