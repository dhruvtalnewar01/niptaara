"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Mail,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import type { QuoteInputData, QuoteLineItem, TaskArtifact, TaskRecord } from "@/types/task";
import {
  buildQuoteArtifact, approvedQuote,
  computeQuoteTotals,
  formatPaiseInr,
  parseInrToPaise,
} from "@/lib/tasks/quote-engine";
import { isVerifiedExternalEmail } from "@/lib/domain/exporters";
import { SpokenSummaryPlayer } from "@/components/v2/VoiceCaptureBar";

function paiseToRupeeInput(paise: number): string {
  if (!Number.isFinite(paise) || paise === 0) return "0";
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

export interface QuoteWorkbenchProps {
  task: TaskRecord;
  latestArtifact: TaskArtifact | null;
  canEdit: boolean;
  saving: boolean;
  onSaveAndDraft: (quoteData: QuoteInputData) => Promise<void>;
  onAcceptDraft: () => Promise<void>;
  onMarkSent: () => Promise<void>;
}

export function QuoteWorkbench({
  task,
  latestArtifact,
  canEdit,
  saving,
  onSaveAndDraft,
  onAcceptDraft,
  onMarkSent,
}: QuoteWorkbenchProps) {
  const initialQuote: QuoteInputData = useMemo(
    () =>
      task.quoteData ?? {
        clientName: "",
        clientEmail: "",
        currency: "INR",
        items: [
          {
            id: "qi_1",
            description: "Design deliverable",
            quantity: 1,
            unitRatePaise: 0,
          },
        ],
        orderDiscountPaise: 0,
        taxMode: "unspecified",
        gstPercent: null,
        notes: "",
        validUntilDate: null,
      },
    [task.quoteData]
  );

  const [quote, setQuote] = useState<QuoteInputData>(initialQuote);
  const [discountInput, setDiscountInput] = useState<string>(
    paiseToRupeeInput(initialQuote.orderDiscountPaise)
  );
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [handoffOpened, setHandoffOpened] = useState(false);

  useEffect(() => {
    setQuote(initialQuote);
    setDiscountInput(paiseToRupeeInput(initialQuote.orderDiscountPaise));
  }, [initialQuote]);

  const computation = useMemo(() => computeQuoteTotals(quote), [quote]);
  const livePreview = useMemo(
    () => buildQuoteArtifact(task, quote),
    [task, quote]
  );

  const isDirty = useMemo(
    () => JSON.stringify(quote) !== JSON.stringify(initialQuote),
    [quote, initialQuote]
  );

  const isCurrentAccepted = !isDirty && approvedQuote(task, latestArtifact);
  const ready = canEdit && !saving && isCurrentAccepted && !computation.validationErrors.length;

  useEffect(() => {
    setCopiedMsg(null);
    setHandoffOpened(false);
  }, [task.id, task.revision, isDirty]);

  const hasValidRecipient = isVerifiedExternalEmail(quote.clientEmail ?? "");

  const updateItem = (id: string, patch: Partial<QuoteLineItem>) => {
    setQuote((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const addItem = () => {
    setQuote((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: `qi_${Date.now().toString(36)}`,
          description: "Additional item",
          quantity: 1,
          unitRatePaise: 0,
        },
      ],
    }));
  };

  const removeItem = (id: string) => {
    setQuote((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((i) => i.id !== id) : prev.items,
    }));
  };

  const handleSave = async () => {
    await onSaveAndDraft(quote);
  };

  const handleCopyEmail = async () => {
    if (!ready || !latestArtifact) return;
    const emailText = `Subject: ${latestArtifact.emailSubject ?? ""}\n\n${
      latestArtifact.emailBody ?? ""
    }`;
    await navigator.clipboard.writeText(emailText);
    setCopiedMsg("Copied quotation email text. Nothing has been sent.");
    setHandoffOpened(true);
  };

  const handleDownloadHtml = () => {
    if (!ready || !latestArtifact?.contentHtml) return;
    const html = latestArtifact.contentHtml;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quotation-${(quote.clientName || "client").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v${task.revision}.html`;
    a.click();
    URL.revokeObjectURL(url);
    setHandoffOpened(true);
  };

  const handleOpenMailto = () => {
    if (!ready || !latestArtifact || (quote.clientEmail?.trim() && !hasValidRecipient)) return;
    const subject = encodeURIComponent(latestArtifact.emailSubject ?? `Quotation for ${quote.clientName}`);
    const body = encodeURIComponent(latestArtifact.emailBody ?? "");
    const to = hasValidRecipient ? encodeURIComponent(quote.clientEmail!.trim()) : "";
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
    setHandoffOpened(true);
  };

  const spokenText = `Quotation for ${quote.clientName || "your client"}. Subtotal ${formatPaiseInr(
    computation.subtotalPaise
  )}, discount ${formatPaiseInr(computation.discountPaise)}, ${
    quote.taxMode === "unspecified"
      ? `total before tax ${formatPaiseInr(computation.netBeforeTaxPaise)}. Tax is not yet specified.`
      : `grand total ${formatPaiseInr(computation.grandTotalPaise)}.`
  } Draft ready. Nothing has been sent.`;

  return (
    <div className="space-y-6">
      {/* Prior approval cleared notice */}
      {(isDirty || (task.revision > 1 && task.approvedRevision === null)) && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-4 py-3 text-[13.5px] text-[#855000]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {isDirty
              ? "You have unsaved quotation edits. Saving creates a new revision and clears any prior approval."
              : `Revision v${task.revision} requires review before external handoff.`}
          </span>
        </div>
      )}

      {/* Client & Line Items Form */}
      <section className="v2-panel p-5 space-y-5" aria-label="Quotation details">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="quote-client-name" className="block text-[13px] font-semibold text-[#151C2B]">
              Client name
            </label>
            <input
              id="quote-client-name"
              type="text"
              disabled={!canEdit}
              value={quote.clientName}
              onChange={(e) => setQuote((p) => ({ ...p, clientName: e.target.value }))}
              placeholder="e.g. Mira"
              className="v2-input mt-1 w-full"
            />
          </div>
          <div>
            <label htmlFor="quote-client-email" className="block text-[13px] font-semibold text-[#151C2B]">
              Client email (optional)
            </label>
            <input
              id="quote-client-email"
              type="email"
              disabled={!canEdit}
              value={quote.clientEmail ?? ""}
              onChange={(e) => setQuote((p) => ({ ...p, clientEmail: e.target.value }))}
              placeholder="client@company.com"
              className="v2-input mt-1 w-full"
            />
          </div>
        </div>

        {/* Line Items */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold text-[#151C2B]">Line items (INR)</h3>
            {canEdit && (
              <button type="button" onClick={addItem} className="v2-btn-secondary">
                <Plus className="h-4 w-4" />
                <span>Add item</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-[10px] border border-[#E2E6EC]">
            <table className="w-full border-collapse text-[14px]">
              <thead className="bg-[#F7F8FA] text-left text-[12.5px] font-semibold text-[#526071]">
                <tr>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 w-[96px]">Qty</th>
                  <th className="px-3 py-2.5 w-[140px]">Unit rate (₹)</th>
                  <th className="px-3 py-2.5 text-right w-[130px]">Line total</th>
                  {canEdit && <th className="px-2 py-2.5 w-[48px]" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {quote.items.map((item) => {
                  const qtyHundredths = Math.round(item.quantity * 100);
                  const linePaise = Math.round((qtyHundredths * item.unitRatePaise) / 100);
                  return (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          disabled={!canEdit}
                          aria-label="Item description"
                          value={item.description}
                          onChange={(e) =>
                            updateItem(item.id, { description: e.target.value })
                          }
                          className="v2-input w-full"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          disabled={!canEdit}
                          aria-label={`Quantity for ${item.description}`}
                          value={item.quantity}
                          onChange={(e) => {
                            const parsedQty = Number(e.target.value);
                            const nextQty =
                              Number.isFinite(parsedQty) && parsedQty > 0
                                ? Math.round(parsedQty * 100) / 100
                                : 1;
                            updateItem(item.id, { quantity: nextQty });
                          }}
                          className="v2-input w-full tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!canEdit}
                          aria-label={`Unit rate for ${item.description}`}
                          value={paiseToRupeeInput(item.unitRatePaise)}
                          onChange={(e) => {
                            const parsed = parseInrToPaise(e.target.value);
                            if (parsed !== null) {
                              updateItem(item.id, { unitRatePaise: parsed });
                            }
                          }}
                          className="v2-input w-full tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-[#151C2B]">
                        {formatPaiseInr(linePaise)}
                      </td>
                      {canEdit && (
                        <td className="px-2 py-2 text-right">
                          <button
                            type="button"
                            disabled={quote.items.length <= 1}
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.description}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-[#526071] hover:bg-[#FEF3F2] hover:text-[#B42318] disabled:opacity-40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Discount & Explicit Tax Selector */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="quote-discount" className="block text-[13px] font-semibold text-[#151C2B]">
              Order discount (₹)
            </label>
            <input
              id="quote-discount"
              type="text"
              inputMode="decimal"
              disabled={!canEdit}
              value={discountInput}
              onChange={(e) => {
                setDiscountInput(e.target.value);
                const parsed = parseInrToPaise(e.target.value || "0");
                if (parsed !== null) {
                  setQuote((p) => ({
                    ...p,
                    orderDiscountPaise: parsed,
                    discountMode: "fixed_order",
                    discountValue: null,
                  }));
                }
              }}
              className="v2-input mt-1 w-full tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="quote-tax-mode" className="block text-[13px] font-semibold text-[#151C2B]">
              Tax / GST
            </label>
            <select
              id="quote-tax-mode"
              disabled={!canEdit}
              value={quote.taxMode}
              onChange={(e) => {
                const mode = e.target.value as QuoteInputData["taxMode"];
                setQuote((p) => ({
                  ...p,
                  taxMode: mode,
                  gstPercent: mode === "gst_percent" ? (p.gstPercent ?? 18) : null,
                }));
              }}
              className="v2-input mt-1 w-full"
            >
              <option value="unspecified">Not specified (before tax)</option>
              <option value="confirmed_zero">Confirmed 0% (no tax)</option>
              <option value="gst_percent">Add GST %</option>
            </select>
          </div>

          {quote.taxMode === "gst_percent" ? (
            <div>
              <label htmlFor="quote-gst-pct" className="block text-[13px] font-semibold text-[#151C2B]">
                GST percentage (%)
              </label>
              <input
                id="quote-gst-pct"
                type="number"
                min={0}
                max={100}
                step={0.5}
                disabled={!canEdit}
                value={quote.gstPercent ?? 18}
                onChange={(e) =>
                  setQuote((p) => ({
                    ...p,
                    gstPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  }))
                }
                className="v2-input mt-1 w-full tabular-nums"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="quote-valid-until" className="block text-[13px] font-semibold text-[#151C2B]">
                Valid until (optional)
              </label>
              <input
                id="quote-valid-until"
                type="date"
                disabled={!canEdit}
                value={quote.validUntilDate ?? ""}
                onChange={(e) =>
                  setQuote((p) => ({ ...p, validUntilDate: e.target.value || null }))
                }
                className="v2-input mt-1 w-full"
              />
            </div>
          )}
        </div>

        {/* Exact Integer-Paise Totals Box */}
        <div className="v2-panel-muted p-4 space-y-1.5 text-[14.5px] tabular-nums">
          <div className="flex justify-between text-[#526071]">
            <span>Subtotal</span>
            <span>{formatPaiseInr(computation.subtotalPaise)}</span>
          </div>
          {computation.discountPaise > 0 && (
            <div className="flex justify-between text-[#526071]">
              <span>Whole-order discount</span>
              <span>-{formatPaiseInr(computation.discountPaise)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#151C2B] font-medium">
            <span>Net before tax</span>
            <span data-testid="quote-net-total">
              {formatPaiseInr(computation.netBeforeTaxPaise)}
            </span>
          </div>
          <div className="flex justify-between text-[#526071]">
            <span>Tax</span>
            <span>
              {quote.taxMode === "unspecified"
                ? "Not specified (confirm 0% or GST %)"
                : quote.taxMode === "confirmed_zero"
                  ? "₹0 (Confirmed no tax)"
                  : `GST (${quote.gstPercent ?? 0}%): ${formatPaiseInr(computation.taxPaise ?? 0)}`}
            </span>
          </div>
          <div className="flex justify-between border-t border-[#CBD2DC] pt-2 text-[18px] font-semibold text-[#151C2B]">
            <span>
              {quote.taxMode === "unspecified"
                ? "Total (before any applicable tax)"
                : "Grand Total"}
            </span>
            <span data-testid="quote-grand-total">
              {formatPaiseInr(computation.grandTotalPaise)}
            </span>
          </div>
        </div>

        {quote.taxMode === "unspecified" && (
          <div className="rounded-[10px] border border-[#F5D491] bg-[#FFF6E5] px-4 py-2.5 text-[13px] text-[#855000]">
            Tax was not specified. Select <strong>Confirmed 0% (no tax)</strong> or{" "}
            <strong>Add GST %</strong> before finalizing this quotation.
          </div>
        )}

        {computation.validationErrors.length > 0 && (
          <div className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-4 py-2.5 text-[13px] text-[#B42318]">
            {computation.validationErrors.join(" ")}
          </div>
        )}

        {/* Save / Accept Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#E2E6EC]">
          <div className="text-[13px] text-[#526071]">
            {isCurrentAccepted ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#116344]">
                <CheckCircle2 className="h-4 w-4" />
                Draft v{task.revision} accepted · Draft ready. Nothing has been sent.
              </span>
            ) : (
              <span>Draft ready. Nothing has been sent.</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                disabled={saving || computation.validationErrors.length > 0}
                onClick={handleSave}
                className="v2-btn-secondary"
              >
                {saving ? "Saving..." : isDirty ? "Update quote & regenerate draft" : "Regenerate draft"}
              </button>
            )}
            {canEdit && !isCurrentAccepted && (
              <button
                type="button"
                disabled={
                  saving ||
                  isDirty ||
                  quote.taxMode === "unspecified" ||
                  computation.validationErrors.length > 0
                }
                onClick={onAcceptDraft}
                className="v2-btn-primary"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Accept draft v{task.revision}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Accompanying Email & Export Handoff */}
      <section className="v2-panel p-5 space-y-4" aria-label="Quotation email and export">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="v2-section-title">Client email &amp; printable quotation</h3>
            <p className="text-[13px] text-[#526071]">
              Downloading or opening your email app never marks the quotation sent until you confirm.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 v2-no-print">
            <button type="button" disabled={!ready} onClick={handleDownloadHtml} className="v2-btn-secondary">
              <Download className="h-4 w-4" />
              <span>Download HTML</span>
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() => {
                if (!ready) return;
                setHandoffOpened(true);
                window.print();
              }}
              className="v2-btn-secondary"
            >
              <Printer className="h-4 w-4" />
              <span>Print / PDF</span>
            </button>
            <button type="button" disabled={!ready} onClick={handleCopyEmail} className="v2-btn-secondary">
              <Copy className="h-4 w-4" />
              <span>Copy email</span>
            </button>
            <button
              type="button"
              disabled={!ready || (!!quote.clientEmail?.trim() && !hasValidRecipient)} onClick={handleOpenMailto}
              className="v2-btn-primary"
            >
              <Mail className="h-4 w-4" />
              <span>Open in email app</span>
            </button>
          </div>
        </div>

        <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 text-[14px]">
          <p className="font-semibold text-[#151C2B]">
            Subject: {livePreview.artifact.emailSubject}
          </p>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-[#151C2B]">
            {livePreview.artifact.emailBody}
          </pre>
        </div>

        {copiedMsg && (
          <p role="status" className="text-[13px] font-medium text-[#116344]">
            {copiedMsg}
          </p>
        )}

        {(handoffOpened || task.state === "review") && task.state !== "completed" && canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#C9D8FB] bg-[#EEF3FF] px-4 py-3">
            <span className="text-[13.5px] text-[#151C2B]">
              <strong>Send quotation</strong> stays open until you confirm you actually sent it.
            </span>
            <button
              type="button"
              disabled={!ready}
              onClick={() => ready && onMarkSent()}
              className="v2-btn-primary"
            >
              Mark quotation as sent
            </button>
          </div>
        )}
      </section>

      <SpokenSummaryPlayer
        sourceText={spokenText}
        targetLanguage={task.outputLanguage}
        label="Listen to quotation summary"
        showLanguagePicker
      />
    </div>
  );
}
