import type {
  InterpretCaptureResult,
  OperatingMode,
  RequestedOutcome,
  TaskProposal,
  TaskSkill,
} from "@/types/task";
import { parseQuotePrompt } from "@/lib/tasks/quote-engine";

export const MAX_SPLIT_PROPOSALS = 12;

export interface InterpretCaptureOptions {
  referenceDateIso?: string;
  timeZone?: string;
  existingTaskTitles?: readonly string[];
  requestId?: string;
}

/**
 * Counts Unicode code points (never splitting UTF-16 surrogate pairs).
 */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Slices a string strictly on Unicode code-point boundaries `[start, end)`.
 */
export function codePointSlice(text: string, start: number, end?: number): string {
  const cps = Array.from(text);
  const safeStart = Math.max(0, start);
  const safeEnd = end === undefined ? cps.length : Math.max(safeStart, Math.min(cps.length, end));
  return cps.slice(safeStart, safeEnd).join("");
}

/**
 * Builds an index array mapping UTF-16 code unit indices to Unicode code-point offsets.
 */
function buildUtf16ToCodePointTable(text: string): number[] {
  const table = new Array<number>(text.length + 1);
  let cpOffset = 0;
  let u16 = 0;
  for (const ch of text) {
    for (let k = 0; k < ch.length; k += 1) {
      table[u16 + k] = cpOffset;
    }
    u16 += ch.length;
    cpOffset += 1;
  }
  table[text.length] = cpOffset;
  return table;
}

function buildCodePointToUtf16Table(text: string): number[] {
  const table: number[] = [];
  let u16 = 0;
  for (const ch of text) {
    table.push(u16);
    u16 += ch.length;
  }
  table.push(u16);
  return table;
}

/**
 * Finds the exact `[start, end]` Unicode code-point span of `excerpt` inside `source`.
 */
export function findCodePointSpan(
  source: string,
  excerpt: string,
  searchFromCodePoint = 0
): [number, number] | null {
  if (!excerpt) return null;
  const cpToU16 = buildCodePointToUtf16Table(source);
  const u16ToCp = buildUtf16ToCodePointTable(source);
  const clampedCp = Math.max(0, Math.min(searchFromCodePoint, cpToU16.length - 1));
  const startU16 = cpToU16[clampedCp] ?? 0;

  const foundU16 = source.indexOf(excerpt, startU16);
  if (foundU16 === -1) {
    const fallbackU16 = source.indexOf(excerpt);
    if (fallbackU16 === -1) return null;
    const cpStart = u16ToCp[fallbackU16];
    const cpEnd = u16ToCp[fallbackU16 + excerpt.length];
    if (cpStart === undefined || cpEnd === undefined) return null;
    return [cpStart, cpEnd];
  }

  const cpStart = u16ToCp[foundU16];
  const cpEnd = u16ToCp[foundU16 + excerpt.length];
  if (cpStart === undefined || cpEnd === undefined) return null;
  return [cpStart, cpEnd];
}

export function getLocalDateIsoInZone(
  timeZone: string = "Asia/Kolkata",
  now: Date = new Date()
): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback below
  }
  return now.toISOString().slice(0, 10);
}

