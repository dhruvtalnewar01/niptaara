import type {
  QuoteComputation,
  QuoteInputData,
  QuoteLineItem,
  TaskArtifact,
  TaskRecord,
} from "@/types/task";
import { computeContentDigest } from "@/lib/tasks/state-machine";

/**
 * Parses a rupee string (e.g. "1,250", "₹2,644.07", "250.5") into exact integer paise
 * without floating-point rounding drift.
 */
export function parseInrToPaise(raw: string): number | null {
  const cleaned = raw
    .replace(/[₹,\s]/g, "")
    .replace(/^(?:rs\.?|inr)/i, "")
    .trim();
  if (!cleaned) return null;

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;

  const rupees = Number(match[1]);
  const fracStr = (match[2] ?? "").padEnd(2, "0");
  const paisePart = Number(fracStr);

  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(paisePart)) {
    return null;
  }

  const totalPaise = rupees * 100 + paisePart;
  return Number.isSafeInteger(totalPaise) ? totalPaise : null;
}

/**
 * Formats integer paise in Indian number grouping (`en-IN`), e.g. `350000 -> "₹3,500"`, `264407 -> "₹2,644.07"`.
 */
export function formatPaiseInr(paise: number): string {
  if (!Number.isFinite(paise)) {
    return "₹0";
  }
  const rounded = Math.trunc(paise);
  const sign = rounded < 0 ? "-" : "";
  const absPaise = Math.abs(rounded);
  const hasSubRupee = absPaise % 100 !== 0;
  const rupeesValue = absPaise / 100;

  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasSubRupee ? 2 : 0,
    maximumFractionDigits: hasSubRupee ? 2 : 0,
  }).format(rupeesValue);

  return `${sign}₹${formatted}`;
}

