"use client";

import React from "react";
import type { IndicLangCode } from "@/types/case";
import type { OperatingMode, SpaceKind, TaskSkill, TaskState } from "@/types/task";
import { t } from "@/lib/i18n/messages";

export function getStateBadgeClass(state: TaskState): string {
  switch (state) {
    case "completed":
    case "performed":
      return "v2-badge v2-badge-success";
    case "waiting":
    case "needs_input":
    case "uncertain":
    case "action_pending":
      return "v2-badge v2-badge-waiting";
    case "failed":
    case "cancelled":
      return "v2-badge v2-badge-error";
    case "review":
    case "working":
    case "planning":
      return "v2-badge v2-badge-action";
    default:
      return "v2-badge v2-badge-neutral";
  }
}

export function TaskStateBadge({
  state,
  locale = "en-IN",
}: {
  state: TaskState;
  locale?: IndicLangCode;
}) {
  return <span className={getStateBadgeClass(state)}>{t(locale, state)}</span>;
}

export function OperatingModeLabel({
  mode,
  locale = "en-IN",
}: {
  mode: OperatingMode;
  locale?: IndicLangCode;
}) {
  const key =
    mode === "do_for_me"
      ? "modeDoForMe"
      : mode === "do_with_me"
        ? "modeDoWithMe"
        : "modeHelpStart";
  return (
    <span className="v2-badge v2-badge-neutral font-medium">
      {t(locale, key)}
    </span>
  );
}

export function SpaceKindBadge({ kind }: { kind: SpaceKind }) {
  const label =
    kind === "personal"
      ? "Personal"
      : kind === "family"
        ? "Family"
        : kind === "study"
          ? "Study"
          : "Work";
  return (
    <span className="v2-badge v2-badge-neutral capitalize">
      {label}
    </span>
  );
}

export function SkillBadge({ skill }: { skill: TaskSkill }) {
  const labels: Record<TaskSkill, string> = {
    quote: "Quotation",
    study_start: "Guided start",
    bill_dispute: "Bill check",
    rehearsal: "Rehearsal",
    general: "Action plan",
    checklist: "Quick item",
  };
  return <span className="v2-badge v2-badge-neutral">{labels[skill]}</span>;
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const monthIdx = Number(m) - 1;
  return `${Number(d)} ${months[monthIdx] ?? m} ${y}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
