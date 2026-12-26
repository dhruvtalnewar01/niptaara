"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Copy,
  Lock,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { SpaceKind, SpaceRecord, TaskArtifact, TaskRecord } from "@/types/task";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";

export interface ShareTaskModalProps {
  task: TaskRecord;
  artifacts: TaskArtifact[];
  onClose: () => void;
  onShared: () => Promise<void>;
}

export function ShareTaskModal({
  task,
  artifacts,
  onClose,
  onShared,
}: ShareTaskModalProps) {
  const { authenticated, spaces, refreshAll } = useNiptaaraV2();

  const sharedSpaces = useMemo(
    () => spaces.filter((sp) => sp.kind !== "personal"),
    [spaces]
  );

  const [selectedSpaceId, setSelectedSpaceId] = useState<string>(
    sharedSpaces[0]?.id ?? "__create_new__"
  );
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceKind, setNewSpaceKind] = useState<Exclude<SpaceKind, "personal">>("work");
  const [assigneeName, setAssigneeName] = useState("");
  const [assigneeEmail, setAssigneeEmail] = useState("");
  const [includeDescription, setIncludeDescription] = useState(true);
  const [includeDueDate, setIncludeDueDate] = useState(Boolean(task.dueDate));
  const [selectedArtifactId, setSelectedArtifactId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const chosenSpace: SpaceRecord | null =
    sharedSpaces.find((s) => s.id === selectedSpaceId) ?? null;

  const audienceLabel = chosenSpace
    ? `${chosenSpace.name} (${chosenSpace.kind})`
    : `${newSpaceName || "New Space"} (${newSpaceKind})`;

  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let targetSpaceId = selectedSpaceId;
      if (targetSpaceId === "__create_new__" || !chosenSpace) {
        const createRes = await fetch("/api/v2/spaces", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: newSpaceKind,
            name: newSpaceName.trim() || "Shared Space",
          }),
        });
        if (!createRes.ok) {
          const err = (await createRes.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(err?.error?.message ?? "Could not create shared Space.");
        }
        const created = (await createRes.json()) as { space: SpaceRecord };
        targetSpaceId = created.space.id;
      }

      const includeFields: Array<"title" | "description" | "dueDate" | "selectedArtifact"> = [
        "title",
      ];
      if (includeDescription) includeFields.push("description");
      if (includeDueDate) includeFields.push("dueDate");
      if (selectedArtifactId) includeFields.push("selectedArtifact");

      const shareRes = await fetch(`/api/v2/tasks/${encodeURIComponent(task.id)}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSpaceId,
          assigneeEmail: assigneeEmail.trim(),
          assigneeName: assigneeName.trim(),
          includeFields,
          selectedArtifactId: selectedArtifactId || null,
          proposedDueDate: includeDueDate ? task.dueDate : null,
          createInviteIfMissing: true,
        }),
      });

      const body = (await shareRes.json().catch(() => null)) as {
        invitePath?: string | null;
        error?: { message?: string };
      } | null;

      if (!shareRes.ok) {
        throw new Error(body?.error?.message ?? "Could not share this task.");
      }

      await refreshAll();
      await onShared();

      if (body?.invitePath) {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        setCreatedInviteUrl(`${origin}${body.invitePath}`);
      } else {
        setCreatedInviteUrl("Shared directly with existing Space member.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Sharing failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-task-modal-title"
    >
      <div className="w-full max-w-[580px] max-h-[90vh] overflow-y-auto rounded-[16px] border border-[#E2E6EC] bg-[#FFFFFF] p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="share-task-modal-title" className="text-[20px] font-semibold text-[#151C2B]">
              Share only this task
            </h2>
            <p className="mt-1 text-[13.5px] text-[#526071]">
              Creates a sanitised copy in a shared Space. Your other Personal tasks and raw capture
              never leave Personal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-[#526071] hover:bg-[#F7F8FA]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!authenticated ? (
          <div className="rounded-[12px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-[#151C2B]">
              <Lock className="h-4 w-4 text-[#1749C6]" />
              <span>Sign in to share responsibilities in a Space</span>
            </div>
            <p className="text-[13.5px] text-[#526071]">
              Guest tasks stay strictly private on this device. Sign in to create Family, Study, or
              Work spaces and send a 48-hour single-use invite link.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="v2-btn-secondary">
                Stay private
              </button>
              <Link
                href={`/auth?returnTo=${encodeURIComponent(`/tasks/${task.id}`)}`}
                className="v2-btn-primary no-underline"
              >
                Sign in to share
              </Link>
            </div>
          </div>
        ) : createdInviteUrl ? (
          <div className="space-y-4">
            <div className="rounded-[12px] border border-[#B7E1CD] bg-[#EAF6F0] p-4 text-[14px] text-[#116344] space-y-2">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                Shared &ldquo;{task.title}&rdquo; to {audienceLabel}
              </p>
              <p className="text-[13px]">
                Only the selected fields were copied. Your raw capture and other Personal tasks
                remain private.
              </p>
            </div>

            {createdInviteUrl.startsWith("http") && (
              <div className="space-y-2">
                <label
                  htmlFor="share-invite-link"
                  className="block text-[13px] font-semibold text-[#151C2B]"
                >
                  48-hour single-use invite link for {assigneeName} ({assigneeEmail})
                </label>
                <div className="flex gap-2">
                  <input
                    id="share-invite-link"
                    readOnly
                    value={createdInviteUrl}
                    className="v2-input flex-1 font-mono text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(createdInviteUrl);
                      setCopiedLink(true);
                    }}
                    className="v2-btn-secondary"
                  >
                    <Copy className="h-4 w-4" />
                    <span>{copiedLink ? "Copied" : "Copy link"}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="v2-btn-primary">
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleShareSubmit} className="space-y-4">
            {/* Target Space */}
            <div className="space-y-2">
              <label htmlFor="share-space-select" className="block text-[13px] font-semibold text-[#151C2B]">
                Destination Space
              </label>
              <select
                id="share-space-select"
                value={selectedSpaceId}
                onChange={(e) => setSelectedSpaceId(e.target.value)}
                className="v2-input w-full"
              >
                {sharedSpaces.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name} ({sp.kind})
                  </option>
                ))}
                <option value="__create_new__">+ Create a new shared Space</option>
              </select>

              {selectedSpaceId === "__create_new__" && (
                <div className="grid gap-2.5 sm:grid-cols-2 rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-3">
                  <div>
                    <label htmlFor="new-space-name" className="block text-[12px] font-semibold text-[#526071]">
                      Space name
                    </label>
                    <input
                      id="new-space-name"
                      type="text"
                      required
                      placeholder="e.g. Design Studio, Home Admin"
                      value={newSpaceName}
                      onChange={(e) => setNewSpaceName(e.target.value)}
                      className="v2-input mt-1 w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-space-kind" className="block text-[12px] font-semibold text-[#526071]">
                      Space type
                    </label>
                    <select
                      id="new-space-kind"
                      value={newSpaceKind}
                      onChange={(e) =>
                        setNewSpaceKind(e.target.value as Exclude<SpaceKind, "personal">)
                      }
                      className="v2-input mt-1 w-full"
                    >
                      <option value="work">Work</option>
                      <option value="family">Family</option>
                      <option value="study">Study</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Assignee */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="share-assignee-name" className="block text-[13px] font-semibold text-[#151C2B]">
                  Person&apos;s name
                </label>
                <input
                  id="share-assignee-name"
                  type="text"
                  required
                  placeholder="Enter person's name"
                  value={assigneeName}
                  onChange={(e) => setAssigneeName(e.target.value)}
                  className="v2-input mt-1 w-full"
                />
              </div>
              <div>
                <label htmlFor="share-assignee-email" className="block text-[13px] font-semibold text-[#151C2B]">
                  Person&apos;s email
                </label>
                <input
                  id="share-assignee-email"
                  type="email"
                  required
                  placeholder="person@company.com"
                  value={assigneeEmail}
                  onChange={(e) => setAssigneeEmail(e.target.value)}
                  className="v2-input mt-1 w-full"
                />
              </div>
            </div>

            {/* Field-Level Sanitised Selection */}
            <fieldset className="space-y-2 rounded-[10px] border border-[#E2E6EC] p-3.5">
              <legend className="px-1 text-[13px] font-semibold text-[#151C2B]">
                Choose exact fields to share
              </legend>
              <label className="flex items-center gap-2 text-[13.5px] text-[#151C2B]">
                <input type="checkbox" checked disabled className="h-4 w-4 accent-[#1749C6]" />
                <span>Task title: &ldquo;{task.title}&rdquo;</span>
              </label>
              <label className="flex items-center gap-2 text-[13.5px] text-[#151C2B]">
                <input
                  type="checkbox"
                  checked={includeDescription}
                  onChange={(e) => setIncludeDescription(e.target.checked)}
                  className="h-4 w-4 accent-[#1749C6]"
                />
                <span>Sanitised task description</span>
              </label>
              {task.dueDate && (
                <label className="flex items-center gap-2 text-[13.5px] text-[#151C2B]">
                  <input
                    type="checkbox"
                    checked={includeDueDate}
                    onChange={(e) => setIncludeDueDate(e.target.checked)}
                    className="h-4 w-4 accent-[#1749C6]"
                  />
                  <span>Due date ({task.dueDate})</span>
                </label>
              )}
              {artifacts.length > 0 && (
                <div className="pt-1">
                  <label htmlFor="share-artifact" className="block text-[12.5px] font-medium text-[#526071]">
                    Optional draft to include
                  </label>
                  <select
                    id="share-artifact"
                    value={selectedArtifactId}
                    onChange={(e) => setSelectedArtifactId(e.target.value)}
                    className="v2-input mt-1 w-full text-[13.5px]"
                  >
                    <option value="">Do not include any draft</option>
                    {artifacts.map((art) => (
                      <option key={art.id} value={art.id}>
                        {art.title} (v{art.revision})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </fieldset>

            {/* Visible Audience & Privacy Boundary Preview */}
            <div className="rounded-[10px] border border-[#C9D8FB] bg-[#EEF3FF] p-3.5 text-[13px] text-[#151C2B] space-y-1">
              <p className="flex items-center gap-1.5 font-semibold text-[#1749C6]">
                <ShieldCheck className="h-4 w-4" />
                Audience: {audienceLabel} · {assigneeName} ({assigneeEmail})
              </p>
              <p className="text-[#526071]">
                <strong>Not shared:</strong> original multi-task voice/text capture, sibling
                Personal tasks, private events, and unchosen drafts.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[13px] text-[#B42318]"
              >
                {errorMsg}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="v2-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="v2-btn-primary">
                {submitting ? (
                  <span>Sharing...</span>
                ) : (
                  <>
                    <Share2 className="h-4 w-4" />
                    <span>Share selected fields</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