function capitalizeDescription(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return "Item";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const INVALID_CLIENT_NAMES = new Set([
  "for",
  "me",
  "client",
  "customer",
  "prepare",
  "send",
  "make",
  "create",
  "draft",
  "bhejna",
  "bhejni",
  "dena",
  "deni",
  "karna",
  "karni",
  "hai",
  "ko",
  "to",
  "the",
  "a",
  "an",
  "my",
  "our",
  "this",
  "that",
  "kal",
  "aaj",
  "parso",
  "parson",
  "tomorrow",
  "today",
  "tonight",
  "yesterday",
  "please",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

function normalizeSpokenNumbers(raw: string): string {
  let out = raw;
  // Convert spoken hundreds like "twelve hundred" -> "1200"
  out = out.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\s+hundred\b/gi,
    (_m, word: string) => String((NUMBER_WORDS[word.toLowerCase()] ?? 0) * 100)
  );
  // Convert spoken quantities before nouns or corrections ("three posters", "actually four", "make it four")
  out = out.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b(?=\s+(?:posters?|logos?|flyers?|banners?|hours?|hrs?|days?|pages?|slides?|designs?|items?|units?|videos?|sessions?|shirts?|cards?|brochures?|websites?)\b|(?:\s*[.,!?]|$))/gi,
    (m) => String(NUMBER_WORDS[m.toLowerCase()] ?? m)
  );
  return out;
}

function isValidClientCandidate(candidate: string): boolean {
  const words = candidate.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;
  return words.every((w) => !INVALID_CLIENT_NAMES.has(w.toLowerCase()));
}

/**
 * Parses natural-language quotation requests such as:
 * - `"Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order"`
 * - `"Mira ko quotation bhejna hai. Three posters at ₹1,200 each. Actually four."`
 * - `"Quote Asha for 1.5 hours at ₹800 per hour"`
 * - `"Quote Neha for 2 flyers at ₹500 each with 10% off"`
 * - `"Quote Asha for 2 logos at ₹2,500 each with ₹100 off each"`
 */
export function parseQuotePrompt(text: string): Partial<QuoteInputData> {
  const normalized = normalizeSpokenNumbers(text.trim()).replace(
    /\b(\d+),?\s+actually(?=\s*[.!?]|$)/gi, "actually $1"
  );
  if (!normalized) {
    return {
      currency: "INR",
      items: [],
      orderDiscountPaise: 0,
      taxMode: "unspecified",
    };
  }

  // 1. Extract client name with strict Hinglish/English precedence
  let clientName: string | undefined;
  const clientPatterns: readonly RegExp[] = [
    /\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\s+ko\s+(?:quotation|quote)\b/i,
    /\b([A-Z][a-zA-Z]+)\s+ko\s+(?:quotation|quote)\b/i,
    /\b(?:quotation|quote)\s+(?:for|to)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?=(?:\s+(?:for|on|at|with|\u2014|-|:|₹|rs\.?|inr|\d)|[.,;:]|$))/i,
    /\b(?:quotation|quote)\s+(?:for|to)\s+([A-Z][a-zA-Z]+)(?=(?:\s+(?:for|on|at|with|\u2014|-|:|₹|rs\.?|inr|\d)|[.,;:]|$))/i,
    /\b(?:quote|quotation)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?=(?:\s+(?:for|on|at|with|\u2014|-|:|₹|rs\.?|inr|\d)|[.,;:]|$))/i,
    /\b(?:quote|quotation)\s+([A-Z][a-zA-Z]+)(?=(?:\s+(?:for|on|at|with|\u2014|-|:|₹|rs\.?|inr|\d)|[.,;:]|$))/i,
    /\b([A-Z][a-zA-Z]+)['’]s\s+(?:quotation|quote)\b/i,
  ];

  for (const pattern of clientPatterns) {
    const match = pattern.exec(normalized);
    if (match?.[1] && isValidClientCandidate(match[1])) {
      clientName = match[1].trim();
      break;
    }
  }

  // 2. Detect discount clauses BEFORE line-item scanning
  let wholeOrderDiscountPaise = 0;
  let perUnitDiscountPaise = 0;
  let percentDiscount: number | null = null;
  let textWithoutDiscount = normalized;

  const pctDiscountMatch =
    /(?:with|less|minus)?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:off|discount)(?:\s+(?:on\s+)?(?:the\s+)?(?:whole\s+order|order|total|each))?/i.exec(
      normalized
    );
  if (pctDiscountMatch?.[1]) {
    const pct = Number(pctDiscountMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
      percentDiscount = pct;
      textWithoutDiscount = textWithoutDiscount.replace(pctDiscountMatch[0], " ");
    }
  }

  const fixedDiscountMatch =
    /(?:with|less|minus)\s+(?:₹|rs\.?\s*|inr\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:off|discount)(\s+(?:each|per\s+[a-zA-Z]+|apiece|the\s+whole\s+order|whole\s+order|overall|on\s+(?:the\s+)?order))?/i.exec(
      textWithoutDiscount
    ) ??
    /(?:₹|rs\.?\s*|inr\s*)([\d,]+(?:\.\d{1,2})?)\s*(?:off|discount)(\s+(?:each|per\s+[a-zA-Z]+|apiece|the\s+whole\s+order|whole\s+order|overall|on\s+(?:the\s+)?order))?/i.exec(
      textWithoutDiscount
    );

  if (fixedDiscountMatch?.[1]) {
    const parsedDiscount = parseInrToPaise(fixedDiscountMatch[1]);
    if (parsedDiscount !== null && parsedDiscount >= 0) {
      const scope = (fixedDiscountMatch[2] ?? "").toLowerCase();
      if (/\b(each|per\s+[a-z]+|apiece)\b/.test(scope)) {
        perUnitDiscountPaise = parsedDiscount;
      } else {
        wholeOrderDiscountPaise = parsedDiscount;
      }
      textWithoutDiscount = textWithoutDiscount.replace(fixedDiscountMatch[0], " ");
    }
  }

  // 3. Extract line items with decimal-safe boundaries (never matches trailing "5" in "1.5")
  const items: QuoteLineItem[] = [];
  const lineRegex =
    /(?<![.\d])(\d+(?:\.\d{1,2})?)\s+([a-zA-Z][a-zA-Z0-9\s/-]{1,42}?)\s+(?:at|@|for)\s+(?:₹|rs\.?\s*|inr\s*)?([\d,]+(?:\.\d{1,2})?)(?:\s+(each|per\s+[a-zA-Z]+|apiece))?\b/gi;

  for (const match of textWithoutDiscount.matchAll(lineRegex)) {
    const qty = Number(match[1]);
    const rawDesc = (match[2] ?? "").trim();
    const ratePaise = parseInrToPaise(match[3] ?? "");
    const unitLabel = match[4]?.trim().toLowerCase();

    if (
      Number.isFinite(qty) &&
      qty > 0 &&
      Math.round(qty * 100) > 0 &&
      rawDesc &&
      ratePaise !== null &&
      ratePaise >= 0
    ) {
      items.push({
        id: `item-${items.length + 1}`,
        description: capitalizeDescription(rawDesc),
        quantity: Number(qty.toFixed(2)),
        unitRatePaise: ratePaise,
        ...(unitLabel ? { unitLabel } : {}),
      });
    }
  }

  // 3b. Extract flat add-on items like "plus ₹750 delivery" or "plus 500 shipping"
  const addonRegex =
    /(?:plus|\+)\s+(?:₹|rs\.?\s*|inr\s*)?([\d,]+(?:\.\d{1,2})?)\s+(?:for\s+)?([a-zA-Z][a-zA-Z0-9\s/-]{1,36}?)(?=\s*(?:,|;|with|less|minus|and\s|plus|\+|\.|$))/gi;
  for (const match of textWithoutDiscount.matchAll(addonRegex)) {
    const ratePaise = parseInrToPaise(match[1] ?? "");
    const rawDesc = (match[2] ?? "").trim();
    if (
      ratePaise !== null &&
      ratePaise > 0 &&
      rawDesc &&
      !/^%?\s*gst\b/i.test(rawDesc) &&
      !/^tax\b/i.test(rawDesc)
    ) {
      items.push({
        id: `item-${items.length + 1}`,
        description: capitalizeDescription(rawDesc),
        quantity: 1,
        unitRatePaise: ratePaise,
      });
    }
  }

  // 3c. Reverse phrasing like "₹1,000 for 1 audit" or "₹2,500 for logo design"
  if (items.length === 0) {
    const reverseRegex =
      /(?:₹|rs\.?\s*|inr\s*)([\d,]+(?:\.\d{1,2})?)\s+for\s+(?:(\d+(?:\.\d{1,2})?)\s+)?([a-zA-Z][a-zA-Z0-9\s/-]{1,42}?)(?=\s*(?:,|;|with|less|minus|plus|\+|\.|$))/gi;
    for (const match of textWithoutDiscount.matchAll(reverseRegex)) {
      const ratePaise = parseInrToPaise(match[1] ?? "");
      const qty = match[2] ? Number(match[2]) : 1;
      const rawDesc = (match[3] ?? "").trim();
      if (
        Number.isFinite(qty) &&
        qty > 0 &&
        rawDesc &&
        ratePaise !== null &&
        ratePaise >= 0
      ) {
        items.push({
          id: `item-${items.length + 1}`,
          description: capitalizeDescription(rawDesc),
          quantity: Number(qty.toFixed(2)),
          unitRatePaise: ratePaise,
        });
      }
    }
  }

  // Keep a spoken quantity even when the user has not given a price yet.
  if (!items.length) {
    const partial = /\b(\d{1,5})\s+(posters?|flyers?|banners?|logos?|designs?|videos?|sessions?|shirts?|brochures?|websites?)\b/i.exec(normalized);
    if (partial && Number(partial[1]) > 0) {
      items.push({ id:"item-1", description:capitalizeDescription(partial[2]), quantity:Number(partial[1]), unitRatePaise:0 });
    }
  }

  // 4. Apply latest user quantity corrections ("Actually four", "make it 4", "change quantity to 4")
  if (items.length > 0) {
    const correctionRegex =
      /\b(?:actually|make\s+it|change(?:\s+(?:it|quantity|qty))?\s+to|instead\s+of\s+\d+(?:\.\d{1,2})?,?\s*(?:make\s+it|use)?|no,?\s*make\s+it|sorry,?\s*)\s*(\d+(?:\.\d{1,2})?)\b/gi;
    let lastCorrectedQty: number | null = null;
    for (const corr of normalized.matchAll(correctionRegex)) {
      const q = Number(corr[1]);
      if (Number.isFinite(q) && q > 0 && q <= 1_000_000) {
        lastCorrectedQty = Number(q.toFixed(2));
      }
    }
    if (lastCorrectedQty !== null) {
      items[items.length - 1] = {
        ...items[items.length - 1]!,
        quantity: lastCorrectedQty,
      };
    }
  }

  // 5. Compute exact integer-paise orderDiscountPaise from per-unit, whole-order, or percentage discount
  let subtotalPaise = 0;
  let totalQtyHundredths = 0;
  for (const item of items) {
    const qtyHundredths = Math.round(item.quantity * 100);
    totalQtyHundredths += qtyHundredths;
    subtotalPaise += Math.round((qtyHundredths * item.unitRatePaise) / 100);
  }

  let orderDiscountPaise = wholeOrderDiscountPaise;
  let discountMode: QuoteInputData["discountMode"] = "fixed_order";
  let discountValue: number | null = null;
  if (perUnitDiscountPaise > 0 && totalQtyHundredths > 0) {
    orderDiscountPaise += Math.round((totalQtyHundredths * perUnitDiscountPaise) / 100);
    if (wholeOrderDiscountPaise === 0 && percentDiscount === null) {
      discountMode = "per_unit";
      discountValue = perUnitDiscountPaise;
    }
  }
  if (percentDiscount !== null && subtotalPaise > 0) {
    const pctBasisPoints = Math.round(percentDiscount * 100);
    orderDiscountPaise += Math.round((subtotalPaise * pctBasisPoints) / 10_000);
    if (wholeOrderDiscountPaise === 0 && perUnitDiscountPaise === 0) {
      discountMode = "percent";
      discountValue = percentDiscount;
    }
  }

  // 6. Check explicit GST percentage if stated in prompt (e.g., "plus 18% GST")
  let taxMode: QuoteInputData["taxMode"] = "unspecified";
  let gstPercent: number | null = null;
  const gstMatch = /\b(\d{1,2}(?:\.\d{1,2})?)\s*%\s*gst\b/i.exec(normalized);
  if (gstMatch?.[1]) {
    const pct = Number(gstMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
      taxMode = "gst_percent";
      gstPercent = pct;
    }
  }

  return {
    ...(clientName ? { clientName } : {}),
    currency: "INR",
    items,
    orderDiscountPaise,
    discountMode,
    discountValue,
    taxMode,
    gstPercent,
  };
}

