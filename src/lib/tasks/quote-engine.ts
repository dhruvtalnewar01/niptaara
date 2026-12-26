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

/**
 * Parses natural-language quotation requests such as:
 * `"Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order"`
 */
export function parseQuotePrompt(text: string): Partial<QuoteInputData> {
  const normalized = text.trim();
  if (!normalized) {
    return {
      currency: "INR",
      items: [],
      orderDiscountPaise: 0,
      taxMode: "unspecified",
    };
  }

  // Extract client name
  let clientName: string | undefined;
  const enClientMatch =
    /\b(?:quote|quotation)\s+(?:for\s+|to\s+)?([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?=\s+(?:for|on|at|—|-|:|,)|$)/i.exec(
      normalized
    ) ?? /\b([A-Z][a-zA-Z]+)\s+ko\s+quotation\b/i.exec(normalized);

  if (enClientMatch?.[1]) {
    const candidate = enClientMatch[1].trim();
    if (!/^(for|me|client|customer|prepare|send)$/i.test(candidate)) {
      clientName = candidate;
    }
  }

  // Extract whole-order discount (e.g. "with ₹250 off the whole order", "less Rs. 500 discount")
  let orderDiscountPaise = 0;
  const discountMatch =
    /(?:with|less|minus)\s+(?:₹|rs\.?\s*|inr\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:off|discount)(?:\s+[^.,;]*)?/i.exec(
      normalized
    ) ??
    /(?:₹|rs\.?\s*|inr\s*)([\d,]+(?:\.\d{1,2})?)\s*(?:off|discount)(?:\s+the\s+whole\s+order|\s+overall|\s+on\s+order)?/i.exec(
      normalized
    );

  if (discountMatch?.[1]) {
    const parsedDiscount = parseInrToPaise(discountMatch[1]);
    if (parsedDiscount !== null && parsedDiscount >= 0) {
      orderDiscountPaise = parsedDiscount;
    }
  }

  // Remove the discount phrase before scanning line items so discount amounts are not mistaken for item rates
  const textWithoutDiscount = discountMatch
    ? normalized.replace(discountMatch[0], " ")
    : normalized;

  // Extract line items like "3 posters at ₹1,250 each" or "2 banners @ Rs 1500"
  const items: QuoteLineItem[] = [];
  const lineRegex =
    /\b(\d+)\s+([a-zA-Z][a-zA-Z0-9\s/-]{1,42}?)\s+(?:at|@|for)\s+(?:₹|rs\.?\s*|inr\s*)?([\d,]+(?:\.\d{1,2})?)(?:\s+(each|per\s+[a-zA-Z]+|apiece))?\b/gi;

  for (const match of textWithoutDiscount.matchAll(lineRegex)) {
    const qty = Number(match[1]);
    const rawDesc = (match[2] ?? "").trim();
    const ratePaise = parseInrToPaise(match[3] ?? "");
    const unitLabel = match[4]?.trim().toLowerCase();

    if (
      Number.isSafeInteger(qty) &&
      qty > 0 &&
      rawDesc &&
      ratePaise !== null &&
      ratePaise >= 0
    ) {
      items.push({
        id: `item-${items.length + 1}`,
        description: capitalizeDescription(rawDesc),
        quantity: qty,
        unitRatePaise: ratePaise,
        ...(unitLabel ? { unitLabel } : {}),
      });
    }
  }

  // Check explicit GST percentage if stated in prompt (e.g., "plus 18% GST")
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
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0
    ) {
      validationErrors.push(`${label}: quantity must be a positive whole number.`);
      continue;
    }

    if (
      typeof item.unitRatePaise !== "number" ||
      !Number.isFinite(item.unitRatePaise) ||
      !Number.isSafeInteger(item.unitRatePaise) ||
      item.unitRatePaise < 0
    ) {
      validationErrors.push(`${label}: unit rate must be a non-negative integer in paise.`);
      continue;
    }

    const linePaise = item.quantity * item.unitRatePaise;
    if (!Number.isSafeInteger(linePaise) || !Number.isSafeInteger(subtotalPaise + linePaise)) {
      validationErrors.push(`${label}: line total exceeds safe integer arithmetic bounds.`);
      continue;
    }

    subtotalPaise += linePaise;
  }

  let discountPaise = 0;
  if (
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
    const lineAmount = item.quantity * item.unitRatePaise;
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
      const lineAmount = item.quantity * item.unitRatePaise;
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
