import { reminderInstant } from "@/lib/tasks/reminder-time";
import type { ExecutionPacket, ExtractedDoc } from "@/types/case";

const MAX_MAILTO_LENGTH = 1800;
const EMAIL_REGEX = /^[^\s<>@,;:"'\\]+@[^\s<>@,;:"'\\]+\.[^\s<>@,;:"'\\]+$/;
const INLINE_EMAIL_SCAN_REGEX =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SYNTHETIC_OR_RESERVED_DOMAIN_REGEX =
  /(?:^|\.)(?:example\.(?:com|in|org|net)|example|invalid|test|localhost|niptaara\.local)$/i;

export function isVerifiedExternalEmail(email: string): boolean {
  const cleaned = sanitizeHeaderValue(email).toLowerCase();
  if (!EMAIL_REGEX.test(cleaned)) return false;
  const domain = cleaned.split("@")[1] ?? "";
  if (!domain || SYNTHETIC_OR_RESERVED_DOMAIN_REGEX.test(domain)) return false;
  return true;
}

function sanitizeHeaderValue(raw: string): string {
  return raw
    .replace(/[\r\n\0]+/g, " ")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCrlf(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, "\r\n");
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === "function") {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

function encodeRfc2047IfNeeded(value: string): string {
  const sanitized = sanitizeHeaderValue(value);
  if (/^[\x20-\x7E]*$/.test(sanitized)) {
    return sanitized;
  }
  return `=?UTF-8?B?${utf8ToBase64(sanitized)}?=`;
}

function resolveRecipientEmails(
  packet: ExecutionPacket,
  doc: ExtractedDoc | null
): string[] {
  const valid = new Set<string>();

  if (doc?.escalationEmails) {
    for (const candidate of doc.escalationEmails) {
      const cleaned = sanitizeHeaderValue(candidate);
      if (isVerifiedExternalEmail(cleaned)) {
        valid.add(cleaned);
      }
    }
  }

  if (valid.size === 0 && packet.recipientGuidance) {
    const matches = packet.recipientGuidance.match(INLINE_EMAIL_SCAN_REGEX) ?? [];
    for (const m of matches) {
      const cleaned = sanitizeHeaderValue(m);
      if (isVerifiedExternalEmail(cleaned)) {
        valid.add(cleaned);
      }
    }
  }

  return Array.from(valid);
}

function formatUtcRfc5322Date(date: Date): string {
  return date.toUTCString();
}

function formatIcsUtcStamp(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const maxOctets = 75;
  if (encoder.encode(line).length <= maxOctets) {
    return line;
  }

  const parts: string[] = [];
  let current = "";
  let currentOctets = 0;

  for (const char of line) {
    const charOctets = encoder.encode(char).length;
    const limit = parts.length === 0 ? maxOctets : maxOctets - 1;
    if (currentOctets + charOctets > limit && current.length > 0) {
      parts.push(current);
      current = char;
      currentOctets = charOctets;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }
  if (current.length > 0) {
    parts.push(current);
  }

  return parts.join("\r\n ");
}

/**
 * Generates an RFC 5322 compliant .eml email draft using CRLF line endings
 * and sanitized headers.
 */
export function buildEmlContent(
  packet: ExecutionPacket,
  doc: ExtractedDoc | null
): string {
  const recipients = resolveRecipientEmails(packet, doc);
  const toHeader =
    recipients.length > 0 ? recipients.join(", ") : "undisclosed-recipients:;";
  const subjectHeader = encodeRfc2047IfNeeded(
    packet.emailSubject || "Formal Grievance & Billing Dispute Notice"
  );

  const normalizedBody = normalizeCrlf(packet.emailBody || "").trimEnd();
  const guidanceNote = packet.recipientGuidance
    ? `Recipient Guidance: ${sanitizeHeaderValue(packet.recipientGuidance)}`
    : "";

  const headers = [
    "MIME-Version: 1.0",
    `Date: ${formatUtcRfc5322Date(new Date())}`,
    "From: Niptaara User <user@niptaara.local>",
    `To: ${toHeader}`,
    `Subject: ${subjectHeader}`,
    "X-Unsent: 1",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
  ];

  const bodyLines = guidanceNote
    ? `${normalizedBody}\r\n\r\n---\r\n${guidanceNote}\r\n`
    : `${normalizedBody}\r\n`;

  return `${headers.join("\r\n")}\r\n\r\n${bodyLines}`;
}

export interface IcsBuildOptions {
  /** Stored local follow-up date in YYYY-MM-DD (prevents drift across IST midnight re-exports). */
  followUpDateIso?: string | null;
  /** Stable identifier seed (task ID or case ID) so re-exports keep an identical UID. */
  stableUidSeed?: string | null;
  /** Explicit DTSTAMP override for deterministic testing. */
  nowOverride?: Date;
}

function addDaysToIsoDate(baseIso: string, addDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIso.trim());
  const dt = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays))
    : new Date(Date.now() + addDays * 86_400_000);
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