/**
 * Computes quotation totals using strict `Number.isSafeInteger` paise arithmetic.
 * Never invents tax: `taxMode === "unspecified"` yields `taxPaise: null`,
 * `isTaxSpecified: false`, `canFinalizeAsZeroTax: false`.
 */
export function computeQuoteTotals(data: QuoteInputData): QuoteComputation {
  const validationErrors: string[] = [];

  if (!data.clientName || !data.clientName.trim()) {
    validationErrors.push("Client name is required.");
  }

  if (!Array.isArray(data.items) || data.items.length === 0) {
    validationErrors.push("At least one quotation line item is required.");
  }

  let subtotalPaise = 0;
  let totalQtyHundredths = 0;

  for (let idx = 0; idx < (data.items ?? []).length; idx += 1) {
    const item = data.items[idx];
    if (!item) continue;
    const label = item.description?.trim() || `Item ${idx + 1}`;

    if (!item.description || !item.description.trim()) {
      validationErrors.push(`Line ${idx + 1} requires a description.`);
    }

    if (
      typeof item.quantity !== "number" ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > 1_000_000
    ) {
      validationErrors.push(`${label}: quantity must be a positive number.`);
      continue;
    }

    const qtyHundredths = Math.round(item.quantity * 100);
    if (Math.abs(item.quantity * 100 - qtyHundredths) > 1e-6 || qtyHundredths <= 0) {
      validationErrors.push(`${label}: quantity supports at most 2 decimal places.`);
      continue;
    }
    totalQtyHundredths += qtyHundredths;

    if (
      typeof item.unitRatePaise !== "number" ||
      !Number.isFinite(item.unitRatePaise) ||
      !Number.isSafeInteger(item.unitRatePaise) ||
      item.unitRatePaise <= 0
    ) {
      validationErrors.push(`${label}: enter a rate above zero before approving.`);
      continue;
    }

    const scaledProduct = qtyHundredths * item.unitRatePaise;
    if (!Number.isSafeInteger(scaledProduct)) {
      validationErrors.push(`${label}: line total exceeds safe integer arithmetic bounds.`);
      continue;
    }
    const linePaise = Math.round(scaledProduct / 100);
    if (!Number.isSafeInteger(linePaise) || !Number.isSafeInteger(subtotalPaise + linePaise)) {
      validationErrors.push(`${label}: line total exceeds safe integer arithmetic bounds.`);
      continue;
    }

    subtotalPaise += linePaise;
  }

  let discountPaise = 0;
  if (
    data.discountMode === "percent" &&
    typeof data.discountValue === "number" &&
    Number.isFinite(data.discountValue) &&
    data.discountValue >= 0 &&
    data.discountValue <= 100
  ) {
    const pctBasisPoints = Math.round(data.discountValue * 100);
    discountPaise = Math.round((subtotalPaise * pctBasisPoints) / 10_000);
  } else if (
    data.discountMode === "per_unit" &&
    typeof data.discountValue === "number" &&
    Number.isFinite(data.discountValue) &&
    Number.isSafeInteger(data.discountValue) &&
    data.discountValue >= 0
  ) {
    const dynamicDiscount = Math.round((totalQtyHundredths * data.discountValue) / 100);
    if (dynamicDiscount > subtotalPaise) {
      validationErrors.push("Order discount cannot exceed the subtotal.");
    }
    discountPaise = dynamicDiscount;
  } else if (
    typeof data.orderDiscountPaise !== "number" ||
    !Number.isFinite(data.orderDiscountPaise) ||
    !Number.isSafeInteger(data.orderDiscountPaise) ||
    data.orderDiscountPaise < 0
  ) {
    validationErrors.push("Order discount must be a non-negative safe integer in paise.");
  } else if (data.orderDiscountPaise > subtotalPaise) {
    validationErrors.push("Order discount cannot exceed the subtotal.");
    discountPaise = data.orderDiscountPaise;
  } else {
    discountPaise = data.orderDiscountPaise;
  }

  const netBeforeTaxPaise = Math.max(0, subtotalPaise - discountPaise);

  let taxPaise: number | null = null;
  let isTaxSpecified = false;
  let canFinalizeAsZeroTax = false;

  if (data.taxMode === "unspecified") {
    taxPaise = null;
    isTaxSpecified = false;
    canFinalizeAsZeroTax = false;
  } else if (data.taxMode === "confirmed_zero") {
    taxPaise = 0;
    isTaxSpecified = true;
    canFinalizeAsZeroTax = true;
  } else if (data.taxMode === "gst_percent") {
    const pct = data.gstPercent;
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      validationErrors.push("GST percentage must be between 0 and 100.");
    } else {
      const scaledPctBasisPoints = Math.round(pct * 100);
      const product = netBeforeTaxPaise * scaledPctBasisPoints;
      if (!Number.isSafeInteger(product)) {
        validationErrors.push("Tax calculation exceeds safe integer bounds.");
      } else {
        taxPaise = Math.round(product / 10_000);
        isTaxSpecified = true;
        canFinalizeAsZeroTax = pct === 0;
      }
    }
  } else {
    validationErrors.push("Unknown tax mode.");
  }

  const grandTotalPaise = netBeforeTaxPaise + (taxPaise ?? 0);
  if (!Number.isSafeInteger(grandTotalPaise)) {
    validationErrors.push("Grand total exceeds safe integer bounds.");
  }

  return {
    subtotalPaise,
    discountPaise,
    netBeforeTaxPaise,
    taxPaise,
    grandTotalPaise,
    isTaxSpecified,
    canFinalizeAsZeroTax,
    validationErrors,
  };
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

