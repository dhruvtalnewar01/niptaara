import type { DiscrepancyFlag, ExtractedDoc } from "@/types/case";

export type AmountRole =
  | "current_total"
  | "prior_total"
  | "baseline"
  | "disputed_portion"
  | "line_charge"
  | "unknown";

export interface AmountCandidate {
  value: number;
  paise: number;
  rawText: string;
  start: number;
  end: number;
  isExplicitCurrency: boolean;
  isBaselineContext: boolean;
  role: AmountRole;
}

interface ParsedCalendarDate {
  year: number;
  month: number;
  day: number;
  iso: string;
  rawText: string;
  hasExplicitDueContext: boolean;
  hasNonDueEventContext: boolean;
}

interface IdCandidate {
  value: string;
  kind: "account" | "invoice" | "unknown";
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  "जनवरी": 1,
  "फरवरी": 2,
  "मार्च": 3,
  "अप्रैल": 4,
  "मई": 5,
  "जून": 6,
  "जुलाई": 7,
  "अगस्त": 8,
  "सितंबर": 9,
  "सितम्बर": 9,
  "अक्टूबर": 10,
  "नवंबर": 11,
  "नवम्बर": 11,
  "दिसंबर": 12,
  "दिसम्बर": 12,
};

const MULTIPLIER_MAP: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  hazar: 1_000,
  hazaar: 1_000,
  "हजार": 1_000,
  "हज़ार": 1_000,
  lac: 100_000,
  lakh: 100_000,
  lakhs: 100_000,
  "लाख": 100_000,
};

const BILLING_KEYWORD_REGEX =
  /(?:bill|billed|billing|charge|charged|charges|overcharge|overcharged|amount|total|payable|paid|pay|deducted|deduction|dispute|disputed|claim|claimed|refund|debited|debit|fine|penalty|fee|invoice|statement|ka\s+bill|बिल|बिलाची|रक्कम|राशि|दावा|कटे|काटे|शुल्क|पैसा|पैसे)/i;

const BASELINE_CONTEXT_REGEX =
  /(?:approved|admissible|sanctioned|settled|undisputed|usually|normally|regular\s+plan|base\s+plan|monthly\s+plan|expected|should\s+be|instead\s+of|earlier\s+paid)/i;

const PRIOR_TOTAL_CONTEXT_REGEX =
  /(?:last\s+month|previous\s+month|prior\s+month|last\s+bill|previous\s+bill|earlier\s+bill|prior\s+period|last\s+cycle|pichle\s+mahine|pichla\s+bill|पिछले\s+महीने|पिछला\s+बिल)/iu;

const CURRENT_TOTAL_CONTEXT_REGEX =
  /(?:(?:my|the|current|full|whole|overall|net|grand)\s+(?:bill\s+)?total|(?:bill|invoice|statement)\s+total|total\s+(?:bill|amount|due|payable)|total\s+(?:is|was|comes\s+to|of)|bill\s+is\s+(?:rs\.?|inr|₹)?\s*$|कुल\s*बिल|पूरा\s*बिल|टोटल\s*बिल)/iu;

const DISPUTED_PORTION_CONTEXT_REGEX =
  /(?:i\s+dispute|disputing|disputed\s+(?:amount|charge|portion|fee|part)|questioning|contesting|overcharged\s+by|extra\s+charge\s+of|wrongly\s+added|unconsented\s+[\w\s-]{0,25}|disallowed)/iu;

const LINE_CHARGE_AFTER_REGEX =
  /^\s*(?:plan\s+charge|roaming\s+charge|addon|add-on|vas\s+charge|pack\s+charge|fee\s+charge|line\s+item|including\s+tax|plus\s+tax|before\s+tax|excluding\s+tax)/iu;

const DUE_DATE_CONTEXT_REGEX =
  /(?:due\s*date|due\s+on|due\s+by|last\s+date|deadline|pay\s+by|payable\s+by|payment\s+date|respond\s+by|response\s+date|अंतिम\s+तिथि|देय\s+तिथि|ड्यू\s+डेट)/i;

