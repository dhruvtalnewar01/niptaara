"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  PhoneCall,
  ShieldAlert,
  Upload,
} from "lucide-react";
import type { DiscrepancyFlag, ExecutionPacket, ExtractedDoc } from "@/types/case";
import type { BillSkillData, TaskRecord } from "@/types/task";
import { verifyCrossModalDiscrepancies } from "@/lib/domain/diff-verifier";
import { evaluateExportEligibility } from "@/lib/domain/eligibility";
import { buildIcsContent, isVerifiedExternalEmail } from "@/lib/domain/exporters";
import { detectSuspectedFraud, parseBillAcknowledgement } from "@/lib/tasks/guided-skills";
import { SpokenSummaryPlayer } from "@/components/v2/VoiceCaptureBar";

const MAX_DOC_BYTES = 4 * 1024 * 1024;

const SAMPLE_TELECOM_DOC: ExtractedDoc = {
  documentType: "telecom_bill",
  providerName: "Bharti Airtel Limited",
  accountOrPolicyId: "AIR-99887766",
  invoiceOrRefNo: "INV-DEC-2026-4299",
  billingPeriod: "01 Nov 2026 to 30 Nov 2026",
  dueDateIso: "2026-12-18",
  billedAmountInr: 4299,
  escalationEmails: [],
  lineItems: [
    { description: "Infinity Postpaid Base Plan", amountInr: 999 },
    { description: "International Roaming Pack (unrequested)", amountInr: 2400 },
    { description: "Unrequested VAS / Add-on Packs", amountInr: 244.07 },
    { description: "CGST + SGST (18%)", amountInr: 655.93 },
  ],
  rawProvenancePages: [1],
};

function isQuestionedLine(description: string): boolean {
  return /roaming|vas|add-on|unrequested|penalty|late fee|overcharge/i.test(description);
}

export interface BillWorkbenchProps {
  task: TaskRecord;
  canEdit: boolean;
  saving: boolean;
  onSaveBillData: (
    billData: BillSkillData,
    draft?: { markdown: string; subject: string; body: string }
  ) => Promise<void>;
  onScheduleCheckIn: (dateIso: string) => Promise<void>;
  onMarkResolved: () => Promise<void>;
}