function generateArtifactId(): string {
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `art_${globalThis.crypto.randomUUID()}`;
  }
  return `art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Generates an accessible HTML preview, clean Markdown document, and short email draft
 * from validated `QuoteInputData`. Escapes all untrusted user strings to block XSS.
 * Never fabricates a recipient email address or zero-tax declaration.
 */
export function buildQuoteArtifact(
  task: TaskRecord,
  quote: QuoteInputData,
  nowIso: string = new Date().toISOString()
): { artifact: TaskArtifact; computation: QuoteComputation } {
  const computation = computeQuoteTotals(quote);
  const safeClient = quote.clientName.trim() || "Client";
  const quoteTitle = `Quotation for ${safeClient}`;

  const taxSummaryText =
    quote.taxMode === "unspecified"
      ? "Not specified (amount shown is before any applicable tax)"
      : quote.taxMode === "confirmed_zero"
        ? `${formatPaiseInr(0)} (Confirmed: no tax applicable)`
        : `GST (${quote.gstPercent ?? 0}%): ${formatPaiseInr(computation.taxPaise ?? 0)}`;

  const totalLabel =
    quote.taxMode === "unspecified" ? "Total (before any applicable tax)" : "Grand Total";

  // 1. Markdown document
  const mdLines: string[] = [
    `# ${quoteTitle}`,
    "",
    `**Prepared for:** ${safeClient}`,
    `**Currency:** INR (₹)`,
    `**Revision:** v${task.revision}`,
    ...(quote.validUntilDate ? [`**Valid until:** ${quote.validUntilDate}`] : []),
    "",
    "| Item | Qty | Unit Rate | Amount |",
    "| --- | ---: | ---: | ---: |",
  ];

  for (const item of quote.items) {
    const lineAmount = Math.round((Math.round(item.quantity * 100) * item.unitRatePaise) / 100);
    mdLines.push(
      `| ${item.description.replace(/\|/g, "\\|")} | ${item.quantity} | ${formatPaiseInr(item.unitRatePaise)} | ${formatPaiseInr(lineAmount)} |`
    );
  }

  mdLines.push("");
  mdLines.push(`- **Subtotal:** ${formatPaiseInr(computation.subtotalPaise)}`);
  if (computation.discountPaise > 0) {
    mdLines.push(`- **Order Discount:** -${formatPaiseInr(computation.discountPaise)}`);
    mdLines.push(`- **Net Before Tax:** ${formatPaiseInr(computation.netBeforeTaxPaise)}`);
  }
  mdLines.push(`- **Tax:** ${taxSummaryText}`);
  mdLines.push(`- **${totalLabel}:** **${formatPaiseInr(computation.grandTotalPaise)}**`);

  if (quote.notes?.trim()) {
    mdLines.push("", "## Notes", quote.notes.trim());
  }

  const contentMarkdown = mdLines.join("\n");

  // 2. Escaped, accessible printable HTML (Indic font stack + tabular figures, zero scripts)
  const htmlRows = quote.items
    .map((item) => {
      const lineAmount = Math.round((Math.round(item.quantity * 100) * item.unitRatePaise) / 100);
      return [
        "<tr>",
        `  <td>${escapeHtml(item.description)}</td>`,
        `  <td class="num">${escapeHtml(String(item.quantity))}</td>`,
        `  <td class="num">${escapeHtml(formatPaiseInr(item.unitRatePaise))}</td>`,
        `  <td class="num">${escapeHtml(formatPaiseInr(lineAmount))}</td>`,
        "</tr>",
      ].join("\n");
    })
    .join("\n");

  const contentHtml = [
    `<!DOCTYPE html>`,
    `<html lang="${escapeHtml(task.outputLanguage)}">`,
    `<head>`,
    `  <meta charset="utf-8" />`,
    `  <title>${escapeHtml(quoteTitle)}</title>`,
    `  <style>`,
    `    body { font-family: 'Inter Variable', 'Inter', 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Kannada', 'Noto Sans Malayalam', 'Noto Sans Bengali', 'Noto Sans Gujarati', 'Noto Sans Gurmukhi', 'Noto Sans Oriya', system-ui, sans-serif; color: #151C2B; background: #FFFFFF; margin: 24px; line-height: 1.55; }`,
    `    h1 { font-size: 24px; margin: 0 0 8px; }`,
    `    .meta { color: #526071; font-size: 14px; margin-bottom: 20px; }`,
    `    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-variant-numeric: tabular-nums; }`,
    `    caption { text-align: left; font-weight: 600; margin-bottom: 8px; }`,
    `    th, td { border-bottom: 1px solid #E2E6EC; padding: 10px 8px; text-align: left; }`,
    `    th.num, td.num { text-align: right; }`,
    `    .totals { max-width: 380px; margin-left: auto; font-variant-numeric: tabular-nums; }`,
    `    .totals-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #E2E6EC; }`,
    `    .totals-row.grand { font-weight: 600; font-size: 17px; border-bottom: 2px solid #151C2B; }`,
    `    .notes { margin-top: 20px; padding-top: 12px; border-top: 1px solid #E2E6EC; font-size: 14px; }`,
    `  </style>`,
    `</head>`,
    `<body>`,
    `  <main aria-label="${escapeHtml(quoteTitle)}">`,
    `    <h1>${escapeHtml(quoteTitle)}</h1>`,
    `    <div class="meta">`,
    `      <div>Prepared for: <strong>${escapeHtml(safeClient)}</strong></div>`,
    `      <div>Revision: v${escapeHtml(String(task.revision))} &middot; Currency: INR</div>`,
    ...(quote.validUntilDate
      ? [`      <div>Valid until: ${escapeHtml(quote.validUntilDate)}</div>`]
      : []),
    `    </div>`,
    `    <table>`,
    `      <caption>Line items for ${escapeHtml(safeClient)}</caption>`,
    `      <thead>`,
    `        <tr>`,
    `          <th scope="col">Item</th>`,
    `          <th scope="col" class="num">Qty</th>`,
    `          <th scope="col" class="num">Unit Rate</th>`,
    `          <th scope="col" class="num">Amount</th>`,
    `        </tr>`,
    `      </thead>`,
    `      <tbody>`,
    htmlRows,
    `      </tbody>`,
    `    </table>`,
    `    <section class="totals" aria-label="Quotation totals">`,
    `      <div class="totals-row"><span>Subtotal</span><span>${escapeHtml(formatPaiseInr(computation.subtotalPaise))}</span></div>`,
    ...(computation.discountPaise > 0
      ? [
          `      <div class="totals-row"><span>Order Discount</span><span>-${escapeHtml(formatPaiseInr(computation.discountPaise))}</span></div>`,
          `      <div class="totals-row"><span>Net Before Tax</span><span>${escapeHtml(formatPaiseInr(computation.netBeforeTaxPaise))}</span></div>`,
        ]
      : []),
    `      <div class="totals-row"><span>Tax</span><span>${escapeHtml(taxSummaryText)}</span></div>`,
    `      <div class="totals-row grand"><span>${escapeHtml(totalLabel)}</span><span>${escapeHtml(formatPaiseInr(computation.grandTotalPaise))}</span></div>`,
    `    </section>`,
    ...(quote.notes?.trim()
      ? [`    <section class="notes"><strong>Notes:</strong> ${escapeHtml(quote.notes.trim())}</section>`]
      : []),
    `  </main>`,
    `</body>`,
    `</html>`,
  ].join("\n");

  // 3. Short accompanying email (never guesses a recipient email address)
  const emailSubject = `Quotation for ${safeClient} - ${formatPaiseInr(computation.grandTotalPaise)}${
    quote.taxMode === "unspecified" ? " (before applicable tax)" : ""
  }`;

  const itemSummaryLines = quote.items.map(
    (item) =>
      `- ${item.description}: ${item.quantity} x ${formatPaiseInr(item.unitRatePaise)} = ${formatPaiseInr(
        item.quantity * item.unitRatePaise
      )}`
  );

  const emailBody = [
    `Hi ${safeClient},`,
    "",
    "Please find the quotation summary below:",
    "",
    ...itemSummaryLines,
    ...(computation.discountPaise > 0
      ? [`- Order discount: -${formatPaiseInr(computation.discountPaise)}`]
      : []),
    `- ${totalLabel}: ${formatPaiseInr(computation.grandTotalPaise)}`,
    ...(quote.taxMode === "unspecified"
      ? ["- Tax: Not yet specified (please confirm if GST details should be added)."]
      : quote.taxMode === "confirmed_zero"
        ? ["- Tax: ₹0 (no tax applicable)."]
        : [`- Includes ${quote.gstPercent ?? 0}% GST (${formatPaiseInr(computation.taxPaise ?? 0)}).`]),
    ...(quote.notes?.trim() ? ["", `Note: ${quote.notes.trim()}`] : []),
    "",
    "Let me know if you would like any adjustments.",
  ].join("\n");

  const validationNotes = [...computation.validationErrors];
  if (quote.taxMode === "unspecified") {
    validationNotes.push(
      "Tax is unspecified. Amount is shown before any applicable tax; confirm zero tax or enter a GST rate before declaring zero tax on a final invoice."
    );
  }
  if (!quote.clientEmail?.trim()) {
    validationNotes.push(
      "Recipient email address not supplied; use copy or enter the verified address before mail handoff."
    );
  }

  const contentDigest = computeContentDigest(contentMarkdown);

  const artifact: TaskArtifact = {
    id: generateArtifactId(),
    taskId: task.id,
    revision: task.revision,
    kind: "quote_document",
    title: quoteTitle,
    contentMarkdown,
    contentHtml,
    emailSubject,
    emailBody,
    contentDigest,
    language: task.outputLanguage,
    computedTotalPaise: computation.grandTotalPaise,
    validationPassed: computation.validationErrors.length === 0,
    validationNotes,
    reviewStatus: "pending",
    createdAtIso: nowIso,
  };

  return { artifact, computation };
}

export function approvedQuote(task?: TaskRecord, artifact?: TaskArtifact | null) {
  return !!task && !!artifact && artifact.kind === "quote_document" &&
    artifact.taskId === task.id && artifact.revision === task.revision &&
    task.approvedRevision === task.revision && artifact.reviewStatus === "accepted" &&
    artifact.validationPassed && !!task.quoteData && task.quoteData.taxMode !== "unspecified" &&
    !!artifact.contentHtml && !!artifact.emailBody && !!artifact.emailSubject;
}
