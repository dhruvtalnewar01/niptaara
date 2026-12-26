"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, LogIn, Users } from "lucide-react";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { SpaceKindBadge } from "@/components/v2/TaskStatusBadge";
import type { SpaceKind } from "@/types/task";

interface InspectedInvite {
  status: "valid" | "expired" | "revoked" | "consumed" | "wrong_recipient" | "not_found";
  spaceName?: string;
  spaceKind?: SpaceKind;
  inviterName?: string;
  intendedName?: string;
  intendedEmail?: string;
  role?: string;
  expiresAtIso?: string;
}

export default function InviteAcceptPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = typeof params?.token === "string" ? params.token : "";
  const { hydrated, refreshAll } = useNiptaaraV2();

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<InspectedInvite | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [viewerEmail, setViewerEmail] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadInvite = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v2/invites/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setInvite({ status: "not_found" });
        return;
      }
      const data = (await res.json()) as {
        invite: InspectedInvite;
        authenticated: boolean;
        viewerEmail: string | null;
      };
      setInvite(data.invite);
      setAuthenticated(data.authenticated);
      setViewerEmail(data.viewerEmail);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (hydrated) {
      void loadInvite();
    }
  }, [hydrated, loadInvite]);

  const handleAccept = async () => {
    setAccepting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v2/invites/${encodeURIComponent(token)}`, {
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as {
        redirectPath?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok || !body?.redirectPath) {
        throw new Error(body?.error?.message ?? "Could not accept invitation.");
      }
      await refreshAll();
      router.push(body.redirectPath);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not accept invite.");
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col max-w-[560px]">
        {loading ? (
          <div className="v2-panel p-8 text-[14px] text-[#526071]">Checking invitation...</div>
        ) : !invite || invite.status === "not_found" ? (
          <div className="v2-panel p-8 space-y-3">
            <h1 className="v2-page-title">Invitation unavailable</h1>
            <p className="text-[14px] text-[#526071]">
              This invitation link is invalid or no longer active.
            </p>
            <Link href="/workspace" className="v2-btn-primary no-underline">
              Go to Today
            </Link>
          </div>
        ) : (
          <section className="v2-panel p-6 space-y-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#EEF3FF] text-[#1749C6]">
                <Users className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-[22px] font-semibold text-[#151C2B]">
                    Join {invite.spaceName || "Shared Space"}
                  </h1>
                  {invite.spaceKind && <SpaceKindBadge kind={invite.spaceKind} />}
                </div>
                <p className="text-[14px] text-[#526071]">
                  Invited by <strong>{invite.inviterName}</strong> for{" "}
                  <strong>{invite.intendedName}</strong> ({invite.intendedEmail}) as{" "}
                  <span className="capitalize">{invite.role}</span>.
                </p>
              </div>
            </div>

            {invite.status === "expired" && (
              <div role="alert" className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-4 text-[14px] text-[#B42318]">
                This 48-hour invitation has expired. Ask {invite.inviterName} for a new link.
              </div>
            )}

            {invite.status === "revoked" && (
              <div role="alert" className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-4 text-[14px] text-[#B42318]">
                This invitation was revoked by the Space owner.
              </div>
            )}

            {invite.status === "consumed" && (
              <div role="status" className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 text-[14px] text-[#526071]">
                This single-use invitation has already been accepted.
              </div>
            )}

            {invite.status === "wrong_recipient" && (
              <div role="alert" className="rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] p-4 text-[14px] text-[#855000] space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4" />
                  Signed in as {viewerEmail}
                </p>
                <p>
                  This link was issued specifically for <strong>{invite.intendedEmail}</strong>.
                  Sign in with that email address to accept it.
                </p>
                <Link
                  href={`/auth?returnTo=${encodeURIComponent(`/invite/${token}`)}`}
                  className="v2-btn-secondary no-underline"
                >
                  Switch account
                </Link>
              </div>
            )}

            {invite.status === "valid" && (
              <>
                {!authenticated ? (
                  <div className="space-y-3">
                    <p className="text-[14px] text-[#526071]">
                      Sign in or create an account with <strong>{invite.intendedEmail}</strong> to
                      accept this invitation. Only tasks explicitly shared into{" "}
                      <strong>{invite.spaceName}</strong> will be visible to you.
                    </p>
                    <Link
                      href={`/auth?returnTo=${encodeURIComponent(`/invite/${token}`)}`}
                      className="v2-btn-primary no-underline"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>Sign in as {invite.intendedEmail}</span>
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-[14px] text-[#526071]">
                      Signed in as <strong>{viewerEmail}</strong>. Accepting adds you to{" "}
                      <strong>{invite.spaceName}</strong> and lets you accept, counter-propose, or
                      complete shared tasks in this Space.
                    </p>
                    {errorMsg && (
                      <div
                        role="alert"
                        className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[13.5px] text-[#B42318]"
                      >
                        {errorMsg}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={accepting}
                      onClick={handleAccept}
                      className="v2-btn-primary"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{accepting ? "Joining Space..." : "Accept invitation"}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