export function BillWorkbench({
  task,
  canEdit,
  saving,
  onSaveBillData,
  onScheduleCheckIn,
  onMarkResolved,
}: BillWorkbenchProps) {
  const initialBill: BillSkillData = useMemo(
    () =>
      task.billData ?? {
        extractedDoc: null,
        sourceFileName: "",
        userClaimText: task.description,
        userClarifications: {},
        discrepancyFlags: [],
        matchedRules: [],
        verdict: null,
        executionPacket: null,
        auditResult: null,
        replyRecord: null,
        resolutionState: "prepared",
        followUpDateIso: null,
        suspectFraud: detectSuspectedFraud(task.description),
      },
    [task.billData, task.description]
  );

  const [bill, setBill] = useState<BillSkillData>(initialBill);
  const [replyInput, setReplyInput] = useState<string>(
    initialBill.replyRecord?.rawReplyText ?? ""
  );
  const [showAuditTrace, setShowAuditTrace] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const verifySeqRef = useRef(0);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const latestClaimRef = useRef(bill.userClaimText);
  latestClaimRef.current = bill.userClaimText;

  useEffect(() => {
    return () => {
      verifyAbortRef.current?.abort();
    };
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const suspectFraud = useMemo(
    () => bill.suspectFraud || detectSuspectedFraud(bill.userClaimText),
    [bill.suspectFraud, bill.userClaimText]
  );

  const liveDiffFlags: DiscrepancyFlag[] = useMemo(() => {
    if (!bill.extractedDoc) return bill.discrepancyFlags;
    return verifyCrossModalDiscrepancies(bill.extractedDoc, bill.userClaimText);
  }, [bill.extractedDoc, bill.userClaimText, bill.discrepancyFlags]);

  const hasBlockingDiff = liveDiffFlags.some((f) => f.severity === "blocking");

  const questionedTotal = useMemo(() => {
    if (!bill.extractedDoc) return null;
    const flaggedSum = bill.extractedDoc.lineItems
      .filter((item) => isQuestionedLine(item.description))
      .reduce((acc, item) => acc + item.amountInr, 0);
    return flaggedSum > 0 ? Number(flaggedSum.toFixed(2)) : null;
  }, [bill.extractedDoc]);

  const draftSubject = useMemo(() => {
    const provider = bill.extractedDoc?.providerName || "Service Provider";
    const acct = bill.extractedDoc?.accountOrPolicyId
      ? ` (Account ${bill.extractedDoc.accountOrPolicyId})`
      : "";
    return `Billing Dispute Request: ${provider}${acct}`;
  }, [bill.extractedDoc]);

  const draftBody = useMemo(() => {
    const doc = bill.extractedDoc;
    const lines = [
      "Dear Complaint Centre Team,",
      "",
      `I am writing to request a review and itemized adjustment for my ${
        doc?.providerName || "service"
      } statement${doc?.invoiceOrRefNo ? ` (${doc.invoiceOrRefNo})` : ""}${
        doc?.accountOrPolicyId ? `, Account ID ${doc.accountOrPolicyId}` : ""
      }.`,
      "",
      doc?.billedAmountInr !== null && doc?.billedAmountInr !== undefined
        ? `Statement Total: ₹${doc.billedAmountInr.toLocaleString("en-IN")}`
        : "Statement Total: [Verify from bill]",
      questionedTotal !== null
        ? `Questioned Charges (before tax): ₹${questionedTotal.toLocaleString("en-IN")}`
        : "Questioned Charges: [Specify disputed items]",
      "",
      "Summary of Issue:",
      bill.userClaimText.trim() || "[Describe the billing discrepancy]",
      "",
      "Under the Telecom Consumers Complaint Redressal Regulations (TRAI), please register this complaint, share a written docket/ticket reference number, and provide an itemized resolution within the stipulated timeline.",
      "",
      "Regards,",
      "[Your Name & Registered Contact Number]",
    ];
    return lines.join("\n");
  }, [bill.extractedDoc, bill.userClaimText, questionedTotal]);

  const syntheticPacket: ExecutionPacket = useMemo(
    () =>
      bill.executionPacket ?? {
        emailSubject: draftSubject,
        recipientGuidance:
          "Send to the provider's official Complaint Centre email or portal, then escalate to Appellate Authority if unresolved.",
        emailBody: draftBody,
        portalFields: [],
        escalationSchedule: [
          {
            dayOffset: 3,
            action: "Follow up on Complaint Centre docket number",
            authority: "TRAI Complaint Centre",
          },
        ],
      },
    [bill.executionPacket, draftSubject, draftBody]
  );

  const eligibility = useMemo(
    () =>
      evaluateExportEligibility({
        discrepancyFlags: liveDiffFlags,
        verdict:
          hasBlockingDiff
            ? "HUMAN_ESCALATION_HOLD"
            : (bill.verdict ?? (bill.extractedDoc ? "AUTO_READY" : "CLARIFY_REQUIRED")),
        packet: bill.extractedDoc && !uploading ? bill.executionPacket : null,
        auditResult: bill.auditResult,
        activeRevision: task.revision,
        approvedRevision: task.approvedRevision,
        recipientEmails: bill.extractedDoc?.escalationEmails ?? [],
      }),
    [
      liveDiffFlags,
      hasBlockingDiff,
      bill.verdict,
      bill.extractedDoc,
      bill.auditResult,
      bill.executionPacket,
      uploading,
      task.revision,
      task.approvedRevision,
    ]
  );

  function invalidateVerification() {
    verifySeqRef.current++;
    verifyAbortRef.current?.abort();
    setStatusNotice(null);
  }

  const handleUploadBill = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError(null);
    if (file.size > MAX_DOC_BYTES) {
      setUploadError(
        `File is ${(file.size / (1024 * 1024)).toFixed(2)} MB. Maximum upload size is 4.0 MB.`
      );
      return;
    }

    invalidateVerification();
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const startRes = await fetch("/api/sarvam/doc/start", {
        method: "POST",
        body: fd,
      });
      if (!startRes.ok) {
        const err = (await startRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(err?.error?.message ?? "Document extraction start failed.");
      }
      const startBody = (await startRes.json()) as { jobId: string };

      let extracted: ExtractedDoc | null = null;
      for (let attempt = 0; attempt < 25; attempt += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await fetch(
          `/api/sarvam/doc/status?jobId=${encodeURIComponent(startBody.jobId)}`
        );
        if (!stRes.ok) continue;
        const stData = (await stRes.json()) as {
          status: string;
          extracted?: ExtractedDoc;
          extractedDoc?: ExtractedDoc;
          error?: string | { message?: string };
        };
        if (stData.status === "completed") {
          extracted = stData.extracted ?? stData.extractedDoc ?? null;
          if (!extracted) throw new Error("No details returned. Try another bill.");
          break;
        }
        if (stData.status === "failed") {
          throw new Error(typeof stData.error === "string" ? stData.error : stData.error?.message ?? "Document extraction failed.");
        }
      }

      if (!extracted) {
        throw new Error("Document extraction timed out. You can still enter figures manually.");
      }

      const flags = verifyCrossModalDiscrepancies(extracted, bill.userClaimText);
      const updated: BillSkillData = {
        ...bill,
        extractedDoc: extracted,
        sourceFileName: file.name,
        executionPacket: null, auditResult: null, matchedRules: [],
        replyRecord: null, followUpDateIso: null, resolutionState: "prepared",
        discrepancyFlags: flags,
        verdict: flags.some((f) => f.severity === "blocking")
          ? "HUMAN_ESCALATION_HOLD"
          : "AUTO_READY",
      };
      setBill(updated);
      await onSaveBillData(updated);
      setStatusNotice("Document evidence extracted and cross-checked.");
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not extract document.");
    } finally {
      setUploading(false);
    }
  };

  const handleLoadSampleBill = async () => {
    invalidateVerification();
    const flags = verifyCrossModalDiscrepancies(SAMPLE_TELECOM_DOC, bill.userClaimText);
    const updated: BillSkillData = {
      ...bill,
      extractedDoc: SAMPLE_TELECOM_DOC,
      sourceFileName: "sample-telecom-bill.pdf",
      executionPacket: null, auditResult: null, matchedRules: [],
      replyRecord: null, followUpDateIso: null, resolutionState: "prepared",
      discrepancyFlags: flags,
      verdict: flags.some((f) => f.severity === "blocking")
        ? "HUMAN_ESCALATION_HOLD"
        : "AUTO_READY",
    };
    setBill(updated);
    await onSaveBillData(updated);
    setStatusNotice("Loaded verified sample bill evidence and ran cross-modal check.");
  };

  const handleRecheckClaim = async () => {
    invalidateVerification();
    const claimSnapshot = bill.userClaimText;
    const revSnapshot = task.revision;
    const flags = bill.extractedDoc
      ? verifyCrossModalDiscrepancies(bill.extractedDoc, claimSnapshot)
      : [];
    const blocking = flags.some((f) => f.severity === "blocking");

    // Always run instant local cross-modal comparison and save immediately
    const localUpdated: BillSkillData = {
      ...bill,
      discrepancyFlags: flags,
      suspectFraud: detectSuspectedFraud(claimSnapshot),
      verdict: blocking ? "HUMAN_ESCALATION_HOLD" : "AUTO_READY",
      executionPacket: null, auditResult: null, matchedRules: [],
    };
    setBill(localUpdated);

    if (!bill.extractedDoc) {
      await onSaveBillData(localUpdated);
      setStatusNotice("Upload a bill or load the sample bill to verify amounts.");
      return;
    }

    if (blocking) {
      await onSaveBillData(localUpdated, {
        markdown: `# ${draftSubject}\n\n${draftBody}`,
        subject: draftSubject,
        body: draftBody,
      });
      setStatusNotice(
        "Amount mismatch detected. External export is blocked until resolved."
      );
      return;
    }

    // Run full server-side verification (embeddings retrieval -> Prism gate -> grounded draft -> audit)
    const seq = ++verifySeqRef.current;
    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    setStatusNotice("Verifying bill facts, rules, and draft...");

    try {
      const res = await fetch("/api/v2/bills/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          taskId: task.id,
          taskRevision: revSnapshot,
          extractedDoc: bill.extractedDoc,
          userClaimText: claimSnapshot,
          clarifications: bill.userClarifications,
          languageCode: task.outputLanguage,
        }),
      });

      // Discard late result if user edited the claim while verification was in flight
      if (seq !== verifySeqRef.current || latestClaimRef.current !== claimSnapshot) {
        return;
      }

      if (res.ok) {
        const verified = (await res.json()) as {
          discrepancyFlags: BillSkillData["discrepancyFlags"];
          matchedRules: BillSkillData["matchedRules"];
          verdict: BillSkillData["verdict"];
          executionPacket: BillSkillData["executionPacket"];
          auditResult: BillSkillData["auditResult"];
        };

        if (controller.signal.aborted || seq !== verifySeqRef.current) return;
        const merged: BillSkillData = {
          ...localUpdated,
          discrepancyFlags: verified.discrepancyFlags ?? flags,
          matchedRules: verified.matchedRules ?? [],
          verdict: verified.verdict ?? "CLARIFY_REQUIRED",
          executionPacket: verified.executionPacket ?? localUpdated.executionPacket,
          auditResult: verified.auditResult ?? localUpdated.auditResult,
        };

        setBill(merged);
        const finalSubject = merged.executionPacket?.emailSubject || draftSubject;
        const finalBody = merged.executionPacket?.emailBody || draftBody;
        await onSaveBillData(merged, {
          markdown: `# ${finalSubject}\n\n${finalBody}`,
          subject: finalSubject,
          body: finalBody,
        });

        if (controller.signal.aborted) return;
        if (merged.verdict === "HUMAN_ESCALATION_HOLD") {
          setStatusNotice(
            "Verification paused external export due to unresolved risk or unsupported claims."
          );
        } else if (merged.verdict !== "AUTO_READY" || !merged.executionPacket || !merged.auditResult?.passed) {
          setStatusNotice(
            "More details are needed before finalizing this dispute draft."
          );
        } else {
          setStatusNotice("Facts verified. Draft ready. Nothing has been sent.");
        }
        return;
      }
    } catch {
      if (controller.signal.aborted || seq !== verifySeqRef.current) {
        return;
      }
    }

    // Graceful fallback when live verification service is offline: keep local check & draft edits
    await onSaveBillData(localUpdated, {
      markdown: `# ${draftSubject}\n\n${draftBody}`,
      subject: draftSubject,
      body: draftBody,
    });
    setStatusNotice("Verification unavailable. Your draft is saved for review. Nothing has been sent.");
  };

  const handleParseReply = () => {
    if (!replyInput.trim()) return;
    const parsed = parseBillAcknowledgement(replyInput);
    setBill((prev) => ({
      ...prev,
      replyRecord: parsed,
    }));
  };

  const handleConfirmReply = async () => {
    if (!bill.replyRecord) return;
    const confirmed = {
      ...bill.replyRecord,
      confirmedByUser: true,
    };
    const followUp = confirmed.promisedDateIso ?? bill.followUpDateIso;
    const updated: BillSkillData = {
      ...bill,
      replyRecord: confirmed,
      resolutionState: "waiting_reply",
      followUpDateIso: followUp,
    };
    setBill(updated);
    await onSaveBillData(updated);
    if (followUp) {
      await onScheduleCheckIn(followUp);
    }
    setStatusNotice(
      `Confirmed ticket ${confirmed.ticketRef ?? "reference"} and scheduled follow-up${
        followUp ? ` for ${followUp}` : ""
      }.`
    );
  };

  const handleDownloadIcs = () => {
    const followDate =
      bill.replyRecord?.promisedDateIso || bill.followUpDateIso || "2026-12-29";
    const ics = buildIcsContent(
      {
        ...syntheticPacket,
        icsMeta: {
          summary: `Follow-up: ${bill.extractedDoc?.providerName || task.title} (${
            bill.replyRecord?.ticketRef || "Ticket"
          })`,
          description: bill.replyRecord?.quotedEvidence || draftSubject,
          followUpDays: 3,
        },
      },
      bill.extractedDoc,
      {
        stableUidSeed: task.id,
        followUpDateIso: followDate,
      }
    );
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `niptaara-followup-${bill.replyRecord?.ticketRef || task.id}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyDraft = async () => {
    if (!eligibility.canExportExternalReady) return;
    await navigator.clipboard.writeText(`Subject: ${syntheticPacket.emailSubject}\n\n${syntheticPacket.emailBody}`);
    setStatusNotice("Copied dispute draft. Nothing has been sent.");
  };

  const hasVerifiedRecipient = (bill.extractedDoc?.escalationEmails ?? []).some((e) =>
    isVerifiedExternalEmail(e)
  );

  return (
    <div className="space-y-6">
      {/* Suspected Fraud Fast-Path (Always shown BEFORE AI work) */}
      {suspectFraud && (
        <div
          role="alert"
          className="rounded-[12px] border border-[#FECDCA] bg-[#FEF3F2] p-4 text-[#B42318]"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1.5 text-[14px]">
              <p className="font-semibold">
                Suspected unauthorized financial transaction or fraud detected
              </p>
              <p>
                Do not wait for an AI draft. Immediately block your card/UPI through your bank&apos;s
                official emergency helpline and report on the{" "}
                <strong>National Cybercrime Helpline: 1930</strong> or{" "}
                <strong>cybercrime.gov.in</strong> right away.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Upload & Document Evidence Panel */}
      <section className="v2-panel p-5 space-y-4" aria-label="Bill document evidence">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="v2-section-title">1. Document evidence (immutable source)</h3>
            <p className="text-[13px] text-[#526071]">
              Uploaded PDF, PNG, or JPEG files (&le; 4.0 MB) are read only when you upload.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf,image/png,image/jpeg"
                onChange={handleUploadBill}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="v2-btn-secondary"
              >
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                <span>{uploading ? "Extracting..." : "Upload bill (<= 4 MB)"}</span>
              </button>
              {!bill.extractedDoc && (
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={handleLoadSampleBill}
                  className="v2-btn-secondary"
                >
                  <FileText className="h-4 w-4" />
                  <span>Load sample telecom bill</span>
                </button>
              )}
            </div>
          )}
        </div>

        {uploadError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-[13.5px] text-[#B42318]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {bill.extractedDoc ? (
          <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 space-y-3 text-[14px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#151C2B]">
                  {bill.extractedDoc.providerName || "Statement"} ·{" "}
                  {bill.sourceFileName || "Extracted document"}
                </p>
                <p className="text-[13px] text-[#526071]">
                  Account: {bill.extractedDoc.accountOrPolicyId || "Not stated"} · Bill Total:{" "}
                  <strong className="text-[#151C2B]">
                    ₹{bill.extractedDoc.billedAmountInr?.toLocaleString("en-IN") ?? "-"}
                  </strong>
                  {questionedTotal !== null && (
                    <>
                      {" · "}Questioned charges before tax:{" "}
                      <strong className="text-[#1749C6]">
                        ₹{questionedTotal.toLocaleString("en-IN")}
                      </strong>
                    </>
                  )}
                </p>
              </div>
              <span className="v2-badge v2-badge-neutral">
                Page {bill.extractedDoc.rawProvenancePages[0] ?? 1} provenance
              </span>
            </div>

            {bill.extractedDoc.lineItems.length > 0 && (
              <div className="overflow-x-auto rounded-[8px] border border-[#E2E6EC] bg-[#FFFFFF]">
                <table className="w-full border-collapse text-[13.5px]">
                  <thead className="bg-[#F7F8FA] text-left text-[12px] text-[#526071]">
                    <tr>
                      <th className="px-3 py-2">Extracted line item</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC]">
                    {bill.extractedDoc.lineItems.map((line, i) => (
                      <tr key={`${line.description}-${i}`}>
                        <td className="px-3 py-2 text-[#151C2B]">{line.description}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">
                          ₹{line.amountInr.toLocaleString("en-IN")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isQuestionedLine(line.description) ? (
                            <span className="v2-badge v2-badge-waiting">Questioned</span>
                          ) : (
                            <span className="text-[12px] text-[#526071]">Standard</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[13.5px] text-[#526071]">
            No document uploaded yet. Upload your bill or load the sample telecom statement to
            cross-check amounts against your note.
          </p>
        )}

        {/* User Claim & Cross-Modal Verification */}
        <div className="space-y-2">
          <label htmlFor="bill-user-claim" className="block text-[13.5px] font-semibold text-[#151C2B]">
            Your note / disputed amounts (separate from extracted evidence)
          </label>
          <textarea
            id="bill-user-claim"
            rows={3}
            disabled={!canEdit || uploading}
            value={bill.userClaimText}
            onChange={(e) => {
              const userClaimText = e.target.value;
              invalidateVerification();
              setBill((p) => ({ ...p, userClaimText, executionPacket: null,
                auditResult: null, matchedRules: [], verdict: null }));
            }}
            className="v2-input w-full"
          />
          {canEdit && (
            <button
              type="button"
              disabled={saving || uploading}
              onClick={handleRecheckClaim}
              className="v2-btn-secondary"
            >
              Verify facts &amp; update draft
            </button>
          )}
        </div>

        {/* Discrepancy / Eligibility Banner */}
        {bill.extractedDoc && !eligibility.canExportExternalReady && (
          <div
            role="alert"
            data-testid="bill-export-blocked"
            className="rounded-[10px] border border-[#FECDCA] bg-[#FEF3F2] p-3.5 text-[13.5px] text-[#B42318] space-y-1"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4" />
              Export and positive spoken summary paused until conflict is resolved
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {eligibility.blockingReasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}

        {statusNotice && (
          <p role="status" className="text-[13px] font-medium text-[#116344]">
            {statusNotice}
          </p>
        )}

        {/* Collapsible "How I checked" */}
        <div className="border-t border-[#E2E6EC] pt-3">
          <button
            type="button"
            onClick={() => setShowAuditTrace((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#526071] hover:text-[#151C2B]"
          >
            {showAuditTrace ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
            <span>
              How I checked ({liveDiffFlags.length} diff check{liveDiffFlags.length === 1 ? "" : "s"})
            </span>
          </button>
          {showAuditTrace && (
            <div className="mt-2 rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-3 text-[13px] text-[#526071] space-y-1.5">
              <p>
                <strong>Official path:</strong> Raise the complaint first with the provider&apos;s
                Complaint Centre (TRAI TCCR). If unresolved or unsatisfactory, escalate with your
                docket number to the provider&apos;s Appellate Authority.
              </p>
              {liveDiffFlags.length === 0 ? (
                <p className="text-[#116344]">
                  All extracted totals and user-stated current-bill totals align within 5 paise.
                </p>
              ) : (
                liveDiffFlags.map((f, i) => (
                  <p key={i} className="text-[#B42318]">
                    [{f.code}] {f.explanation}
                  </p>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      {/* Draft Complaint & Handoff */}
      <section className="v2-panel p-5 space-y-4" aria-label="Bill dispute draft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="v2-section-title">2. Complaint draft</h3>
            <p className="text-[13px] text-[#526071]">
              Draft ready. Nothing has been sent.
              {!hasVerifiedRecipient &&
                " Verify the official provider complaint email or portal before sending."}
            </p>
          </div>
          <button
            type="button"
            disabled={!eligibility.canExportExternalReady}
            onClick={handleCopyDraft}
            className="v2-btn-primary"
          >
            <Copy className="h-4 w-4" />
            <span>Copy dispute draft</span>
          </button>
        </div>

        <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 text-[13.5px]">
          <p className="font-semibold text-[#151C2B]">
            Subject: {syntheticPacket.emailSubject}
          </p>
          <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed text-[#151C2B]">
            {syntheticPacket.emailBody}
          </pre>
        </div>
      </section>

      {/* Provider Reply Intake & Follow-up Tracker */}
      <section className="v2-panel p-5 space-y-4" aria-label="Provider reply and follow-up">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="v2-section-title">3. Provider reply &amp; follow-up</h3>
            <p className="text-[13px] text-[#526071]">
              Paste an SMS or email acknowledgement to extract the ticket reference and promised
              update date separately from filing proof.
            </p>
          </div>
          <span className="v2-badge v2-badge-neutral capitalize">
            Status: {bill.resolutionState.replace(/_/g, " ")}
          </span>
        </div>

        <div className="space-y-2.5">
          <label htmlFor="bill-reply-input" className="block text-[13px] font-semibold text-[#151C2B]">
            Paste provider acknowledgement
          </label>
          <textarea
            id="bill-reply-input"
            rows={2}
            disabled={!canEdit}
            value={replyInput}
            onChange={(e) => setReplyInput(e.target.value)}
            placeholder="e.g. Ticket DEMO-8421 registered 26 Dec 2026. Expect an update by 29 Dec 2026."
            className="v2-input w-full"
          />
          {canEdit && (
            <button type="button" onClick={handleParseReply} className="v2-btn-secondary">
              Extract ticket &amp; promised date
            </button>
          )}
        </div>

        {bill.replyRecord && (
          <div className="rounded-[10px] border border-[#E2E6EC] bg-[#F7F8FA] p-4 space-y-3 text-[13.5px]">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-[#526071]">Proposed ticket: </span>
                <strong className="text-[#151C2B]" data-testid="bill-ticket-ref">
                  {bill.replyRecord.ticketRef || "None detected"}
                </strong>
              </div>
              <div>
                <span className="text-[#526071]">Promised update date: </span>
                <strong className="text-[#151C2B]" data-testid="bill-promised-date">
                  {bill.replyRecord.promisedDateIso || "Not detected"}
                </strong>
              </div>
            </div>
            <p className="text-[12.5px] text-[#526071]">
              Quoted evidence: &ldquo;{bill.replyRecord.quotedEvidence}&rdquo;
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && !bill.replyRecord.confirmedByUser && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmReply}
                  className="v2-btn-primary"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirm ticket &amp; schedule check-in</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadIcs}
                className="v2-btn-secondary"
              >
                <CalendarPlus className="h-4 w-4" />
                <span>Download calendar reminder (.ics)</span>
              </button>
              {canEdit && task.state !== "completed" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onMarkResolved}
                  className="v2-btn-secondary"
                >
                  <PhoneCall className="h-4 w-4" />
                  <span>Mark resolved</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {eligibility.canPlayPositiveApprovalAudio && (
        <SpokenSummaryPlayer
          sourceText={`Bill check for ${bill.extractedDoc?.providerName || task.title}. ${
            questionedTotal !== null ? `Questioned charges total ₹${questionedTotal}. ` : ""
          }Draft ready. Nothing has been sent.`}
          targetLanguage={task.outputLanguage}
          label="Listen to bill summary"
          showLanguagePicker
        />
      )}
    </div>
  );
}