const NON_DUE_EVENT_CONTEXT_REGEX =
  /(?:transaction\s+(?:date|on)|debited\s+on|admitted\s+on|discharged\s+on|hospitalized\s+on|billing\s+period|from\s+|period\s+)/i;

function normalizeIndicDigits(text: string): string {
  const indicZero = 0x0966;
  return text.replace(/[\u0966-\u096F]/g, (ch) =>
    String(ch.charCodeAt(0) - indicZero)
  );
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDocIsoDate(raw: string | null | undefined): ParsedCalendarDate | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidCalendarDate(year, month, day)) {
      return {
        year,
        month,
        day,
        iso: formatIsoDate(year, month, day),
        rawText: trimmed,
        hasExplicitDueContext: true,
        hasNonDueEventContext: false,
      };
    }
  }

  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    if (isValidCalendarDate(year, month, day)) {
      return {
        year,
        month,
        day,
        iso: formatIsoDate(year, month, day),
        rawText: trimmed,
        hasExplicitDueContext: true,
        hasNonDueEventContext: false,
      };
    }
  }

  const extracted = extractDatesFromText(trimmed, new Date().getUTCFullYear());
  return extracted[0] ?? null;
}

function extractDatesFromText(text: string, fallbackYear: number): ParsedCalendarDate[] {
  const normalized = normalizeIndicDigits(text);
  const results: ParsedCalendarDate[] = [];
  const seenSpans: Array<[number, number]> = [];

  const overlaps = (start: number, end: number): boolean =>
    seenSpans.some(([s, e]) => start < e && end > s);

  const pushIfValid = (
    year: number,
    month: number,
    day: number,
    start: number,
    end: number,
    rawText: string
  ): void => {
    if (overlaps(start, end) || !isValidCalendarDate(year, month, day)) return;
    const prefix = normalized.slice(Math.max(0, start - 45), start);
    const hasExplicitDueContext = DUE_DATE_CONTEXT_REGEX.test(prefix);
    const hasNonDueEventContext = NON_DUE_EVENT_CONTEXT_REGEX.test(prefix);
    seenSpans.push([start, end]);
    results.push({
      year,
      month,
      day,
      iso: formatIsoDate(year, month, day),
      rawText,
      hasExplicitDueContext,
      hasNonDueEventContext,
    });
  };

  // 1. YYYY-MM-DD or YYYY/MM/DD
  const isoRe = /\b(20\d{2}|19\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g;
  for (const m of normalized.matchAll(isoRe)) {
    const idx = m.index ?? 0;
    pushIfValid(Number(m[1]), Number(m[2]), Number(m[3]), idx, idx + m[0].length, m[0]);
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyRe = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g;
  for (const m of normalized.matchAll(dmyRe)) {
    const idx = m.index ?? 0;
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let yr = Number(m[3]);
    if (yr < 100) yr += yr < 50 ? 2000 : 1900;

    // Indian standard DD/MM/YYYY; fall back to MM/DD/YYYY only if p2 > 12 and p1 <= 12
    const day = p2 > 12 && p1 <= 12 ? p2 : p1;
    const month = p2 > 12 && p1 <= 12 ? p1 : p2;
    pushIfValid(yr, month, day, idx, idx + m[0].length, m[0]);
  }

  // 3. DD Month [YYYY] (e.g., 15 March, 15th Aug 2026, 25 अगस्त)
  const monthNamesPattern = Object.keys(MONTH_MAP).join("|");
  const dayFirstRe = new RegExp(
    `(?:^|[^\\p{L}\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthNamesPattern})(?:[,\\s]+(\\d{4}))?(?=$|[^\\p{L}\\d])`,
    "giu"
  );
  for (const m of normalized.matchAll(dayFirstRe)) {
    const fullIdx = m.index ?? 0;
    const leadingOffset = m[0].search(/\d/);
    const start = fullIdx + Math.max(0, leadingOffset);
    const end = fullIdx + m[0].length;
    const day = Number(m[1]);
    const month = MONTH_MAP[m[2].toLowerCase()];
    const year = m[3] ? Number(m[3]) : fallbackYear;
    if (month) {
      pushIfValid(year, month, day, start, end, m[0].trim());
    }
  }

  // 4. Month DD[, YYYY] (e.g., March 15, August 25, 2026)
  const monthFirstRe = new RegExp(
    `(?:^|[^\\p{L}\\d])(${monthNamesPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(\\d{4}))?(?=$|[^\\p{L}\\d])`,
    "giu"
  );
  for (const m of normalized.matchAll(monthFirstRe)) {
    const fullIdx = m.index ?? 0;
    const leadingOffset = m[0].search(/[\p{L}]/u);
    const start = fullIdx + Math.max(0, leadingOffset);
    const end = fullIdx + m[0].length;
    const month = MONTH_MAP[m[1].toLowerCase()];
    const day = Number(m[2]);
    const year = m[3] ? Number(m[3]) : fallbackYear;
    if (month) {
      pushIfValid(year, month, day, start, end, m[0].trim());
    }
  }

  return results;
}

function maskNonAmountSpans(text: string): string {
  let masked = text;

  // Mask structured alphanumeric IDs (e.g., INV-MH-2026-0847291, UTR-634819204512)
  masked = masked.replace(/\b[A-Za-z]{2,}[-/][A-Za-z0-9-/]+\b/g, (s) => " ".repeat(s.length));

  // Mask ISO and DD/MM/YYYY dates
  masked = masked.replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, (s) => " ".repeat(s.length));
  masked = masked.replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, (s) => " ".repeat(s.length));

  // Mask Month-Year, Day-Month-Year, or Month-Day-Year spans cleanly without splitting years
  const monthNamesPattern = Object.keys(MONTH_MAP).join("|");
  masked = masked.replace(
    new RegExp(
      `(^|[^\\p{L}\\d])((?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?)?(?:${monthNamesPattern})(?:[,\\s]+(?:19|20)\\d{2}(?=$|[^\\p{L}\\d])|\\s+\\d{1,2}(?:st|nd|rd|th)?(?=$|[^\\p{L}\\d])(?:[,\\s]+(?:19|20)\\d{2}(?=$|[^\\p{L}\\d]))?)?)(?=$|[^\\p{L}\\d])`,
      "giu"
    ),
    (_match, lead: string, datePart: string) => `${lead}${" ".repeat(datePart.length)}`
  );

  // Mask percentages and time values
  masked = masked.replace(/\b\d+(?:\.\d+)?\s*(?:%|percent|per\s+cent|प्रतिशत)\b/giu, (s) =>
    " ".repeat(s.length)
  );
  masked = masked.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, (s) => " ".repeat(s.length));

  // Mask explicit durations like "30 days", "15 din"
  masked = masked.replace(
    /\b\d+(?:\.\d+)?\s*(?:days?|hrs?|hours?|mins?|minutes?|months?|years?|din|mahine|saal|दिन|महीने|साल)\b/giu,
    (s) => " ".repeat(s.length)
  );

  return masked;
}