export function getIstLocalDateIso(now: Date = new Date()): string {
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  const ist = new Date(istMs);
  const y = String(ist.getUTCFullYear()).padStart(4, "0");
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Generates an RFC 5545 compliant .ics calendar reminder with CRLF line
 * endings, stable UID, and stored local date (10:00 AM IST = 04:30 UTC).
 */
export function buildIcsContent(
  packet: ExecutionPacket,
  doc: ExtractedDoc | null,
  options: IcsBuildOptions = {}
): string {
  const now = options.nowOverride ?? new Date();
  const positiveOffsets = packet.escalationSchedule
    .map((item) => item.dayOffset)
    .filter((offset) => Number.isFinite(offset) && offset > 0)
    .sort((a, b) => a - b);

  const rawFollowUpDays =
    packet.icsMeta?.followUpDays ?? positiveOffsets[0] ?? 7;
  const followUpDays =
    Number.isFinite(rawFollowUpDays) && rawFollowUpDays > 0
      ? Math.round(rawFollowUpDays)
      : 7;

  const targetDateIso =
    options.followUpDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.followUpDateIso.trim())
      ? options.followUpDateIso.trim()
      : addDaysToIsoDate(getIstLocalDateIso(now), followUpDays);

  const [, yrStr, moStr, dayStr] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDateIso)!;
  // Schedule reminder at 10:00 AM IST (04:30 UTC) on the explicit local date
  const startDate = new Date(
    Date.UTC(Number(yrStr), Number(moStr) - 1, Number(dayStr), 4, 30, 0)
  );
  const endDate = new Date(startDate.getTime() + 30 * 60 * 1000);

  const provider = sanitizeHeaderValue(doc?.providerName || "Service Provider");
  const refNo = sanitizeHeaderValue(doc?.invoiceOrRefNo || "DISPUTE");
  const safeUidRef = refNo.replace(/[^A-Za-z0-9-]/g, "") || "CASE";
  const safeSeed = (options.stableUidSeed || safeUidRef)
    .replace(/[^A-Za-z0-9-]/g, "")
    .slice(0, 64) || "CASE";
  const uid = `niptaara-${safeSeed}-${targetDateIso}@niptaara.local`;

  const summary =
    packet.icsMeta?.summary?.trim() ||
    `Statutory Escalation Follow-up: ${provider} (${refNo})`;

  const scheduleNotes = packet.escalationSchedule
    .map((s) => `Day ${s.dayOffset} [${s.authority}]: ${s.action}`)
    .join("\n");

  const description =
    packet.icsMeta?.description?.trim() ||
    [
      `Case Reference: ${refNo}`,
      doc?.accountOrPolicyId ? `Account/Policy ID: ${doc.accountOrPolicyId}` : "",
      packet.recipientGuidance
        ? `Escalation Contact: ${packet.recipientGuidance}`
        : "",
      scheduleNotes ? `\nEscalation Timeline:\n${scheduleNotes}` : "",
    ]
      .filter(Boolean)
      .join("\n");

  const rawLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Niptaara//Statutory Escalation Tracker//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatIcsUtcStamp(now)}`,
    `DTSTART:${formatIcsUtcStamp(startDate)}`,
    `DTEND:${formatIcsUtcStamp(endDate)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "STATUS:CONFIRMED",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`Follow up on ${provider} dispute (${refNo})`)}`,
    "TRIGGER:-PT30M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${rawLines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/**
 * Generates a safe RFC 6068 mailto: URI capped within cross-client length limits.
 */
export function buildMailtoHref(
  packet: ExecutionPacket,
  doc: ExtractedDoc | null
): string {
  const recipients = resolveRecipientEmails(packet, doc);
  const toAddress = recipients[0] ?? "";

  const cleanSubject = sanitizeHeaderValue(
    packet.emailSubject || "Formal Grievance & Billing Dispute Notice"
  ).slice(0, 180);

  const rawBody = normalizeCrlf(packet.emailBody || "").trim();
  const basePrefix = `mailto:${encodeURIComponent(toAddress)}?subject=${encodeURIComponent(
    cleanSubject
  )}&body=`;

  const fullHref = `${basePrefix}${encodeURIComponent(rawBody)}`;
  if (fullHref.length <= MAX_MAILTO_LENGTH) {
    return fullHref;
  }

  const notice =
    "\r\n\r\n[Truncated for mailto link. Download the .eml file for the complete draft.]";
  const budget = Math.max(0, MAX_MAILTO_LENGTH - basePrefix.length);

  let low = 0;
  let high = rawBody.length;
  let best = "";

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${rawBody.slice(0, mid).trimEnd()}${notice}`;
    const encodedLen = encodeURIComponent(candidate).length;
    if (encodedLen <= budget) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (!best) {
    return `${basePrefix}${encodeURIComponent(notice.trim()).slice(0, budget)}`;
  }

  return `${basePrefix}${encodeURIComponent(best)}`;
}

/** A task reminder is independent of the statutory bill escalation schedule. */
export function taskCalendar(rem: import("@/types/task").ReminderRecord, now = new Date()) {
  if (!["scheduled", "due"].includes(rem.status)) throw new Error("This reminder is inactive.");
  const start = new Date(reminderInstant(rem.localDateIso, rem.localTimeHm, rem.timeZone));
  const weekly = rem.scheduleKind === "weekly";
  const title = sanitizeHeaderValue(rem.taskTitle);
  const zone = new Intl.DateTimeFormat("en", { timeZone: rem.timeZone }).resolvedOptions().timeZone;
  const local = rem.localDateIso.replaceAll("-", "") + "T" + rem.localTimeHm.replace(":", "") + "00";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Niptaara//Task reminders//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", "UID:reminder-" + encodeURIComponent(rem.id) + "@niptaara.local",
    "DTSTAMP:" + formatIcsUtcStamp(now),
    weekly && !["Asia/Calcutta", "Asia/Kolkata", "UTC"].includes(zone)
      ? "DTSTART;TZID=" + zone + ":" + local : "DTSTART:" + formatIcsUtcStamp(start),
    "DURATION:PT30M", ...(weekly ? ["RRULE:FREQ=WEEKLY"] : []),
    "SUMMARY:" + escapeIcsText("Follow-up: " + title),
    "DESCRIPTION:" + escapeIcsText([title, rem.localTimeHm, zone, rem.scheduleKind].join(" · ")),
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + escapeIcsText(title),
    "TRIGGER:PT0S", "END:VALARM", "END:VEVENT", "END:VCALENDAR"
  ];
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
