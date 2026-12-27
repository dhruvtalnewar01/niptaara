"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { approvedQuote } from "@/lib/tasks/quote-engine";
import { Copy, Download, ExternalLink, FileText, Trash2 } from "lucide-react";
import type { TaskArtifact } from "@/types/task";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { formatTimestamp } from "@/components/v2/TaskStatusBadge";

export default function LibraryPage() {
  const { languageCode } = useNiptaaraLanguage();
  const { artifacts, tasks, authenticated, deleteArtifact } = useNiptaaraV2();
  const [serverArtifacts, setServerArtifacts] = useState<TaskArtifact[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Lazy-load artifacts only when an authenticated user visits /library (zero lag on other tabs)
  useEffect(() => {
    setServerArtifacts([]);
    if (!authenticated || tasks.length === 0) return;
    let cancelled = false;
    void Promise.all(
      tasks.slice(0, 15).map(async (item) => {
        try {
          const res = await fetch(`/api/v2/tasks/${encodeURIComponent(item.id)}`, {
            cache: "no-store",
          });
          if (!res.ok) return [] as TaskArtifact[];
          const body = (await res.json()) as { artifacts?: TaskArtifact[] };
          return Array.isArray(body.artifacts) ? body.artifacts : [];
        } catch {
          return [] as TaskArtifact[];
        }
      })
    ).then((batches) => {
      if (!cancelled) {
        setServerArtifacts(batches.flat());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authenticated, tasks]);

  const displayedArtifacts = authenticated
    ? serverArtifacts.length > 0
      ? serverArtifacts
      : artifacts
    : artifacts;

  const taskMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of tasks) map.set(item.id, item.title);
    return map;
  }, [tasks]);

  const handleDownload = (artifact: TaskArtifact) => {
    const isHtml = Boolean(artifact.contentHtml);
    const content = isHtml ? artifact.contentHtml! : artifact.contentMarkdown;
    const ext = isHtml ? "html" : "md";
    const mime = isHtml ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8";
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v${artifact.revision}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="v2-workspace-body">
      <div className="v2-main-col space-y-6">
        <div>
          <h1 className="v2-page-title">{t(languageCode, "navLibrary")}</h1>
          <p className="mt-1 text-[14px] text-[#526071]">
            Versioned quotations, outlines, dispute drafts, and rehearsal scripts with review
            status.
          </p>
        </div>

        {displayedArtifacts.length === 0 ? (
          <div className="v2-panel p-8 text-center space-y-3">
            <FileText className="mx-auto h-7 w-7 text-[#0D9488]" />
            <p className="text-[15.5px] font-semibold text-[#0F172A]">
              {t(languageCode, "emptyLibrary")}
            </p>
            <p className="text-[13.5px] text-[#475569]">
              When you prepare a quotation, outline, complaint draft, or practice script, every
              version is saved here.
            </p>
            <div className="pt-1">
              <Link href="/workspace" className="v2-btn-primary no-underline">
                Start a task
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {displayedArtifacts.map((art) => {
              const blocked = art.kind === "quote_document" && !approvedQuote(tasks.find(t => t.id === art.taskId), art);
              const expanded = expandedId === art.id;
              const statusClass =
                art.reviewStatus === "accepted"
                  ? "v2-badge v2-badge-success"
                  : art.reviewStatus === "stale"
                    ? "v2-badge v2-badge-waiting"
                    : "v2-badge v2-badge-neutral";
              return (
                <article key={art.id} className="v2-panel p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[16px] font-semibold text-[#151C2B]">
                          {art.title}
                        </h2>
                        <span className="v2-badge v2-badge-neutral">v{art.revision}</span>
                        <span className={`${statusClass} capitalize`}>{art.reviewStatus}</span>
                      </div>
                      <p className="mt-1 text-[13px] text-[#526071]">
                        Task:{" "}
                        <Link
                          href={`/tasks/${art.taskId}`}
                          className="font-medium text-[#1749C6] hover:underline"
                        >
                          {taskMap.get(art.taskId) ?? art.taskId}
                        </Link>
                        {" · "}
                        {formatTimestamp(art.createdAtIso)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : art.id)}
                        className="v2-btn-secondary"
                      >
                        {expanded ? "Hide preview" : "Preview"}
                      </button>
                      <button
                        type="button"
                        disabled={blocked}
                        onClick={async () => {
                          if (blocked) return;
                          await navigator.clipboard.writeText(art.contentMarkdown);
                          setCopiedId(art.id);
                        }}
                        className="v2-btn-secondary"
                      >
                        <Copy className="h-4 w-4" />
                        <span>{copiedId === art.id ? "Copied" : "Copy"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={blocked} onClick={() => !blocked && handleDownload(art)}
                        className="v2-btn-secondary"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download</span>
                      </button>
                      <Link
                        href={`/tasks/${art.taskId}`}
                        aria-label="Open source task"
                        className="v2-btn-secondary no-underline"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </Link>
                      {!authenticated && (
                        <button
                          type="button"
                          onClick={() => void deleteArtifact(art.id)}
                          aria-label="Delete draft"
                          className="v2-btn-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && (
                    <pre className="max-h-[340px] overflow-auto rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-[#151C2B]">
                      {art.contentMarkdown}
                    </pre>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
