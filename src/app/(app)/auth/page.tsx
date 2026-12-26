"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LogIn, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";

function getSafeReturnPath(raw: string | null): string {
  if (!raw) return "/workspace";
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("://")) {
    return raw;
  }
  return "/workspace";
}

function AuthPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = getSafeReturnPath(searchParams.get("returnTo"));
  const { languageCode } = useNiptaaraLanguage();
  const { authenticated, user, signInOrRegister, signOut } = useNiptaaraV2();

  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await signInOrRegister({
        action: mode,
        email: email.trim(),
        displayName:
          displayName.trim() ||
          email.split("@")[0]?.replace(/[^a-zA-Z0-9 ]/g, " ") ||
          "Member",
        password: password || "demo-session",
        locale: languageCode,
        outputLanguage: languageCode,
        timeZone: "Asia/Kolkata",
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Authentication failed.");
        return;
      }
      router.push(returnTo);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col max-w-[520px] space-y-6">
        <div>
          <h1 className="v2-page-title">
            {authenticated ? "Your account" : mode === "signin" ? "Sign in" : "Create account"}
          </h1>
          <p className="mt-1 text-[14px] text-[#526071]">
            Sign in to keep tasks across sessions and share individual tasks in Family, Study, or
            Work Spaces.
          </p>
        </div>

        {authenticated && user ? (
          <section className="v2-panel p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#EEF3FF] text-[18px] font-semibold text-[#1749C6]">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <p className="text-[16px] font-semibold text-[#151C2B]">{user.displayName}</p>
                <p className="text-[13.5px] text-[#526071]">{user.email}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link href={returnTo} className="v2-btn-primary no-underline">
                Continue to workspace
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                }}
                className="v2-btn-secondary"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </section>
        ) : (
          <section className="v2-panel p-6 space-y-5">
            <div className="flex gap-2 border-b border-[#E2E6EC] pb-3">
              <button
                type="button"
                onClick={() => setMode("signin")}
                className={`min-h-[40px] rounded-[8px] px-3.5 text-[14px] font-semibold ${
                  mode === "signin"
                    ? "bg-[#EEF3FF] text-[#1749C6]"
                    : "text-[#526071] hover:bg-[#F7F8FA]"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setMode("register")}
                className={`min-h-[40px] rounded-[8px] px-3.5 text-[14px] font-semibold ${
                  mode === "register"
                    ? "bg-[#EEF3FF] text-[#1749C6]"
                    : "text-[#526071] hover:bg-[#F7F8FA]"
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <div>
                  <label htmlFor="auth-name" className="block text-[13px] font-semibold text-[#151C2B]">
                    Your name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Aarav"
                    className="v2-input mt-1 w-full"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-[13px] font-semibold text-[#151C2B]">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="v2-input mt-1 w-full"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-[13px] font-semibold text-[#151C2B]">
                  Passphrase
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter a passphrase"
                  className="v2-input mt-1 w-full"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[13.5px] text-[#B42318]"
                >
                  {errorMsg}
                </div>
              )}

              <button type="submit" disabled={submitting} className="v2-btn-primary w-full">
                {mode === "signin" ? (
                  <>
                    <LogIn className="h-4 w-4" />
                    <span>{submitting ? "Signing in..." : "Sign in"}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" />
                    <span>{submitting ? "Creating account..." : "Create account"}</span>
                  </>
                )}
              </button>
            </form>

            <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-3.5 text-[13px] text-[#526071] flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#116344]" />
              <span>
                Signed-in sessions use an HttpOnly cookie. If you created private guest tasks
                earlier, Niptaara will ask which items to import into Personal — nothing merges
                silently.
              </span>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="v2-workspace-body">
          <div className="v2-main-col">
            <div className="v2-panel p-8 text-[14px] text-[#526071]">Loading account...</div>
          </div>
        </div>
      }
    >
      <AuthPageInner />
    </Suspense>
  );
}