export function addDaysIso(baseDateIso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDateIso.trim());
  if (!match) {
    return baseDateIso;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = String(utc.getUTCFullYear()).padStart(4, "0");
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

interface RawSpanSegment {
  text: string;
  u16Start: number;
  u16End: number;
}

function trimSegmentBounds(source: string, u16Start: number, u16End: number): RawSpanSegment | null {
  let s = u16Start;
  let e = u16End;
  while (s < e && /[\s.।॥;]+/.test(source[s] ?? "")) {
    s += 1;
  }
  while (e > s && /[\s.।॥;]+/.test(source[e - 1] ?? "")) {
    e -= 1;
  }
  if (e <= s) return null;
  return {
    text: source.slice(s, e),
    u16Start: s,
    u16End: e,
  };
}

const ACTION_VERB_PATTERNS: readonly RegExp[] = [
  /^(?:please\s+)?(?:pack|cook|walk|collect|pick up|water|practice|learn|visit|wash|organize|organise|return|post|read|plan|feed|declutter|clean|drop off)\b/i,
  // English task action verbs
  /\b(quote|prepare|send|email|write|draft|present|study|start|outline|check|dispute|verify|review|investigate|apply|submit|file|update|upload|confirm|reply|share|book|schedule|call|phone|ring|ask|tell|invite|delegate|remind|rehearse|practise|practice|add|buy|get|pay|renew|fix|clean|order|cancel|follow\s+up|need\s+to|have\s+to|must)\b/i,
  // Hinglish obligation & action patterns
  /\b(deni\s+hai|dena\s+hai|bhejna\s+hai|bhejni\s+hai|karna\s+hai|karni\s+hai|lena\s+hai|leni\s+hai|jana\s+hai|jaana\s+hai|banana\s+hai|banani\s+hai|likhna\s+hai|padhna\s+hai|dekhna\s+hai|milna\s+hai|bharna\s+hai|apply\s+karn[ai]|book\s+karn[ai]|check\s+karn[ai]|call\s+karn[ai]|baat\s+karn[ai]|yaad\s+dilana|chahiye)\b/i,
  // Devanagari (Hindi / Marathi)
  /(देनी\s*है|देना\s*है|भेजना\s*है|भेजनी\s*है|भरना\s*है|भरनी\s*है|करना\s*है|करनी\s*है|लेना\s*है|लेनी\s*है|जाना\s*है|बनाना\s*है|लिखना\s*है|पढ़ना\s*है|देखना\s*है|चाहिए|करायचे\s*आहे|पाठवायचे\s*आहे|पाठवायचा\s*आहे|द्यायचे\s*आहे|घ्यायचे\s*आहे)/u,
  // Bengali, Tamil, Telugu, Kannada, Malayalam, Gujarati, Punjabi, Odia obligation/action markers
  /(করতে\s*হবে|পাঠাতে\s*হবে|দিতে\s*হবে|செய்ய\s*வேண்டும்|அனுப்ப\s*வேண்டும்|பேச\s*வேண்டும்|சமர்ப்பிக்க\s*வேண்டும்|அழைக்க\s*வேண்டும்|చేయాలి|పంపాలి|ಮಾಡಬೇಕು|ಕಳುಹಿಸಬೇಕು|ചെയ്യണം|അയയ്ക്കണം|કરવું\s*છે|મોકલવું\s*છે|ਕਰਨਾ\s*ਹੈ|ਭੇਜਣਾ\s*ਹੈ|କରିବାକୁ\s*ପଡ଼ିବ)/u,
];

function hasActionIntent(clause: string): boolean {
  const cleaned = clause.trim();
  if (!cleaned) return false;
  return ACTION_VERB_PATTERNS.some((rx) => rx.test(cleaned));
}

function isStucknessOrContextQualifier(clause: string): boolean {
  const cleaned = clause.trim();
  if (!cleaned) return false;
  return (
    /^(i\s+)?(haven['’]?t|have\s+not)\s+(even\s+)?(started|begun)\b/i.test(cleaned) ||
    /^(i['’]?m|i\s+am)\s+(completely\s+|totally\s+|still\s+)?(stuck|nervous|anxious|avoiding|putting\s+it\s+off|unsure)\b/i.test(
      cleaned
    ) ||
    /^(i\s+)?don['’]?t\s+know\s+(where|how)\s+to\s+(start|begin)\b/i.test(cleaned) ||
    /^(abhi\s+(tak\s+)?)?(shuru|start)\s+nahi\s+(kiya|hua|kari)\b/i.test(cleaned) ||
    /^(अभी\s*(तक\s*)?)?(शुरू|स्टार्ट)\s*नहीं\s*(किया|हुआ)/u.test(cleaned)
  );
}

function isContinuationModifier(clause: string): boolean {
  const cleaned = clause.trim();
  // Prepositional or pricing modifiers like "with ₹250 off the whole order", "at ₹1,250 each", "including GST"
  return /^(with|at|for|including|excluding|plus|less|minus|worth|having|@|₹|rs\.?\s*\d)/i.test(
    cleaned
  );
}

function isNegatedOrCompletedClause(clause: string): boolean {
  const cleaned = clause.trim();
  if (!cleaned) return true;
  // Completed / already done statements
  if (
    /^(i\s+)?already\s+(sent|paid|called|booked|submitted|finished|completed|emailed|shared|done)\b/i.test(
      cleaned
    ) ||
    /\b(already\s+sent|already\s+done|already\s+paid|already\s+completed|already\s+submitted)\b/i.test(
      cleaned
    ) ||
    /\b(bhej\s+diya|kar\s+diya|ho\s+gaya|pay\s+kar\s+diya)\b/i.test(cleaned) ||
    /(भेज\s*दिया|कर\s*दिया|हो\s*गया)/u.test(cleaned)
  ) {
    return true;
  }
  // Negated / cancelled instructions ("Do not call Ravi", "Don't send anything", "mat bhejna")
  if (
    /^(please\s+)?(do\s+not|don['’]?t|never|no\s+need\s+to|stop|skip|cancel)\s+/i.test(cleaned) ||
    /\b(mat\s+(?:call|bhejna|bhejo|karna|karo)|nahi\s+karna\s+hai|nahi\s+bhejna\s+hai)\b/i.test(
      cleaned
    ) ||
    /(मत\s*(?:करना|भेजना|कॉल)|नहीं\s*करना\s*है)/u.test(cleaned)
  ) {
    return true;
  }
  return false;
}

function isPricingOrCorrectionContinuation(clause: string): boolean {
  const cleaned = clause.trim();
  if (!cleaned) return false;
  return (
    /^(?:actually|make\s+it|change(?:\s+(?:it|quantity|qty))?\s+to|no,?\s*make\s+it|sorry,?\s*)/i.test(
      cleaned
    ) ||
    /^(?:\d+(?:\.\d{1,2})?|one|two|three|four|five|six|seven|eight|nine|ten)\s+[a-zA-Z]+\s+(?:at|@|for)\s+(?:₹|rs\.?|inr|\d|twelve|hundred)/i.test(
      cleaned
    ) ||
    /^(?:apply|add|give|include)\s+(?:a\s+)?(?:₹|rs\.?\s*|inr\s*)?[\d,]+(?:\.\d{1,2})?\s*%?\s*(?:off|discount|gst|tax)\b/i.test(
      cleaned
    ) ||
    isContinuationModifier(cleaned)
  );
}

function splitSentenceBoundaries(source: string): RawSpanSegment[] {
  const rawSegments: RawSpanSegment[] = [];
  let segStart = 0;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const isNewlineOrSemi = ch === "\n" || ch === ";" || ch === "।" || ch === "॥";
    let isSentenceDot = false;

    if (ch === ".") {
      const prev = i > 0 ? source[i - 1] : "";
      const next = i + 1 < source.length ? source[i + 1] : "";
      const isDecimal = /\d/.test(prev ?? "") && /\d/.test(next ?? "");
      const beforeWord = source.slice(Math.max(0, i - 4), i).toLowerCase();
      const isAbbrev = /\b(rs|mr|ms|dr|no|st|vs)$/.test(beforeWord);
      if (!isDecimal && !isAbbrev && (next === "" || /\s/.test(next ?? ""))) {
        isSentenceDot = true;
      }
    }

    if (isNewlineOrSemi || isSentenceDot) {
      const seg = trimSegmentBounds(source, segStart, i);
      if (seg) rawSegments.push(seg);
      segStart = i + 1;
    }
  }

  const tail = trimSegmentBounds(source, segStart, source.length);
  if (tail) rawSegments.push(tail);

  // Merge pure stuckness/status qualifiers OR pricing/quantity corrections into the preceding sentence
  const merged: RawSpanSegment[] = [];
  for (const seg of rawSegments) {
    if (
      merged.length > 0 &&
      (isStucknessOrContextQualifier(seg.text) || isPricingOrCorrectionContinuation(seg.text))
    ) {
      const prev = merged[merged.length - 1];
      if (prev) {
        const combined = trimSegmentBounds(source, prev.u16Start, seg.u16End);
        if (combined) {
          merged[merged.length - 1] = combined;
          continue;
        }
      }
    }
    merged.push(seg);
  }

  return merged;
}

function splitCoordinatedClauses(source: string, sentence: RawSpanSegment): RawSpanSegment[] {
  const text = sentence.text;
  // Candidate split delimiters: comma or coordinating conjunctions in English/Hinglish/Indic scripts
  const delimiterRegex =
    /(?:,\s*(?:aur|and|और|तथा|एवं)?\s*|\s+(?:aur|and|और|तथा|एवं|आणि|மற்றும்|మరియు|ಮತ್ತು|പിന്നെ|এবং|અને|ਅਤੇ|ଏବଂ)\s+)/giu;

  const matches = Array.from(text.matchAll(delimiterRegex));
  if (matches.length === 0) {
    return [sentence];
  }

  // Protect numeric commas (e.g. "1,250")
  const validDelimiters = matches.filter((m) => {
    const idx = m.index ?? 0;
    const prevChar = idx > 0 ? text[idx - 1] : "";
    const afterIdx = idx + m[0].length;
    const nextChar = afterIdx < text.length ? text[afterIdx] : "";
    if (m[0].startsWith(",") && /\d/.test(prevChar ?? "") && /\d/.test(nextChar ?? "")) {
      return false;
    }
    return true;
  });

  if (validDelimiters.length === 0) {
    return [sentence];
  }

  // Greedy left-to-right split ONLY when both left side and right side each carry independent action intent
  // and right side is not a pricing/prepositional continuation modifier.
  const result: RawSpanSegment[] = [];
  let currentRelStart = 0;

  for (let i = 0; i < validDelimiters.length; i += 1) {
    const delim = validDelimiters[i];
    if (!delim || delim.index === undefined) continue;
    const delimStart = delim.index;
    const delimEnd = delimStart + delim[0].length;

    const leftText = text.slice(currentRelStart, delimStart).trim();
    const nextDelim = validDelimiters[i + 1];
    const immediateRightText = text
      .slice(delimEnd, nextDelim?.index ?? text.length)
      .trim();
    const remainingRightText = text.slice(delimEnd).trim();
    if (/^(?:buy|bring|get|pick up)\b/i.test(leftText) && !hasActionIntent(immediateRightText)) continue;

    if (
      leftText.length >= 3 &&
      !isContinuationModifier(immediateRightText) &&
      hasActionIntent(leftText) &&
      (hasActionIntent(immediateRightText) || hasActionIntent(remainingRightText))
    ) {
      // Also guard multi-line-item single quotes like "Quote Rohan for 2 banners at 500 and 3 posters at 400"
      if (
        /\bquote\b/i.test(leftText) &&
        !/\b(quote|prepare|send|remind|ask|call|check|apply|book|present|study)\b/i.test(
          immediateRightText
        )
      ) {
        continue;
      }

      const absSeg = trimSegmentBounds(
        source,
        sentence.u16Start + currentRelStart,
        sentence.u16Start + delimStart
      );
      if (absSeg) {
        result.push(absSeg);
      }
      currentRelStart = delimEnd;
    }
  }

  const finalSeg = trimSegmentBounds(
    source,
    sentence.u16Start + currentRelStart,
    sentence.u16End
  );
  if (finalSeg) {
    result.push(finalSeg);
  }

  return result.length > 0 ? result : [sentence];
}

interface DeadlineExtraction {
  dueDate: string | null;
  dueReason: string | null;
  ambiguousQuestion: string | null;
}

const ENGLISH_MONTHS: Readonly<Record<string, string>> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function resolveNextWeekdayIso(referenceDateIso: string, targetDayIdx: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(referenceDateIso);
  if (!m) return referenceDateIso;
  const refUtc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const currentDay = refUtc.getUTCDay();
  let delta = (targetDayIdx - currentDay + 7) % 7;
  if (delta === 0) delta = 7;
  return addDaysIso(referenceDateIso, delta);
}

function extractClauseDeadline(
  clause: string,
  topicLabel: string,
  referenceDateIso: string
): DeadlineExtraction {
  const lower = clause.toLowerCase();

  // 1. Explicit ISO date in clause
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(clause);
  if (isoMatch?.[1]) {
    return {
      dueDate: isoMatch[1],
      dueReason: `Explicit date ${isoMatch[1]} in clause`,
      ambiguousQuestion: null,
    };
  }

  // 2. Explicit "31 December 2026" or "December 31, 2026"
  const dMonY = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}),?\s+(20\d{2})\b/.exec(clause);
  if (dMonY?.[1] && dMonY[2] && dMonY[3]) {
    const mo = ENGLISH_MONTHS[dMonY[2].toLowerCase()];
    if (mo) {
      const iso = `${dMonY[3]}-${mo}-${dMonY[1].padStart(2, "0")}`;
      return {
        dueDate: iso,
        dueReason: `Explicit date ${dMonY[0]} in clause`,
        ambiguousQuestion: null,
      };
    }
  }
  const monDY = /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(clause);
  if (monDY?.[1] && monDY[2] && monDY[3]) {
    const mo = ENGLISH_MONTHS[monDY[1].toLowerCase()];
    if (mo) {
      const iso = `${monDY[3]}-${mo}-${monDY[2].padStart(2, "0")}`;
      return {
        dueDate: iso,
        dueReason: `Explicit date ${monDY[0]} in clause`,
        ambiguousQuestion: null,
      };
    }
  }

  // 3. English "tomorrow" / Tamil "நாளை" / Marathi "उद्या" / Telugu "రేపు" / Kannada "ನಾಳೆ" / Malayalam "നാളെ" / Bengali "আগামীকাল" / Gujarati "આવતીકાલે"
  if (
    /\btomorrow\b/i.test(clause) ||
    /(?:^|\s)(நாளை|उद्या|రేపు|ನಾಳೆ|നാളെ|আগামীকাল|આવતીકાલે|ਭਲਕੇ|ଆସନ୍ତାକାଲି)(?:\s|[.,।!?]|$)/u.test(
      clause
    )
  ) {
    if (/நாளை\s+மறுநாள்/u.test(clause)) {
      return {
        dueDate: addDaysIso(referenceDateIso, 2),
        dueReason: `Inferred from day after tomorrow in ${topicLabel} clause`,
        ambiguousQuestion: null,
      };
    }
    return {
      dueDate: addDaysIso(referenceDateIso, 1),
      dueReason: `Inferred from 'Tomorrow' in ${topicLabel} clause`,
      ambiguousQuestion: null,
    };
  }

  // 4. English "today" / Hinglish "aaj" / Hindi & Marathi "आज" / Tamil "இன்று" / Indic equivalents
  if (
    /\b(today|tonight|aaj)\b/i.test(clause) ||
    /(?:^|\s)(आज|இன்று|ఈరోజు|ಇಂದು|ഇന്ന്|আজ|આજે|ਅੱਜ|ଆଜି)(?:\s|[.,।!?]|$)/u.test(clause)
  ) {
    return {
      dueDate: referenceDateIso,
      dueReason: `Inferred from 'today' in ${topicLabel} clause`,
      ambiguousQuestion: null,
    };
  }

  // 5. Future weekday ("next Monday", "this Friday", "on Thursday", "by Friday", "Friday tak", "Monday ko")
  const weekdayMatch =
    /\b(?:next|this|on|by)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(
      clause
    ) ??
    /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s+(?:tak|ko)\b/i.exec(
      clause
    );
  if (weekdayMatch?.[1]) {
    const idx = WEEKDAY_INDEX[weekdayMatch[1].toLowerCase()];
    if (idx !== undefined) {
      const iso = resolveNextWeekdayIso(referenceDateIso, idx);
      return {
        dueDate: iso,
        dueReason: `Inferred from '${weekdayMatch[0]}' in ${topicLabel} clause`,
        ambiguousQuestion: null,
      };
    }
  }

  // 6. Hinglish "parson" / Hindi "परसों" / Marathi "परवा"
  if (/\bparson\b/i.test(clause) || /(?:^|\s)(परसों|परवा)(?:\s|[.,।!?]|$)/u.test(clause)) {
    const hasPast = /\b(tha|thi|the|aaya|gaya|hua|hui)\b/i.test(lower) || /(था|थी|थे|आया|गया|हुआ)/u.test(clause);
    if (!hasPast && hasActionIntent(clause)) {
      return {
        dueDate: addDaysIso(referenceDateIso, 2),
        dueReason: `Inferred from 'parson' in ${topicLabel} clause`,
        ambiguousQuestion: null,
      };
    }
    return {
      dueDate: null,
      dueReason: null,
      ambiguousQuestion: `Did 'parson' in "${clause}" mean two days ago or ${addDaysIso(referenceDateIso, 2)}?`,
    };
  }

  // 7. Hinglish "kal" or Hindi "कल" (means BOTH tomorrow and yesterday!)
  const hasKal = /\bkal\b/i.test(clause) || /(?:^|\s)कल(?:\s|[.,।!?]|$)/u.test(clause);
  if (hasKal) {
    const matchedToken = /\bKal\b/.test(clause) ? "Kal" : /(?:^|\s)कल(?:\s|[.,।!?]|$)/u.test(clause) ? "कल" : "kal";
    const hasPastMarker =
      /\b(tha|thi|the|aaya|aayi|gaya|gayi|hua|hui|kiya|mila|bheja|diya|liya)\b/i.test(lower) ||
      /(था|थी|थे|आया|आयी|गया|गयी|हुआ|हुई|किया|मिला|भेजा|दिया|लिया)/u.test(clause);

    const hasFutureObligation =
      !hasPastMarker &&
      (/\b(deni\s+hai|dena\s+hai|bhejna\s+hai|bhejni\s+hai|karna\s+hai|karni\s+hai|lena\s+hai|leni\s+hai|jana\s+hai|jaana\s+hai|hoga|hogi|karunga|karungi|need\s+to|have\s+to|will)\b/i.test(
        lower
      ) ||
        /(देनी\s*है|देना\s*है|भेजना\s*है|भेजनी\s*है|भरना\s*है|करना\s*है|करनी\s*है|लेना\s*है|लेनी\s*है|जाना\s*है|होगा|होगी|करूँगा|करूँगी|चाहिए)/u.test(
          clause
        ));

    if (hasFutureObligation) {
      return {
        dueDate: addDaysIso(referenceDateIso, 1),
        dueReason: `Inferred from '${matchedToken}' in ${topicLabel} clause`,
        ambiguousQuestion: null,
      };
    }

    return {
      dueDate: null,
      dueReason: null,
      ambiguousQuestion: `In "${clause}", did '${matchedToken}' refer to yesterday or tomorrow (${addDaysIso(referenceDateIso, 1)})?`,
    };
  }

  return {
    dueDate: null,
    dueReason: null,
    ambiguousQuestion: null,
  };
}

function clauseContainsTemporalToken(excerpt: string): boolean {
  return (
    /\b(20\d{2}-\d{2}-\d{2}|tomorrow|today|tonight|kal|aaj|parson|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\s+week|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i.test(
      excerpt
    ) ||
    /(कल|आज|परसों|उद्या|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|நாளை|இன்று|రేపు|ఈరోజు|ನಾಳೆ|ಇಂದು|നാളെ|ഇന്ന്|আগামীকাল|আজ|આવતીકાલે|આજે|ਭਲਕੇ|ਅੱਜ|ଆସନ୍ତାକାଲି|ଆଜି)/u.test(
      excerpt
    )
  );
}

interface ClassifiedClause {
  title: string;
  topicLabel: string;
  skill: TaskSkill;
  mode: OperatingMode;
  outcome: RequestedOutcome;
  missingFields: string[];
  nextQuestion: string | null;
  structuredHint?: Record<string, unknown>;
}

function extractCapitalizedRecipient(clause: string): string | null {
  const koMatch = /\b([A-Z][a-zA-Z]+)\s+ko\b/.exec(clause);
  if (koMatch?.[1]) return koMatch[1];

  const quoteMatch = /\bquote\s+(?:for\s+)?([A-Z][a-zA-Z]+)\b/i.exec(clause);
  if (quoteMatch?.[1] && !/^(for|on|at|with|the|a|an)$/i.test(quoteMatch[1])) {
    return quoteMatch[1];
  }

  const forMatch = /\bquotation\s+for\s+([A-Z][a-zA-Z]+)\b/i.exec(clause);
  if (forMatch?.[1]) return forMatch[1];

  return null;
}

function classifyClause(clause: string): ClassifiedClause {
  const trimmed = clause.trim();
  const lower = trimmed.toLowerCase();

  // 1. Quotation / invoice / estimate (J1 #2 & J3)
  if (
    /\b(quote|quotation|estimate|proforma)\b/i.test(trimmed) ||
    /(कोटेशन|कोटेसन|விலைப்புள்ளி|கொட்டேஷன்|दरपत्रक)/u.test(trimmed)
  ) {
    const parsedQuote = parseQuotePrompt(trimmed);
    const clientName = parsedQuote.clientName || extractCapitalizedRecipient(trimmed);
    const hasItems = Array.isArray(parsedQuote.items) && parsedQuote.items.length > 0;
    const hasRates =
      hasItems && (parsedQuote.items ?? []).every((item) => item.unitRatePaise > 0);

    const missingFields: string[] = [];
    if (!hasItems) missingFields.push("items");
    if (!hasRates) missingFields.push("rates");

    const title = clientName ? `Prepare ${clientName}'s quotation` : "Prepare client quotation";
    const nextQuestion =
      missingFields.length > 0
        ? `What items and rates should I include${clientName ? ` for ${clientName}` : ""}?`
        : null;

    return {
      title,
      topicLabel: "quotation",
      skill: "quote",
      mode: "do_for_me",
      outcome: "accepted_artifact",
      missingFields,
      nextQuestion,
      structuredHint: {
        ...(clientName ? { clientName } : {}),
        ...(parsedQuote.items && parsedQuote.items.length > 0 ? { items: parsedQuote.items } : {}),
        ...(typeof parsedQuote.orderDiscountPaise === "number"
          ? { orderDiscountPaise: parsedQuote.orderDiscountPaise }
          : {}),
        ...(parsedQuote.taxMode ? { taxMode: parsedQuote.taxMode } : {}),
        ...(parsedQuote.gstPercent !== undefined ? { gstPercent: parsedQuote.gstPercent } : {}),
      },
    };
  }

  // 2. Presentation / assignment / study start (J1 #1 & J2)
  if (
    /\b(presentation|present\s+on|slides|assignment|essay|homework|exam|thesis|lecture|study)\b/i.test(
      trimmed
    ) ||
    /(प्रेज़?ेंटेशन|விளக்கக்காட்சி|প্রেজেন্টেশন|ప్రెజెంటేషన్|પ્રેઝન્ટેશન|ਪੇਸ਼ਕਾਰੀ|പ്രസന്റേഷൻ|ಪ್ರಸ್ತುತಿ|ଉପସ୍ଥାପନା|प्रस्तुति|असाइनमेंट|पढ़ाई)/u.test(trimmed)
  ) {
    const onTopicMatch = /\b(?:present|presentation|essay|slides|assignment)\s+(?:on|about)\s+([^.,;।]+)/i.exec(
      trimmed
    );
    const topic = onTopicMatch?.[1]?.trim();
    const title = topic
      ? `Start presentation on ${topic}`
      : "Prepare presentation";

    return {
      title,
      topicLabel: "presentation",
      skill: "study_start",
      mode: "help_start",
      outcome: "started_progress",
      missingFields: [],
      nextQuestion: null,
      ...(topic ? { structuredHint: { topic } } : {}),
    };
  }

  // 3. Bill / overcharge / refund / tariff check (J1 #3 & J4)
  if (
    /\b(bill|overcharge|roaming|invoice\s+dispute|refund|tariff|broadband\s+complaint|statement\s+charge|electricity\s+bill|telecom)\b/i.test(
      trimmed
    ) ||
    /(बिल|रिफंड|शिकायत)/u.test(trimmed)
  ) {
    const isRoutineBillPayment =
      (/\bpay\b/i.test(trimmed) || /बिल\s*भरना/u.test(trimmed)) &&
      !/\b(check|overcharge|extra|dispute|refund|wrong|error|complaint|roaming|fee)\b/i.test(
        trimmed
      );
    if (isRoutineBillPayment) {
      const billKind = /\b(electricity|water|gas|power|broadband|internet|mobile|phone|credit\s+card)\s+bill\b/i.exec(
        trimmed
      );
      const title = billKind?.[1]
        ? `Pay ${billKind[1].toLowerCase()} bill`
        : "Pay bill";
      return {
        title,
        topicLabel: "bill",
        skill: "checklist",
        mode: "do_for_me",
        outcome: "simple_done",
        missingFields: [],
        nextQuestion: null,
      };
    }

    return {
      title: "Check bill",
      topicLabel: "bill",
      skill: "bill_dispute",
      mode: "do_for_me",
      outcome: "accepted_artifact",
      missingFields: ["bill_or_claim_details"],
      nextQuestion: "Upload the bill or describe the charge you want to verify.",
    };
  }

  // 4. Rehearsal / mock interview / practise call (J5)
  if (
    /\b(help me (?:open|start) (?:the |a |my )?(?:call|conversation)|rehearse|rehearsal|practise (?!guitar|piano|coding|drawing|yoga)|practice (?:(?:a|an|my) )?(?:customer call|call|interview|conversation|speech|pitch)|mock\s+interview|difficult\s+call|nervous\s+to\s+call|roleplay)\b/i.test(
      trimmed
    ) ||
    /(अभ्यास|इंटरव्यू\s*की\s*तैयारी)/u.test(trimmed)
  ) {
    const isInterview = /\binterview\b/i.test(trimmed);
    return {
      title: isInterview ? "Rehearse interview answers" : "Rehearse difficult call",
      topicLabel: "rehearsal",
      skill: "rehearsal",
      mode: "do_with_me",
      outcome: "practice_summary",
      missingFields: [],
      nextQuestion: "What is the main outcome you want from this conversation?",
    };
  }

  // 5. Internship / job application (J1 #4)
  if (
    /\b(internship|job\s+application|apply(?:ing)?\s+for\s+(?:an?\s+)?(?:jobs?|roles?|positions?|internships?)|cover\s+letter|resume|cv)\b/i.test(trimmed) ||
    (/\bapply\b/i.test(trimmed) && /\b(intern|role|position|job)\b/i.test(trimmed)) ||
    /(इंटर्नशिप|नौकरी|रोजगार)/u.test(trimmed)
  ) {
    const isInternship = /\binternship\b/i.test(trimmed) || /इंटर्नशिप/u.test(trimmed);
    return {
      title: isInternship ? "Apply for internship" : "Prepare job application",
      topicLabel: "application",
      skill: "general",
      mode: "do_for_me",
      outcome: "accepted_artifact",
      missingFields: ["experience_notes"],
      nextQuestion: "Share the role and 2–3 relevant projects or experiences to include.",
      structuredHint: { subKind: "job_application" },
    };
  }

  // 6. Appointment booking (J1 #5: dentist / doctor / clinic / salon appointment)
  if (
    /\b(appointment|dentist|doctor|clinic|checkup|consultation)\b/i.test(trimmed) ||
    /(अपॉइंटमेंट|डॉक्टर|डेंटिस्ट)/u.test(trimmed)
  ) {
    const isDentist = /\bdentist\b/i.test(trimmed) || /डेंटिस्ट/u.test(trimmed);
    return {
      title: isDentist ? "Book dentist appointment" : "Schedule appointment",
      topicLabel: "appointment",
      skill: "general",
      mode: "do_with_me",
      outcome: "external_handoff",
      missingFields: ["preferred_days"],
      nextQuestion: "Which days or time window work best so I can prepare your availability message?",
      structuredHint: { subKind: "appointment" },
    };
  }

  // 7. Delegation / "Ask <Person> to prepare <X>" (J6 #1)
  const askDelegateMatch =
    /^ask\s+([A-Z][a-zA-Z]+)\s+to\s+(.+)$/i.exec(trimmed) ??
    /^([A-Z][a-zA-Z]+)\s+ko\s+bol(?:na|o)?\s+(.+)$/i.exec(trimmed);
  if (askDelegateMatch?.[1] && askDelegateMatch[2]) {
    const assignee = askDelegateMatch[1].trim();
    const rawAction = askDelegateMatch[2]
      .trim()
      .replace(/\bour\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    const formattedAction =
      rawAction.charAt(0).toUpperCase() + rawAction.slice(1);
    const isAgenda = /\bagenda\b/i.test(rawAction);

    return {
      title: formattedAction,
      topicLabel: isAgenda ? "agenda" : "delegation",
      skill: "general",
      mode: "do_for_me",
      outcome: "delegated_completion",
      missingFields: [],
      nextQuestion: null,
      structuredHint: {
        subKind: isAgenda ? "meeting_agenda" : "general",
        suggestedAssignee: assignee,
      },
    };
  }

  // 8. "Remind me to <action>" (J6 #2) or direct call errand ("call the bank")
  const remindMatch = /^(?:please\s+)?remind\s+me\s+to\s+(.+)$/i.exec(trimmed);
  if (remindMatch?.[1]) {
    const actionText = remindMatch[1].trim();
    const title = actionText.charAt(0).toUpperCase() + actionText.slice(1);
    return {
      title,
      topicLabel: "reminder",
      skill: /\b(agenda)\b/i.test(actionText) ? "general" : "checklist",
      mode: "do_for_me",
      outcome: "simple_done",
      missingFields: [],
      nextQuestion: null,
    };
  }

  // 9. Simple short checklist item (e.g. "add milk", "buy milk", "water plants", <= 5 words without complex deliverable)
  if (/\b(?:apply for|renew|passport|visa|scholarship|permit|licen[cs]e|appointment form)\b/i.test(trimmed)) {
    return {title: trimmed, topicLabel:"application", skill:"general", mode:"do_with_me",
      outcome:"accepted_artifact", missingFields:[], nextQuestion:null, structuredHint:{subKind:"general"}};
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const isChecklistVerb = /^(add|buy|pick\s+up|bring|grab|water|take\s+out|pack|charge|lock|wash|feed|milk)\b/i.test(
    lower
  );
  if (!/\bmeeting\s+agenda\b/i.test(trimmed) && (isChecklistVerb || wordCount <= 3)) {
    const cleanTitle = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    return {
      title: cleanTitle,
      topicLabel: "errand",
      skill: "checklist",
      mode: "do_for_me",
      outcome: "simple_done",
      missingFields: [],
      nextQuestion: null,
    };
  }

  // 10. Meeting agenda standalone
  if (/\bmeeting\s+agenda\b/i.test(trimmed)) {
    return {
      title: "Prepare meeting agenda",
      topicLabel: "agenda",
      skill: "general",
      mode: "do_for_me",
      outcome: "accepted_artifact",
      missingFields: [],
      nextQuestion: null,
      structuredHint: { subKind: "meeting_agenda" },
    };
  }

  // 11. General fallback workflow
  const compactTitle =
    trimmed.length > 68 ? `${codePointSlice(trimmed, 0, 65).trim()}...` : trimmed;
  return {
    title: compactTitle.charAt(0).toUpperCase() + compactTitle.slice(1),
    topicLabel: "task",
    skill: "general",
    mode: "do_with_me",
    outcome: "accepted_artifact",
    missingFields: [],
    nextQuestion: "What would make starting or finishing this easier?",
    structuredHint: { subKind: "general" },
  };
}

function normalizeTitleForDupCheck(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’"`.,!?;:()\-_/]+/g, " ")
    .replace(/\b(the|a|an|for|to|my|our)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function assignDuplicateMarkers(
  proposals: TaskProposal[],
  existingTaskTitles: readonly string[] = []
): TaskProposal[] {
  const seen = new Map<string, string>();
  for (const existing of existingTaskTitles) {
    const norm = normalizeTitleForDupCheck(existing);
    if (norm && !seen.has(norm)) {
      seen.set(norm, existing);
    }
  }

  return proposals.map((proposal) => {
    const norm = normalizeTitleForDupCheck(proposal.title);
    const duplicateOf = norm ? (seen.get(norm) ?? null) : null;
    if (norm && !seen.has(norm)) {
      seen.set(norm, proposal.title);
    }
    return {
      ...proposal,
      duplicateOfTitle: duplicateOf,
    };
  });
}

function makeRequestId(provided?: string): string {
  if (provided?.trim()) return provided.trim();
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `req_${globalThis.crypto.randomUUID()}`;
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Deterministic multilingual backlog splitter & interpreter (J1, J2, J3, J6, checklist).
 * Uses Unicode code-point spans so Indic scripts never split surrogate pairs.
 */
export function interpretCaptureDeterministic(
  rawSource: string,
  options: InterpretCaptureOptions = {}
): InterpretCaptureResult {
  const timeZone = options.timeZone?.trim() || "Asia/Kolkata";
  const referenceDateIso =
    options.referenceDateIso?.trim() || getLocalDateIsoInZone(timeZone);
  const requestId = makeRequestId(options.requestId);

  if (!rawSource.trim()) {
    return {
      source: rawSource,
      referenceDateIso,
      timeZone,
      proposals: [],
      overflowRemainderText: null,
      ambiguousDateQuestion: null,
      usedProvider: "deterministic_local",
      requestId,
    };
  }

  const u16ToCp = buildUtf16ToCodePointTable(rawSource);
  const sentenceSegments = splitSentenceBoundaries(rawSource);
  const allClauses: RawSpanSegment[] = [];
  for (const sentence of sentenceSegments) {
    const clauses = splitCoordinatedClauses(rawSource, sentence);
    for (const c of clauses) {
      if (!isNegatedOrCompletedClause(c.text)) {
        allClauses.push(c);
      }
    }
  }

  // Attach context only across adjacent spans. Keep the original source intact.
  const joined: RawSpanSegment[] = [];
  for (const part of allClauses) {
    const previous = joined.at(-1);
    const fragment = part.text.trim();
    const attach = previous && (
      /^(?:i (?:only )?have |i['’]ve got |just )?(?:\d{1,3}|five|ten|fifteen|twenty|thirty) (?:minutes?|mins?) (?:free|left|available)$/i.test(fragment) ||
      /^i (?:only )?have (?:\d{1,3}|five|ten|fifteen|twenty|thirty) (?:minutes?|mins?)$/i.test(fragment) ||
      (/^(?:by |on )?(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|20\d\d-\d\d-\d\d)$/i.test(fragment)
        && joined.length === 1 && !clauseContainsTemporalToken(previous.text)) ||
      (/^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten),?\s+actually$/i.test(fragment)
        && /\b(?:quote|quotation|estimate)\b/i.test(previous.text)) ||
      (/^help me (?:open|start|practise|practice|rehearse) (?:the |a |my )?(?:call|conversation)\b/i.test(fragment)
        && /^(?:i am|i['’]m|we are|we['’]re)\b/i.test(previous.text)) ||
      (/\b(?:help me open|rehearse|practise|practice)\b.*\b(?:client|call)\b/i.test(previous.text)
        && /^[A-Z][a-z]{1,24}$/.test(fragment) && !hasActionIntent(fragment) && !clauseContainsTemporalToken(fragment))
    );
    if (previous && attach && /^[\s.,;।!?]*$/.test(rawSource.slice(previous.u16End, part.u16Start))) {
      previous.u16End = part.u16End;
      previous.text = rawSource.slice(previous.u16Start, part.u16End);
    } else joined.push(part);
  }
  const cappedClauses = joined.slice(0, MAX_SPLIT_PROPOSALS);
  const overflowFirst = joined[MAX_SPLIT_PROPOSALS];
  const overflowRemainderText = overflowFirst
    ? rawSource.slice(overflowFirst.u16Start).trim() || null
    : null;

  const ambiguousQuestions: string[] = [];
  const rawProposals: TaskProposal[] = cappedClauses.map((seg, idx) => {
    const classified = classifyClause(seg.text);
    const deadline = extractClauseDeadline(
      seg.text,
      classified.topicLabel,
      referenceDateIso
    );
    if (deadline.ambiguousQuestion) {
      ambiguousQuestions.push(deadline.ambiguousQuestion);
    }

    const cpStart = u16ToCp[seg.u16Start] ?? 0;
    const cpEnd = u16ToCp[seg.u16End] ?? codePointLength(rawSource);

    return {
      id: `prop_${idx + 1}`,
      title: classified.title,
      mode: classified.mode,
      skill: classified.skill,
      outcome: classified.outcome,
      dueDate: deadline.dueDate,
      dueReason: deadline.dueReason,
      sourceSpan: [cpStart, cpEnd],
      sourceExcerpt: codePointSlice(rawSource, cpStart, cpEnd),
      missingFields: classified.missingFields,
      nextQuestion: classified.nextQuestion,
      duplicateOfTitle: null,
      selected: true,
      ...(classified.structuredHint ? { structuredHint: classified.structuredHint } : {}),
    };
  });

  const proposals = assignDuplicateMarkers(rawProposals, options.existingTaskTitles);

  return {
    source: rawSource,
    referenceDateIso,
    timeZone,
    proposals,
    overflowRemainderText,
    ambiguousDateQuestion: ambiguousQuestions[0] ?? null,
    usedProvider: "deterministic_local",
    requestId,
  };
}

export interface RawModelProposalCandidate {
  title: string;
  mode: OperatingMode;
  skill: TaskSkill;
  outcome: RequestedOutcome;
  dueDate?: string | null;
  dueReason?: string | null;
  sourceSpan?: [number, number];
  sourceExcerpt: string;
  missingFields?: string[];
  nextQuestion?: string | null;
  structuredHint?: Record<string, unknown>;
}

/**
 * Validates and guards LLM-generated proposals:
 * 1. Verifies or repairs Unicode code-point `sourceSpan` against `source`.
 * 2. Prevents cross-clause deadline leakage (clears `dueDate` if `sourceExcerpt` has no temporal token).
 * 3. Caps at 12 proposals and populates `duplicateOfTitle` without auto-merging.
 */
export function validateModelProposals(
  source: string,
  candidates: readonly RawModelProposalCandidate[],
  options: InterpretCaptureOptions = {}
): InterpretCaptureResult {
  const timeZone = options.timeZone?.trim() || "Asia/Kolkata";
  const referenceDateIso =
    options.referenceDateIso?.trim() || getLocalDateIsoInZone(timeZone);
  const requestId = makeRequestId(options.requestId);
  const totalCodePoints = codePointLength(source);

  if (candidates.length === 0) {
    return interpretCaptureDeterministic(source, {
      ...options,
      referenceDateIso,
      timeZone,
      requestId,
    });
  }

  let searchCursorCp = 0;
  const usedSpanKeys = new Set<string>();
  const validated: TaskProposal[] = [];
  const ambiguousQuestions: string[] = [];

  const capped = candidates.slice(0, MAX_SPLIT_PROPOSALS);
  for (let i = 0; i < capped.length; i += 1) {
    const item = capped[i];
    if (!item) continue;

    let resolvedSpan: [number, number] | null = null;
    if (
      item.sourceSpan &&
      Number.isInteger(item.sourceSpan[0]) &&
      Number.isInteger(item.sourceSpan[1]) &&
      item.sourceSpan[0] >= 0 &&
      item.sourceSpan[1] > item.sourceSpan[0] &&
      item.sourceSpan[1] <= totalCodePoints
    ) {
      const sliced = codePointSlice(source, item.sourceSpan[0], item.sourceSpan[1]);
      if (sliced.trim() === item.sourceExcerpt.trim() && sliced.length > 0) {
        resolvedSpan = [item.sourceSpan[0], item.sourceSpan[1]];
      }
    }

    if (!resolvedSpan && item.sourceExcerpt.trim()) {
      resolvedSpan =
        findCodePointSpan(source, item.sourceExcerpt.trim(), searchCursorCp) ??
        findCodePointSpan(source, item.sourceExcerpt.trim(), 0);
    }

    if (!resolvedSpan) {
      continue;
    }

    const spanKey = `${resolvedSpan[0]}:${resolvedSpan[1]}`;
    if (usedSpanKeys.has(spanKey)) {
      continue;
    }

    const verifiedExcerpt = codePointSlice(source, resolvedSpan[0], resolvedSpan[1]);
    if (isNegatedOrCompletedClause(verifiedExcerpt)) {
      continue;
    }

    usedSpanKeys.add(spanKey);
    searchCursorCp = Math.max(searchCursorCp, resolvedSpan[1]);

    // Guard against deadline transfer across unrelated clauses
    let safeDueDate: string | null = item.dueDate ?? null;
    let safeDueReason: string | null = item.dueReason ?? null;

    if (!clauseContainsTemporalToken(verifiedExcerpt)) {
      safeDueDate = null;
      safeDueReason = null;
    } else {
      const deterministicDeadline = extractClauseDeadline(
        verifiedExcerpt,
        item.skill,
        referenceDateIso
      );
      if (deterministicDeadline.ambiguousQuestion) {
        safeDueDate = null;
        safeDueReason = null;
        ambiguousQuestions.push(deterministicDeadline.ambiguousQuestion);
      } else if (deterministicDeadline.dueDate) {
        safeDueDate = deterministicDeadline.dueDate;
        safeDueReason = safeDueReason || deterministicDeadline.dueReason;
      } else if (safeDueDate && !/^\d{4}-\d{2}-\d{2}$/.test(safeDueDate)) {
        safeDueDate = null;
        safeDueReason = null;
      }
    }

    // Ground quote fields deterministically from the verbatim excerpt so totals & corrections are exact
    let enrichedHint: Record<string, unknown> | undefined = item.structuredHint
      ? { ...item.structuredHint }
      : undefined;
    if (item.skill === "quote") {
      // Never accept model-only amounts, recipients or tax choices.
      const parsedQuote = parseQuotePrompt(verifiedExcerpt);
      const clientName =
        parsedQuote.clientName ||
        extractCapitalizedRecipient(verifiedExcerpt);
      enrichedHint = {
        ...(clientName ? { clientName } : {}),
        ...(parsedQuote.items && parsedQuote.items.length > 0 ? { items: parsedQuote.items } : {}),
        ...(typeof parsedQuote.orderDiscountPaise === "number"
          ? { orderDiscountPaise: parsedQuote.orderDiscountPaise }
          : {}),
        ...(parsedQuote.taxMode ? { taxMode: parsedQuote.taxMode } : {}),
        ...(parsedQuote.gstPercent !== undefined ? { gstPercent: parsedQuote.gstPercent } : {}),
      };
    }

    validated.push({
      id: `prop_${validated.length + 1}`,
      title: item.title.trim() || verifiedExcerpt,
      mode: item.mode,
      skill: item.skill,
      outcome: item.outcome,
      dueDate: safeDueDate,
      dueReason: safeDueDate ? safeDueReason : null,
      sourceSpan: resolvedSpan,
      sourceExcerpt: verifiedExcerpt,
      missingFields: item.missingFields ?? [],
      nextQuestion: item.nextQuestion ?? null,
      duplicateOfTitle: null,
      selected: true,
      ...(enrichedHint ? { structuredHint: enrichedHint } : {}),
    });
  }

  if (validated.length === 0) {
    return interpretCaptureDeterministic(source, {
      ...options,
      referenceDateIso,
      timeZone,
      requestId,
    });
  }

  const lastValidated = validated[validated.length - 1];
  let overflowRemainderText: string | null = null;
  if (candidates.length > MAX_SPLIT_PROPOSALS && lastValidated) {
    const rem = codePointSlice(source, lastValidated.sourceSpan[1]).trim();
    overflowRemainderText = rem || null;
  }

  return {
    source,
    referenceDateIso,
    timeZone,
    proposals: assignDuplicateMarkers(validated, options.existingTaskTitles),
    overflowRemainderText,
    ambiguousDateQuestion: ambiguousQuestions[0] ?? null,
    usedProvider: "sarvam-105b",
    requestId,
  };
}