function parseNumericToken(numStr: string, multWord?: string, extraUnits?: string): number | null {
  const cleaned = numStr.replace(/,/g, "");
  const base = Number(cleaned);
  if (!Number.isFinite(base) || base <= 0) return null;

  let value = base;
  if (multWord) {
    const mult = MULTIPLIER_MAP[multWord.toLowerCase()];
    if (mult) {
      value *= mult;
    }
  }
  if (extraUnits) {
    const extra = Number(extraUnits);
    if (Number.isFinite(extra) && extra >= 0 && extra < 1000) {
      value += extra;
    }
  }
  return value;
}

function extractAmountsFromVoice(transcript: string): AmountCandidate[] {
  const normalized = normalizeIndicDigits(transcript);
  const masked = maskNonAmountSpans(normalized);
  const candidates: AmountCandidate[] = [];
  const occupied: Array<[number, number]> = [];

  const overlaps = (start: number, end: number): boolean =>
    occupied.some(([s, e]) => start < e && end > s);

  const addCandidate = (
    value: number | null,
    rawText: string,
    start: number,
    end: number,
    isExplicitCurrency: boolean
  ): void => {
    if (value === null || !Number.isFinite(value) || value <= 0) return;
    if (overlaps(start, end)) return;

    const sentenceStart = Math.max(
      0,
      normalized.lastIndexOf(".", Math.max(0, start - 1)) + 1,
      normalized.lastIndexOf("।", Math.max(0, start - 1)) + 1,
      normalized.lastIndexOf("\n", Math.max(0, start - 1)) + 1
    );
    const sentenceEndCandidates = [
      normalized.indexOf(".", end),
      normalized.indexOf("।", end),
      normalized.indexOf("\n", end),
    ].filter((idx) => idx !== -1);
    const sentenceEnd =
      sentenceEndCandidates.length > 0
        ? Math.min(...sentenceEndCandidates)
        : normalized.length;

    const beforeCtx = normalized.slice(Math.max(sentenceStart, start - 48), start);
    const afterCtx = normalized.slice(end, Math.min(sentenceEnd, end + 36));
    const clauseBefore = normalized.slice(sentenceStart, start);

    const isBaselineContext = BASELINE_CONTEXT_REGEX.test(beforeCtx);
    let role: AmountRole = "unknown";

    if (PRIOR_TOTAL_CONTEXT_REGEX.test(clauseBefore) || PRIOR_TOTAL_CONTEXT_REGEX.test(afterCtx)) {
      role = "prior_total";
    } else if (isBaselineContext) {
      role = "baseline";
    } else if (
      DISPUTED_PORTION_CONTEXT_REGEX.test(beforeCtx) ||
      LINE_CHARGE_AFTER_REGEX.test(afterCtx)
    ) {
      role = LINE_CHARGE_AFTER_REGEX.test(afterCtx) && !DISPUTED_PORTION_CONTEXT_REGEX.test(beforeCtx)
        ? "line_charge"
        : "disputed_portion";
    } else if (
      CURRENT_TOTAL_CONTEXT_REGEX.test(beforeCtx) ||
      /(?:कुल\s*बिल|पूरा\s*बिल)/iu.test(clauseBefore)
    ) {
      role = "current_total";
    }

    occupied.push([start, end]);
    candidates.push({
      value,
      paise: Math.round(value * 100),
      rawText: rawText.trim(),
      start,
      end,
      isExplicitCurrency,
      isBaselineContext,
      role,
    });
  };

  // 1. Prefix currency: ₹4,299 / Rs. 4,299 / INR 18,450 / Rs 4 hazaar 300
  const prefixCurrencyRe =
    /(?:₹|rs\.?|inr|rupees?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\s*(lakh|lac|लाख|hazaar|hazar|thousand|हज़ार|हजार|k)(?![A-Za-z0-9_\u0900-\u097F])(?:\s+(\d{1,3}))?)?/giu;
  for (const m of masked.matchAll(prefixCurrencyRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const val = parseNumericToken(m[1], m[2], m[3]);
    addCandidate(val, m[0], start, end, true);
  }

  // 2. Suffix currency: 4,299 rupees / 48 hazaar rupaye / 18.5k ₹ / 4299 रुपये
  const suffixCurrencyRe =
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\s*(lakh|lac|लाख|hazaar|hazar|thousand|हज़ार|हजार|k)(?![A-Za-z0-9_\u0900-\u097F])(?:\s+(\d{1,3}))?)?\s*(?:₹|rs\.?|inr|rupees?|rupaye|रुपये|रुपए|रूपये|रुपया)\b/giu;
  for (const m of masked.matchAll(suffixCurrencyRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const val = parseNumericToken(m[1], m[2], m[3]);
    addCandidate(val, m[0], start, end, true);
  }

  // 3. Magnitude words near billing context even without "rupees": e.g., "bill is 48 hazaar" / "charged 18.5k"
  const magnitudeRe =
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(lakh|lac|लाख|hazaar|hazar|thousand|हज़ार|हजार|k)(?![A-Za-z0-9_\u0900-\u097F])(?:\s+(\d{1,3}))?/giu;
  for (const m of masked.matchAll(magnitudeRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlaps(start, end)) continue;
    const contextWindow = normalized.slice(
      Math.max(0, start - 45),
      Math.min(normalized.length, end + 45)
    );
    if (BILLING_KEYWORD_REGEX.test(contextWindow)) {
      const val = parseNumericToken(m[1], m[2], m[3]);
      addCandidate(val, m[0], start, end, false);
    }
  }

  // 4. Plain numeric amounts near billing keywords (e.g., "bill is 6,500", "charged 5200", "बिलाची रक्कम 4500")
  const plainNumRe = /\b([0-9]{2,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[0-9]{2,7}(?:\.[0-9]{1,2})?)\b/g;
  for (const m of masked.matchAll(plainNumRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlaps(start, end)) continue;

    const rawDigitsOnly = m[1].replace(/,/g, "");
    // Skip uncommaed 8+ digit numbers (likely phone numbers or numeric account IDs)
    if (!m[1].includes(",") && rawDigitsOnly.split(".")[0].length >= 8) {
      continue;
    }

    const val = parseNumericToken(m[1]);
    if (val === null || val < 10) continue;

    const before = normalized.slice(Math.max(0, start - 35), start);
    const after = normalized.slice(end, Math.min(normalized.length, end + 35));

    // Skip numbers immediately tied to account/invoice/policy/card/ref labels
    if (
      /(?:account|a\/c|subscriber|consumer|policy|invoice|utr|rrn|ref|id|card|number|no\.?)\s*(?:is|was|ending(?:\s+(?:in|with))?|:|#|-)?\s*$/i.test(
        before
      ) ||
      /(?:ending\s+(?:in|with)|last\s+(?:4|four)\s+digits(?:\s+(?:are|is|of))?)\s*$/i.test(
        before
      )
    ) {
      continue;
    }

    // Skip standalone plausible years unless preceded by explicit currency/amount predicate
    const intVal = Math.trunc(val);
    if (!m[1].includes(",") && intVal >= 1990 && intVal <= 2035) {
      const strongYearPhrase = /\b(?:year|in|of|since|from)\s*$/i.test(before);
      const explicitAmountPredicate = /(?:amount|rs|inr|rupees|charged|billed|bill\s+(?:is|of))\s*$/i.test(before);
      if (strongYearPhrase || !explicitAmountPredicate) {
        continue;
      }
    }

    if (BILLING_KEYWORD_REGEX.test(before) || BILLING_KEYWORD_REGEX.test(after)) {
      addCandidate(val, m[0], start, end, false);
    }
  }

  return candidates;
}

function normalizeId(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function idsMatch(spoken: string, documentId: string): boolean {
  const s = normalizeId(spoken);
  const d = normalizeId(documentId);
  if (!s || !d) return false;
  if (s === d) return true;

  // Handle masked card/account formats like XXXXXX9104 vs 9104 or XXXX7412
  const sDigits = s.replace(/^X+/, "");
  const dDigits = d.replace(/^X+/, "");
  if (sDigits.length >= 4 && dDigits.length >= 4) {
    if (d.includes("X") && dDigits.endsWith(sDigits)) return true;
    if (s.includes("X") && sDigits.endsWith(dDigits)) return true;
  }

  return false;
}

function isLikelyIdToken(token: string): boolean {
  const clean = token.trim();
  if (clean.length < 5) return false;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(clean)) return false;
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(clean)) return false;
  if (/^(?:RS|INR)\d+/i.test(clean)) return false;

  const digitCount = (clean.match(/\d/g) ?? []).length;
  const hasLetters = /[A-Za-z]/.test(clean);
  if (hasLetters) {
    // Exclude statutory acronyms like CPA2019 or Sec2019
    if (/^(?:CPA|TRAI|IRDAI|RBI|SEC|ACT)[-/]?\d{4}$/i.test(clean)) return false;
    return digitCount >= 2;
  }
  return digitCount >= 5;
}

const CURRENCY_OR_UNIT_FOLLOW_REGEX =
  /^\s*(?:₹|rs\.?|inr|rupees?|rupaye|रुपये|रुपए|रूपये|रुपया|lakh|lac|लाख|hazaar|hazar|thousand|हज़ार|हजार|k\b|days?|months?|years?|din|mahine|saal)/iu;

function extractIdsFromVoice(transcript: string): IdCandidate[] {
  const normalized = normalizeIndicDigits(transcript);
  const results: IdCandidate[] = [];
  const seen = new Set<string>();

  const pushId = (
    raw: string,
    kind: IdCandidate["kind"],
    matchEndIndex: number,
    hadExplicitIdLabel: boolean
  ): void => {
    const cleaned = raw.replace(/[.,;:!?)]+$/, "").trim();
    if (!isLikelyIdToken(cleaned)) return;

    const trailing = normalized.slice(matchEndIndex, matchEndIndex + 24);
    if (CURRENCY_OR_UNIT_FOLLOW_REGEX.test(trailing)) return;

    const hasLetters = /[A-Za-z]/.test(cleaned);
    if (!hasLetters && (!hadExplicitIdLabel || cleaned.length < 6)) {
      return;
    }

    const key = `${kind}:${normalizeId(cleaned)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ value: cleaned, kind });
  };

  // Explicit Account / Policy / Subscriber ID context
  const accountRe =
    /(?:account|a\/c|subscriber|consumer|policy|folio|customer|cust|card|khata|खाता|पॉलिसी)\s*(no\.?|number|id|ref(?:erence)?|code|#|:)?\s*(?:is|hai|:|-)?\s*([A-Z0-9][A-Z0-9\-\/]{3,30}[0-9][A-Z0-9\-\/]*)/giu;
  for (const m of normalized.matchAll(accountRe)) {
    const endIdx = (m.index ?? 0) + m[0].length;
    pushId(m[2], "account", endIdx, Boolean(m[1]));
  }

  // Explicit Invoice / UTR / Claim / Reference ID context
  const invoiceRe =
    /(?:invoice|bill\s*(?:no\.?|number|id)|ref(?:erence)?|utr|rrn|claim|docket|txn|receipt|बिल\s*नंबर|क्लेम)\s*(no\.?|number|id|ref(?:erence)?|code|#|:)?\s*(?:is|hai|:|-)?\s*([A-Z0-9][A-Z0-9\-\/]{3,30}[0-9][A-Z0-9\-\/]*)/giu;
  for (const m of normalized.matchAll(invoiceRe)) {
    const endIdx = (m.index ?? 0) + m[0].length;
    pushId(m[2], "invoice", endIdx, Boolean(m[1]));
  }

  // Structured hyphenated/slashed alphanumeric tokens (e.g., INV-MH-2026-0847291, AIR-POST-9820411782)
  const structuredRe = /\b([A-Z]{2,}(?:[-/][A-Z0-9]+)+)\b/g;
  for (const m of normalized.matchAll(structuredRe)) {
    const token = m[1];
    if (!/\d/.test(token) || token.length < 6) continue;
    const upper = token.toUpperCase();
    let kind: IdCandidate["kind"] = "unknown";
    if (/^(?:INV|UTR|CLM|TXN|REF|BIL|DOC|RRN)/.test(upper)) {
      kind = "invoice";
    } else if (/^(?:POL|ACC|SUB|CON|AIR|HDFC|ICICI|SBI|SH|AC)/.test(upper)) {
      kind = "account";
    }
    const alreadyCaptured = results.some((r) => normalizeId(r.value) === normalizeId(token));
    if (!alreadyCaptured) {
      const endIdx = (m.index ?? 0) + m[0].length;
      pushId(token, kind, endIdx, true);
    }
  }

  return results;
}

function matchesAnyLineItem(
  amount: number,
  lineItems: ExtractedDoc["lineItems"]
): boolean {
  for (const item of lineItems) {
    if (!Number.isFinite(item.amountInr) || item.amountInr <= 0) continue;
    const diff = Math.abs(amount - item.amountInr);
    const tolerance = Math.max(1, item.amountInr * 0.01);
    if (diff <= tolerance && diff < 10) {
      return true;
    }
    if (diff <= item.amountInr * 0.01) {
      return true;
    }
  }
  return false;
}

export function toPaise(amountInr: number): number {
  return Math.round(amountInr * 100);
}

function amountDiffersFromDoc(
  spokenAmount: number,
  docAmount: number,
  strictCurrentTotal = false
): boolean {
  const paiseDiff = Math.abs(toPaise(spokenAmount) - toPaise(docAmount));
  if (strictCurrentTotal) {
    // Explicit "my total is X" must match within 5 paise
    return paiseDiff > 5;
  }
  const absDiff = Math.abs(spokenAmount - docAmount);
  const relDiff = docAmount > 0 ? absDiff / docAmount : 1;
  return relDiff > 0.01 || absDiff >= 1;
}

export function extractClassifiedAmounts(transcript: string): AmountCandidate[] {
  return extractAmountsFromVoice(transcript);
}

/**
 * Deterministic cross-modal verifier comparing extracted document fields
 * against spoken voice transcript values (amounts, dates, and identifiers).
 */
export function verifyCrossModalDiscrepancies(
  doc: ExtractedDoc,
  voiceTranscript: string
): DiscrepancyFlag[] {
  const flags: DiscrepancyFlag[] = [];
  const transcript = voiceTranscript?.trim() ?? "";

  const idCandidates = transcript ? extractIdsFromVoice(transcript) : [];
  const spokenAccountCandidate =
    idCandidates.find((c) => c.kind === "account")?.value ?? null;
  const spokenInvoiceCandidate =
    idCandidates.find((c) => c.kind === "invoice")?.value ?? null;

  const docAccount = doc.accountOrPolicyId?.trim() ?? "";
  const docInvoice = doc.invoiceOrRefNo?.trim() ?? "";

  // 1. Account / Policy ID verification
  if (!docAccount) {
    flags.push({
      code: "MISSING_ACCOUNT_ID",
      severity: "warning",
      field: "accountOrPolicyId",
      voiceValue: spokenAccountCandidate,
      documentValue: null,
      explanation: spokenAccountCandidate
        ? `Document is missing Account/Policy ID; voice transcript supplied "${spokenAccountCandidate}". Confirm before dispatch.`
        : "Mandatory Account or Policy ID could not be extracted from the document.",
    });
  } else if (transcript) {
    const conflictingAcc = idCandidates.find(
      (c) =>
        c.kind === "account" &&
        !idsMatch(c.value, docAccount) &&
        (!docInvoice || !idsMatch(c.value, docInvoice))
    );
    if (conflictingAcc) {
      flags.push({
        code: "MISSING_ACCOUNT_ID",
        severity: "blocking",
        field: "accountOrPolicyId",
        voiceValue: conflictingAcc.value,
        documentValue: docAccount,
        explanation: `Account/Policy ID stated in voice ("${conflictingAcc.value}") conflicts with document value ("${docAccount}").`,
      });
    }
  }

  // 2. Invoice / Reference Number verification
  if (!docInvoice) {
    flags.push({
      code: "MISSING_INVOICE_NO",
      severity: "warning",
      field: "invoiceOrRefNo",
      voiceValue: spokenInvoiceCandidate,
      documentValue: null,
      explanation: spokenInvoiceCandidate
        ? `Document is missing Invoice/Reference number; voice transcript supplied "${spokenInvoiceCandidate}". Confirm before dispatch.`
        : "Mandatory Invoice, UTR, or Claim Reference number could not be extracted from the document.",
    });
  } else if (transcript) {
    const conflictingInv = idCandidates.find(
      (c) =>
        c.kind === "invoice" &&
        !idsMatch(c.value, docInvoice) &&
        (!docAccount || !idsMatch(c.value, docAccount))
    );
    if (conflictingInv) {
      flags.push({
        code: "MISSING_INVOICE_NO",
        severity: "blocking",
        field: "invoiceOrRefNo",
        voiceValue: conflictingInv.value,
        documentValue: docInvoice,
        explanation: `Invoice/Reference ID stated in voice ("${conflictingInv.value}") conflicts with document value ("${docInvoice}").`,
      });
    }
  }

  if (!transcript) {
    return flags;
  }

  // 3. Cross-modal rupee amount verification (guarding missing/null doc.billedAmountInr cleanly)
  const hasValidDocAmount =
    doc.billedAmountInr !== null &&
    typeof doc.billedAmountInr === "number" &&
    Number.isFinite(doc.billedAmountInr) &&
    doc.billedAmountInr > 0;

  if (hasValidDocAmount && doc.billedAmountInr !== null) {
    const docAmount = doc.billedAmountInr;
    const spokenAmounts = extractAmountsFromVoice(transcript);

    const voiceConfirmedDocTotal = spokenAmounts.some(
      (c) =>
        c.role !== "prior_total" &&
        !amountDiffersFromDoc(c.value, docAmount, c.role === "current_total")
    );

    const conflictingTotals = spokenAmounts.filter((candidate) => {
      if (!candidate.isExplicitCurrency) {
        if (
          (docAccount && idsMatch(candidate.rawText, docAccount)) ||
          (docInvoice && idsMatch(candidate.rawText, docInvoice))
        ) {
          return false;
        }
      }

      // Prior-period totals ("Last month it was Rs. 1,178.82") are never current total mismatches
      if (candidate.role === "prior_total") {
        return false;
      }

      // Explicit current-total claims ("My bill total is Rs. 999" or "My total is Rs. 4,300")
      // MUST match doc.billedAmountInr strictly, even if equal to a single line item!
      if (candidate.role === "current_total") {
        return amountDiffersFromDoc(candidate.value, docAmount, true);
      }

      if (!amountDiffersFromDoc(candidate.value, docAmount, false)) return false;

      // Explicit disputed subset or line charge when total is confirmed (or subset <= docAmount)
      if (
        (candidate.role === "disputed_portion" || candidate.role === "line_charge") &&
        (voiceConfirmedDocTotal || matchesAnyLineItem(candidate.value, doc.lineItems))
      ) {
        return false;
      }

      if (matchesAnyLineItem(candidate.value, doc.lineItems)) return false;
      if (candidate.isBaselineContext && voiceConfirmedDocTotal) return false;
      return true;
    });

    if (conflictingTotals.length > 0) {
      const primary =
        conflictingTotals.find((c) => c.isExplicitCurrency) ?? conflictingTotals[0];
      const absDiff = Math.abs(primary.value - docAmount);
      const pctDiff = ((absDiff / docAmount) * 100).toFixed(1);

      flags.push({
        code: "AMOUNT_MISMATCH",
        severity: "blocking",
        field: "billedAmountInr",
        voiceValue: String(primary.value),
        documentValue: String(docAmount),
        explanation: `Spoken amount (${primary.rawText} -> INR ${primary.value.toLocaleString("en-IN")}) differs from extracted document total (INR ${docAmount.toLocaleString("en-IN")}) by INR ${absDiff.toLocaleString("en-IN")} (${pctDiff}%).`,
      });
    }
  }

  // 4. Cross-modal due date verification (guarding missing/null dueDateIso and providerName cleanly)
  const docDate = parseDocIsoDate(doc.dueDateIso);
  if (docDate) {
    const periodAndLineDates = new Set<string>();
    const auxiliaryTexts = [
      doc.billingPeriod ?? "",
      ...doc.lineItems.map((li) => li.description),
    ];
    for (const aux of auxiliaryTexts) {
      if (!aux.trim()) continue;
      for (const parsedAux of extractDatesFromText(aux, docDate.year)) {
        periodAndLineDates.add(parsedAux.iso);
      }
    }

    const spokenDates = extractDatesFromText(transcript, docDate.year);
    const conflictingDate = spokenDates.find((candidate) => {
      if (candidate.iso === docDate.iso) return false;
      if (candidate.hasExplicitDueContext) return true;
      if (candidate.hasNonDueEventContext) return false;
      if (periodAndLineDates.has(candidate.iso)) return false;
      return true;
    });

    if (conflictingDate) {
      flags.push({
        code: "DATE_CONFLICT",
        severity: "blocking",
        field: "dueDateIso",
        voiceValue: conflictingDate.iso,
        documentValue: docDate.iso,
        explanation: `Date mentioned in voice ("${conflictingDate.rawText}" -> ${conflictingDate.iso}) conflicts with document due date (${docDate.iso}).`,
      });
    }
  }

  return flags;
}
