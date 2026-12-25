"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Database,
  FileSearch,
  FolderKanban,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { VoiceAiOrb } from "@/components/ui/VoiceAiOrb";
import AuditLogPanel from "@/components/workspace/AuditLogPanel";
import ExecutionPacketPanel from "@/components/workspace/ExecutionPacketPanel";
import IntakePanel, {
  SarvamErrorBanner,
  parseSarvamHttpError,
  type SarvamErrorState,
} from "@/components/workspace/IntakePanel";
import NativeAudioBrief from "@/components/workspace/NativeAudioBrief";
import PrismGateCard from "@/components/workspace/PrismGateCard";
import VerificationPanel, {
  formatInrAmount,
} from "@/components/workspace/VerificationPanel";
import { verifyCrossModalDiscrepancies } from "@/lib/domain/diff-verifier";
import { truncateAtSentenceBoundary } from "@/lib/sarvam/schemas";
import { getCaseById, saveCase } from "@/lib/storage/case-store";
import {
  INDIC_LANGUAGES,
  type AuditResult,
  type DiscrepancyFlag,
  type ExecutionPacket,
  type ExtractedDoc,
  type IndicLangCode,
  type NativeBriefing,
  type NiptaaraCaseRecord,
  type StatutoryRuleMatch,
} from "@/types/case";

function generateCaseUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `case-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function createEmptyExtractedDoc(): ExtractedDoc {
  return {
    providerName: null,
    documentType: "other",
    accountOrPolicyId: null,
    invoiceOrRefNo: null,
    billedAmountInr: null,
    dueDateIso: null,
    billingPeriod: null,
    customerName: null,
    escalationEmails: [],
    lineItems: [],
    rawProvenancePages: [],
  };
}

function applyClarificationsToDoc(
  baseDoc: ExtractedDoc,
  clarifications?: Record<string, string>
): ExtractedDoc {
  if (!clarifications) return baseDoc;
  const next: ExtractedDoc = {
    ...baseDoc,
    escalationEmails: [...baseDoc.escalationEmails],
    lineItems: [...baseDoc.lineItems],
    rawProvenancePages: [...baseDoc.rawProvenancePages],
  };

  if (clarifications.providerName?.trim()) {
    next.providerName = clarifications.providerName.trim();
  }
  if (clarifications.accountOrPolicyId?.trim()) {
    next.accountOrPolicyId = clarifications.accountOrPolicyId.trim();
  }
  if (clarifications.invoiceOrRefNo?.trim()) {
    next.invoiceOrRefNo = clarifications.invoiceOrRefNo.trim();
  }
  if (clarifications.billedAmountInr?.trim()) {
    const num = Number(clarifications.billedAmountInr.replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0) {
      next.billedAmountInr = num;
    }
  }
  if (clarifications.dueDateIso?.trim()) {
    next.dueDateIso = clarifications.dueDateIso.trim();
  }
  if (clarifications.escalationEmail?.trim()) {
    const email = clarifications.escalationEmail.trim().toLowerCase();
    if (!next.escalationEmails.includes(email)) {
      next.escalationEmails = [email, ...next.escalationEmails];
    }
  }

  return next;
}

function buildExecutiveSummaryEnglish(
  doc: ExtractedDoc,
  packet: ExecutionPacket,
  rules: Array<{ authority: string; ruleId: string }>,
  audit: AuditResult | null
): string {
  const provider = doc.providerName || "your service provider";
  const amountText =
    doc.billedAmountInr !== null
      ? formatInrAmount(doc.billedAmountInr)
      : "the disputed amount";
  const refText = doc.invoiceOrRefNo
    ? `reference ${doc.invoiceOrRefNo}`
    : "your case record";
  const topAuthority =
    rules[0]?.authority === "CPA_2019"
      ? "Consumer Protection Act 2019"
      : rules[0]?.authority || "applicable Indian consumer regulations";
  const recipient = packet.recipientGuidance || "the Nodal Grievance Officer";
  const auditNote =
    audit && !audit.passed
      ? "Please review the flagged audit items carefully before sending."
      : "All factual numbers and identifiers passed cross-model verification.";

  return [
    `Your escalation draft against ${provider} for ${amountText} under ${refText} is ready for ${recipient}.`,
    `It cites ${topAuthority} statutory remedies and includes a follow-up reminder.`,
    auditNote,
  ]
    .join(" ")
    .slice(0, 950);
}

function WorkspaceWorkbench() {
  const searchParams = useSearchParams();
  const queryCaseId = searchParams.get("caseId");
  const { languageCode } = useNiptaaraLanguage();

  const [caseId, setCaseId] = useState<string>("");
  const [createdAtIso, setCreatedAtIso] = useState<string>("");
  const [caseStatus, setCaseStatus] =
    useState<NiptaaraCaseRecord["status"]>("intake");
  const [isLoadingSavedCase, setIsLoadingSavedCase] = useState(false);

  // Stage inputs
  const [extractedDoc, setExtractedDoc] = useState<ExtractedDoc | null>(null);
  const [sourceFileName, setSourceFileName] = useState<string>("");
  const [docByteSize, setDocByteSize] = useState<number | null>(null);
  const [docPageCount, setDocPageCount] = useState<number | null>(null);
  const [voiceTranscript, setVoiceTranscript] = useState<string>("");
  const [detectedVoiceLanguage, setDetectedVoiceLanguage] = useState<
    string | undefined
  >(undefined);

  // Pipeline outputs
  const [hasExecutedGate, setHasExecutedGate] = useState(false);
  const [discrepancyFlags, setDiscrepancyFlags] = useState<DiscrepancyFlag[]>(
    []
  );
  const [matchedRules, setMatchedRules] = useState<
    NiptaaraCaseRecord["matchedRules"]
  >([]);
  const [prismResult, setPrismResult] =
    useState<NiptaaraCaseRecord["prismResult"]>(null);
  const [executionPacket, setExecutionPacket] =
    useState<ExecutionPacket | null>(null);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);
  const [nativeBriefing, setNativeBriefing] = useState<NativeBriefing | null>(
    null
  );
  const [telemetryMs, setTelemetryMs] = useState<Record<string, number>>({});

  // Loading & error states
  const [isRunningGate, setIsRunningGate] = useState(false);
  const [isGeneratingPacket, setIsGeneratingPacket] = useState(false);
  const [isAuditing, setIsAuditing] = useState(false);
  const [isLocalizing, setIsLocalizing] = useState(false);
  const [isSynthesizingAudio, setIsSynthesizingAudio] = useState(false);
  const [apiError, setApiError] = useState<SarvamErrorState | null>(null);
  const [savedNotice, setSavedNotice] = useState<string>("");

  const lastActionRef = useRef<(() => void) | null>(null);

  const persistRecord = useCallback(
    async (overrides: Partial<NiptaaraCaseRecord> & { id?: string }) => {
      const id = overrides.id || caseId || generateCaseUuid();
      const nowIso = new Date().toISOString();
      const created = overrides.createdAtIso || createdAtIso || nowIso;

      if (!caseId) setCaseId(id);
      if (!createdAtIso) setCreatedAtIso(created);

      const record: NiptaaraCaseRecord = {
        id,
        createdAtIso: created,
        updatedAtIso: nowIso,
        languageCode: overrides.languageCode ?? languageCode,
        status: overrides.status ?? caseStatus,
        sourceFileName:
          overrides.sourceFileName ?? (sourceFileName || "Text / Voice Intake"),
        extractedDoc:
          overrides.extractedDoc !== undefined
            ? overrides.extractedDoc
            : extractedDoc,
        voiceTranscript: overrides.voiceTranscript ?? voiceTranscript,
        detectedVoiceLanguage:
          overrides.detectedVoiceLanguage ?? detectedVoiceLanguage,
        discrepancyFlags: overrides.discrepancyFlags ?? discrepancyFlags,
        matchedRules: overrides.matchedRules ?? matchedRules,
        prismResult:
          overrides.prismResult !== undefined
            ? overrides.prismResult
            : prismResult,
        executionPacket:
          overrides.executionPacket !== undefined
            ? overrides.executionPacket
            : executionPacket,
        auditResult:
          overrides.auditResult !== undefined
            ? overrides.auditResult
            : auditResult,
        nativeBriefing:
          overrides.nativeBriefing !== undefined
            ? overrides.nativeBriefing
            : nativeBriefing,
        telemetryMs: overrides.telemetryMs ?? telemetryMs,
      };

      await saveCase(record);
      setSavedNotice("Saved locally");
    },
    [
      auditResult,
      caseId,
      caseStatus,
      createdAtIso,
      detectedVoiceLanguage,
      discrepancyFlags,
      executionPacket,
      extractedDoc,
      languageCode,
      matchedRules,
      nativeBriefing,
      prismResult,
      sourceFileName,
      telemetryMs,
      voiceTranscript,
    ]
  );

  // Restore saved case if ?caseId=... is supplied
  useEffect(() => {
    if (!queryCaseId) return;
    let cancelled = false;
    setIsLoadingSavedCase(true);
    setApiError(null);

    void getCaseById(queryCaseId)
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setApiError({
            status: 404,
            code: "CASE_NOT_FOUND",
            message: `Saved case "${queryCaseId}" was not found in browser storage.`,
            retryable: false,
          });
          return;
        }
        setCaseId(found.id);
        setCreatedAtIso(found.createdAtIso);
        setCaseStatus(found.status);
        setSourceFileName(found.sourceFileName);
        setExtractedDoc(found.extractedDoc);
        setDocByteSize(null);
        setDocPageCount(found.extractedDoc?.rawProvenancePages.length || null);
        setVoiceTranscript(found.voiceTranscript);
        setDetectedVoiceLanguage(found.detectedVoiceLanguage);
        setDiscrepancyFlags(found.discrepancyFlags);
        setMatchedRules(found.matchedRules);
        setPrismResult(found.prismResult);
        setExecutionPacket(found.executionPacket);
        setAuditResult(found.auditResult);
        setNativeBriefing(found.nativeBriefing);
        setTelemetryMs(found.telemetryMs ?? {});
        setHasExecutedGate(
          Boolean(found.prismResult || found.matchedRules.length > 0)
        );
        setSavedNotice("Loaded from local ledger");
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSavedCase(false);
      });

    return () => {
      cancelled = true;
    };
  }, [queryCaseId]);

  const handleResetWorkspace = () => {
    setCaseId("");
    setCreatedAtIso("");
    setCaseStatus("intake");
    setExtractedDoc(null);
    setSourceFileName("");
    setDocByteSize(null);
    setDocPageCount(null);
    setVoiceTranscript("");
    setDetectedVoiceLanguage(undefined);
    setHasExecutedGate(false);
    setDiscrepancyFlags([]);
    setMatchedRules([]);
    setPrismResult(null);
    setExecutionPacket(null);
    setAuditResult(null);
    setNativeBriefing(null);
    setTelemetryMs({});
    setApiError(null);
    setSavedNotice("");
    lastActionRef.current = null;
  };

  const handleDocumentExtracted = (payload: {
    extracted: ExtractedDoc;
    fileName: string;
    byteSize: number;
    pageCount: number | null;
    latencyMs: number;
  }) => {
    const nextId = caseId || generateCaseUuid();
    const nextCreated = createdAtIso || new Date().toISOString();
    const nextTelemetry = { ...telemetryMs, docAi: payload.latencyMs };

    setCaseId(nextId);
    setCreatedAtIso(nextCreated);
    setCaseStatus("intake");
    setExtractedDoc(payload.extracted);
    setSourceFileName(payload.fileName);
    setDocByteSize(payload.byteSize);
    setDocPageCount(payload.pageCount);
    setTelemetryMs(nextTelemetry);
    setHasExecutedGate(false);
    setPrismResult(null);
    setExecutionPacket(null);
    setAuditResult(null);
    setNativeBriefing(null);
    setDiscrepancyFlags([]);
    setMatchedRules([]);
    setApiError(null);

    void persistRecord({
      id: nextId,
      createdAtIso: nextCreated,
      status: "intake",
      sourceFileName: payload.fileName,
      extractedDoc: payload.extracted,
      discrepancyFlags: [],
      matchedRules: [],
      prismResult: null,
      executionPacket: null,
      auditResult: null,
      nativeBriefing: null,
      telemetryMs: nextTelemetry,
    });
  };

  const handleClearDocument = () => {
    setExtractedDoc(null);
    setSourceFileName("");
    setDocByteSize(null);
    setDocPageCount(null);
    setDiscrepancyFlags([]);
    setHasExecutedGate(false);
    setPrismResult(null);
    setExecutionPacket(null);
    setAuditResult(null);
    setNativeBriefing(null);
  };

  const handleVoiceTranscribed = (payload: {
    transcript: string;
    detectedLanguage?: string;
    latencyMs: number;
    engine: "stt" | "dictate";
  }) => {
    const nextTranscript = voiceTranscript.trim()
      ? `${voiceTranscript.trim()}\n${payload.transcript}`.trim()
      : payload.transcript;
    const nextTelemetry = { ...telemetryMs, voice: payload.latencyMs };

    setVoiceTranscript(nextTranscript);
    if (payload.detectedLanguage) {
      setDetectedVoiceLanguage(payload.detectedLanguage);
    }
    setTelemetryMs(nextTelemetry);
  };

  const runStage4LocalizationAndTts = async (
    doc: ExtractedDoc,
    packet: ExecutionPacket,
    rules: NiptaaraCaseRecord["matchedRules"],
    audit: AuditResult | null,
    targetLang: IndicLangCode,
    baseTelemetry: Record<string, number>,
    activeCaseId: string,
    activeCreatedIso: string
  ) => {
    lastActionRef.current = () =>
      void runStage4LocalizationAndTts(
        doc,
        packet,
        rules,
        audit,
        targetLang,
        baseTelemetry,
        activeCaseId,
        activeCreatedIso
      );

    setApiError(null);
    setIsLocalizing(true);
    setIsSynthesizingAudio(false);

    try {
      const englishSummary = buildExecutiveSummaryEnglish(
        doc,
        packet,
        rules,
        audit
      );

      const locRes = await fetch("/api/sarvam/localize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText: englishSummary,
          targetLanguage: targetLang,
        }),
      });

      if (!locRes.ok) {
        const errState = await parseSarvamHttpError(locRes);
        setApiError(errState);
        setIsLocalizing(false);
        return;
      }

      const locJson = (await locRes.json()) as {
        translatedText: string;
        targetLanguage: IndicLangCode;
        latencyMs: number;
      };

      const translatedText = (locJson.translatedText ?? "").trim();
      const targetLangMeta = INDIC_LANGUAGES.find((l) => l.code === targetLang);
      if (
        !translatedText ||
        (targetLang !== "en-IN" &&
          targetLangMeta &&
          !targetLangMeta.scriptRegex.test(translatedText))
      ) {
        setApiError({
          status: 502,
          code: "LOCALIZATION_INVALID_SCRIPT",
          message: `Mayura returned empty or non-native output for ${targetLangMeta?.englishName ?? targetLang}. Retry this step before synthesizing audio.`,
          retryable: true,
        });
        setIsLocalizing(false);
        return;
      }

      const nextTelemetry1: Record<string, number> = {
        ...baseTelemetry,
        localize: locJson.latencyMs ?? 0,
      };
      const partialBriefing: NativeBriefing = {
        languageCode: targetLang,
        text: translatedText,
        audioBase64: null,
      };
      setTelemetryMs(nextTelemetry1);
      setNativeBriefing(partialBriefing);
      setIsLocalizing(false);

      await persistRecord({
        id: activeCaseId,
        createdAtIso: activeCreatedIso,
        languageCode: targetLang,
        status: "packet_ready",
        extractedDoc: doc,
        matchedRules: rules,
        executionPacket: packet,
        auditResult: audit,
        nativeBriefing: partialBriefing,
        telemetryMs: nextTelemetry1,
      });

      const ttsInputText = truncateAtSentenceBoundary(translatedText, 1800);
      lastActionRef.current = () =>
        void synthesizeAudioOnly(
          doc,
          packet,
          rules,
          audit,
          targetLang,
          translatedText,
          nextTelemetry1,
          activeCaseId,
          activeCreatedIso
        );

      await synthesizeAudioOnly(
        doc,
        packet,
        rules,
        audit,
        targetLang,
        ttsInputText,
        nextTelemetry1,
        activeCaseId,
        activeCreatedIso,
        translatedText
      );
    } catch (err) {
      setIsLocalizing(false);
      setIsSynthesizingAudio(false);
      setApiError({
        status: 502,
        code: "BRIEFING_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to generate localized spoken briefing.",
        retryable: true,
      });
    }
  };

  const synthesizeAudioOnly = async (
    doc: ExtractedDoc,
    packet: ExecutionPacket,
    rules: NiptaaraCaseRecord["matchedRules"],
    audit: AuditResult | null,
    targetLang: IndicLangCode,
    ttsInputText: string,
    telemetryBeforeTts: Record<string, number>,
    activeCaseId: string,
    activeCreatedIso: string,
    fullLocalizedText?: string
  ) => {
    setApiError(null);
    setIsSynthesizingAudio(true);

    try {
      const cappedText = truncateAtSentenceBoundary(ttsInputText, 1800);
      if (!cappedText) {
        setApiError({
          status: 400,
          code: "EMPTY_NATIVE_SCRIPT",
          message: "Localized briefing text is empty; skipping audio synthesis.",
          retryable: false,
        });
        setIsSynthesizingAudio(false);
        return;
      }

      const ttsRes = await fetch("/api/sarvam/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nativeText: cappedText,
          languageCode: targetLang,
        }),
      });

      if (!ttsRes.ok) {
        const errState = await parseSarvamHttpError(ttsRes);
        setApiError(errState);
        setIsSynthesizingAudio(false);
        return;
      }

      const ttsJson = (await ttsRes.json()) as {
        audioBase64: string;
        mimeType: string;
        latencyMs: number;
      };

      const displayText = fullLocalizedText ?? cappedText;
      const finalBriefing: NativeBriefing = {
        languageCode: targetLang,
        text: displayText,
        audioBase64: ttsJson.audioBase64,
      };
      const finalTelemetry: Record<string, number> = {
        ...telemetryBeforeTts,
        tts: ttsJson.latencyMs ?? 0,
      };

      setNativeBriefing(finalBriefing);
      setTelemetryMs(finalTelemetry);
      setIsSynthesizingAudio(false);

      await persistRecord({
        id: activeCaseId,
        createdAtIso: activeCreatedIso,
        languageCode: targetLang,
        status: "packet_ready",
        extractedDoc: doc,
        matchedRules: rules,
        executionPacket: packet,
        auditResult: audit,
        nativeBriefing: finalBriefing,
        telemetryMs: finalTelemetry,
      });
    } catch (err) {
      setIsSynthesizingAudio(false);
      setApiError({
        status: 502,
        code: "TTS_SYNTHESIS_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to synthesize Bulbul v4 Flash spoken briefing.",
        retryable: true,
      });
    }
  };

  const handleRunRiskGate = async () => {
    lastActionRef.current = () => void handleRunRiskGate();
    setApiError(null);
    setIsRunningGate(true);

    const activeCaseId = caseId || generateCaseUuid();
    const activeCreatedIso = createdAtIso || new Date().toISOString();
    setCaseId(activeCaseId);
    setCreatedAtIso(activeCreatedIso);

    const workingDoc = extractedDoc ?? createEmptyExtractedDoc();

    try {
      // 1. Deterministic cross-modal diff check
      const flags = verifyCrossModalDiscrepancies(workingDoc, voiceTranscript);
      setDiscrepancyFlags(flags);
      setHasExecutedGate(true);

      // 2. Statutory vector retrieval (embeddinggemma-2 + local cosine)
      const queryParts = [
        workingDoc.providerName ?? "",
        workingDoc.documentType !== "other" ? workingDoc.documentType : "",
        workingDoc.lineItems.map((i) => i.description).join(" "),
        voiceTranscript.trim(),
      ]
        .filter(Boolean)
        .join(" ")
        .trim();

      const queryText =
        queryParts.length >= 2
          ? queryParts.slice(0, 7500)
          : "Indian consumer billing dispute grievance";

      const retrieveRes = await fetch("/api/sarvam/retrieve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queryText,
          categoryHint: workingDoc.documentType,
        }),
      });

      if (!retrieveRes.ok) {
        const errState = await parseSarvamHttpError(retrieveRes);
        setApiError(errState);
        setIsRunningGate(false);
        return;
      }

      const retrieveJson = (await retrieveRes.json()) as {
        rules: StatutoryRuleMatch[];
        latencyMs: number;
      };
      const retrievedRules: NiptaaraCaseRecord["matchedRules"] = (
        retrieveJson.rules ?? []
      ).map((r) => ({
        ruleId: r.ruleId,
        authority: r.authority,
        title: r.title,
        clauseText: r.clauseText,
        similarityScore: r.similarityScore,
        evidenceChecklist: r.evidenceChecklist,
      }));
      setMatchedRules(retrievedRules);

      const telemetryAfterRetrieve: Record<string, number> = {
        ...telemetryMs,
        retrieve: retrieveJson.latencyMs ?? 0,
      };
      setTelemetryMs(telemetryAfterRetrieve);

      await persistRecord({
        id: activeCaseId,
        createdAtIso: activeCreatedIso,
        status: "intake",
        extractedDoc: workingDoc,
        discrepancyFlags: flags,
        matchedRules: retrievedRules,
        telemetryMs: telemetryAfterRetrieve,
      });

      const runPrismOnly = async () => {
        setApiError(null);
        setIsRunningGate(true);
        try {
          const prismRes = await fetch("/api/sarvam/prism-gate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              extractedDoc: workingDoc,
              voiceIntent:
                voiceTranscript.trim() ||
                `Formal grievance review for ${workingDoc.providerName || "uploaded document"}`,
              discrepancyFlags: flags,
              matchedRules: retrievedRules,
            }),
          });

          if (!prismRes.ok) {
            const errState = await parseSarvamHttpError(prismRes);
            setApiError(errState);
            setIsRunningGate(false);
            return;
          }

          const prismJson = (await prismRes.json()) as {
            verdict: NonNullable<NiptaaraCaseRecord["prismResult"]>["verdict"];
            decisions: NonNullable<NiptaaraCaseRecord["prismResult"]>["decisions"];
            missingFields: string[];
            evidenceCompleteProb: number;
            executionRiskScore: number;
            escalationTier: string;
            readyForDispatchProb: number;
            latencyMs: number;
          };

          const nextPrism: NiptaaraCaseRecord["prismResult"] = {
            verdict: prismJson.verdict,
            evidenceCompleteProb: prismJson.evidenceCompleteProb,
            executionRiskScore: prismJson.executionRiskScore,
            escalationTier: prismJson.escalationTier,
            readyForDispatchProb: prismJson.readyForDispatchProb,
            decisions: prismJson.decisions,
            missingFields: prismJson.missingFields,
          };

          const nextTelemetry: Record<string, number> = {
            ...telemetryAfterRetrieve,
            prism: prismJson.latencyMs ?? 0,
          };

          setPrismResult(nextPrism);
          setCaseStatus("gated");
          setTelemetryMs(nextTelemetry);
          setExecutionPacket(null);
          setAuditResult(null);
          setNativeBriefing(null);
          setIsRunningGate(false);

          await persistRecord({
            id: activeCaseId,
            createdAtIso: activeCreatedIso,
            status: "gated",
            extractedDoc: workingDoc,
            discrepancyFlags: flags,
            matchedRules: retrievedRules,
            prismResult: nextPrism,
            executionPacket: null,
            auditResult: null,
            nativeBriefing: null,
            telemetryMs: nextTelemetry,
          });
        } catch (err) {
          setIsRunningGate(false);
          setApiError({
            status: 502,
            code: "PRISM_GATE_ERROR",
            message:
              err instanceof Error
                ? err.message
                : "Failed to run Sarvam Prism execution-risk gate.",
            retryable: true,
          });
        }
      };

      lastActionRef.current = () => void runPrismOnly();
      await runPrismOnly();
    } catch (err) {
      setIsRunningGate(false);
      setApiError({
        status: 502,
        code: "RISK_GATE_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to complete statutory retrieval and Prism gating.",
        retryable: true,
      });
    }
  };

  const runAuditAndStage4 = async (
    effectiveDoc: ExtractedDoc,
    packet: ExecutionPacket,
    rules: NiptaaraCaseRecord["matchedRules"],
    clarifications: Record<string, string> | undefined,
    telemetryAfterExec: Record<string, number>,
    activeCaseId: string,
    activeCreatedIso: string
  ) => {
    setApiError(null);
    setIsAuditing(true);

    try {
      const auditRes = await fetch("/api/sarvam/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extractedDoc: effectiveDoc,
          matchedRules: rules,
          clarifications,
          packet,
        }),
      });

      if (!auditRes.ok) {
        const errState = await parseSarvamHttpError(auditRes);
        setApiError(errState);
        setIsAuditing(false);
        return;
      }

      const auditJson = (await auditRes.json()) as AuditResult;
      const telemetryAfterAudit: Record<string, number> = {
        ...telemetryAfterExec,
        audit: auditJson.latencyMs ?? 0,
      };
      setAuditResult(auditJson);
      setTelemetryMs(telemetryAfterAudit);
      setIsAuditing(false);

      await persistRecord({
        id: activeCaseId,
        createdAtIso: activeCreatedIso,
        status: "packet_ready",
        extractedDoc: effectiveDoc,
        executionPacket: packet,
        auditResult: auditJson,
        telemetryMs: telemetryAfterAudit,
      });

      await runStage4LocalizationAndTts(
        effectiveDoc,
        packet,
        rules,
        auditJson,
        languageCode,
        telemetryAfterAudit,
        activeCaseId,
        activeCreatedIso
      );
    } catch (err) {
      setIsAuditing(false);
      setApiError({
        status: 502,
        code: "AUDIT_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to run Token Factory cross-model audit.",
        retryable: true,
      });
    }
  };

  const handleGeneratePacket = async (
    clarifications?: Record<string, string>
  ) => {
    lastActionRef.current = () => void handleGeneratePacket(clarifications);
    setApiError(null);
    setIsGeneratingPacket(true);

    const activeCaseId = caseId || generateCaseUuid();
    const activeCreatedIso = createdAtIso || new Date().toISOString();
    const baseDoc = extractedDoc ?? createEmptyExtractedDoc();
    const effectiveDoc = applyClarificationsToDoc(baseDoc, clarifications);
    setExtractedDoc(effectiveDoc);

    try {
      // 1. Draft grounded packet via sarvam-105b
      const execRes = await fetch("/api/sarvam/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extractedDoc: effectiveDoc,
          voiceTranscript:
            voiceTranscript.trim() ||
            `Billing or claim dispute regarding ${effectiveDoc.providerName || "document"}`,
          matchedRules,
          clarifications,
          languageCode,
        }),
      });

      if (!execRes.ok) {
        const errState = await parseSarvamHttpError(execRes);
        setApiError(errState);
        setIsGeneratingPacket(false);
        return;
      }

      const execJson = (await execRes.json()) as {
        packet: ExecutionPacket;
        latencyMs: number;
      };

      const packet = execJson.packet;
      const telemetryAfterExec: Record<string, number> = {
        ...telemetryMs,
        execute: execJson.latencyMs ?? 0,
      };
      setExecutionPacket(packet);
      setTelemetryMs(telemetryAfterExec);
      setCaseStatus("packet_ready");
      setIsGeneratingPacket(false);

      await persistRecord({
        id: activeCaseId,
        createdAtIso: activeCreatedIso,
        status: "packet_ready",
        extractedDoc: effectiveDoc,
        executionPacket: packet,
        auditResult: null,
        telemetryMs: telemetryAfterExec,
      });

      // 2. Cross-model factual audit on Token Factory + Stage 4 native briefing
      lastActionRef.current = () =>
        void runAuditAndStage4(
          effectiveDoc,
          packet,
          matchedRules,
          clarifications,
          telemetryAfterExec,
          activeCaseId,
          activeCreatedIso
        );

      await runAuditAndStage4(
        effectiveDoc,
        packet,
        matchedRules,
        clarifications,
        telemetryAfterExec,
        activeCaseId,
        activeCreatedIso
      );
    } catch (err) {
      setIsGeneratingPacket(false);
      setIsAuditing(false);
      setApiError({
        status: 502,
        code: "EXECUTION_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to draft or audit the execution packet.",
        retryable: true,
      });
    }
  };

  const handleRegenerateAudio = async (targetLanguage: IndicLangCode) => {
    if (!executionPacket) return;
    const activeCaseId = caseId || generateCaseUuid();
    const activeCreatedIso = createdAtIso || new Date().toISOString();
    const doc = extractedDoc ?? createEmptyExtractedDoc();
    await runStage4LocalizationAndTts(
      doc,
      executionPacket,
      matchedRules,
      auditResult,
      targetLanguage,
      telemetryMs,
      activeCaseId,
      activeCreatedIso
    );
  };

  const handleMarkExported = () => {
    setCaseStatus("exported");
    void persistRecord({ status: "exported" });
  };

  const showEmptyPipeline = !hasExecutedGate && !isRunningGate;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 lg:px-8">
      {/* Workbench Header Strip */}
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="glass-badge badge-sapphire px-2.5 py-0.5 font-mono text-[11px] font-semibold">
              8 Sarvam Engines
            </span>
            <span className="glass-badge badge-iris px-2.5 py-0.5 font-mono text-[11px] font-semibold">
              10 Indic Languages
            </span>
            <span className="glass-badge badge-emerald px-2.5 py-0.5 font-mono text-[11px] font-semibold">
              TRAI · RBI · IRDAI · CPA 2019
            </span>
          </div>
          <h1 className="text-[clamp(1.75rem,2.6vw,2.3rem)] font-bold tracking-[-0.03em] text-[#0F172A] leading-[1.12]">
            Resolution Workbench
          </h1>
          <p className="text-sm text-[#475569]">
            Multimodal extraction, cross-modal verification, calibrated Prism
            risk gate, and audited grievance dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {caseId && (
            <span className="glass-badge border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs text-[#334155] tabular-nums">
              Case {caseId.slice(0, 8)}
            </span>
          )}
          {savedNotice && (
            <span className="glass-badge border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-1 text-xs font-medium text-[#065F46]">
              <Database className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
              {savedNotice}
            </span>
          )}
          <Link
            href="/cases"
            className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A]"
          >
            <FolderKanban className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
            <span>View Ledger</span>
          </Link>
          {(caseId || extractedDoc || voiceTranscript) && (
            <button
              type="button"
              onClick={handleResetWorkspace}
              className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
              <span>New Case</span>
            </button>
          )}
        </div>
      </div>

      {isLoadingSavedCase ? (
        <div className="glass-card rounded-[8px] p-8 text-center">
          <Loader2
            className="mx-auto h-6 w-6 animate-spin text-[#0F4C81]"
            strokeWidth={1.75}
          />
          <p className="mt-2 text-sm font-medium text-[#334155]">
            Loading saved case record from browser storage...
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[424px_1fr]">
          {/* Left Rail: Intake Controls */}
          <IntakePanel
            extractedDoc={extractedDoc}
            sourceFileName={sourceFileName}
            docByteSize={docByteSize}
            docPageCount={docPageCount}
            voiceTranscript={voiceTranscript}
            detectedVoiceLanguage={detectedVoiceLanguage}
            telemetryMs={telemetryMs}
            isRunningGate={isRunningGate}
            apiError={null}
            onDocumentExtracted={handleDocumentExtracted}
            onClearDocument={handleClearDocument}
            onTranscriptChange={setVoiceTranscript}
            onVoiceTranscribed={handleVoiceTranscribed}
            onRunRiskGate={() => void handleRunRiskGate()}
            onError={setApiError}
            onRetryLastAction={
              lastActionRef.current ? () => lastActionRef.current?.() : undefined
            }
          />

          {/* Right Column: Progressive 4-Stage Pipeline Canvas */}
          <div className="min-w-0 space-y-6">
            {apiError && (
              <SarvamErrorBanner
                error={apiError}
                onDismiss={() => setApiError(null)}
                onRetry={
                  lastActionRef.current
                    ? () => lastActionRef.current?.()
                    : undefined
                }
              />
            )}
            {showEmptyPipeline ? (
              <section className="glass-card glass-specular glass-accent-prism p-6 sm:p-8 space-y-7">
                <div className="flex flex-col-reverse items-center justify-between gap-6 sm:flex-row">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] badge-sapphire shadow-sm">
                      <FileSearch className="h-5 w-5" strokeWidth={1.85} />
                    </div>
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
                        <span>Live 4-Stage Verification Engine</span>
                      </div>
                      <h2 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.025em] text-[#0F172A]">
                        Verification &amp; Execution Pipeline
                      </h2>
                      <p className="max-w-[54ch] text-sm leading-relaxed text-[#475569]">
                        Upload an Indian bill, bank statement, or insurance
                        claim, or load a real sample scenario on the left. Add
                        your spoken or typed complaint, then run &quot;Verify
                        &amp; Run Risk Gate&quot; to inspect live outputs across
                        every stage.
                      </p>
                    </div>
                  </div>

                  <VoiceAiOrb
                    size="lg"
                    active={Boolean(extractedDoc || voiceTranscript.trim())}
                    label="Niptaara Voice AI Core"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {[
                    {
                      step: "01",
                      badge: "badge-sapphire",
                      border: "hover:border-[#93C5FD]",
                      dot: "bg-[#2563EB]",
                      title: "Document AI & Cross-Modal Diff",
                      desc: "Extracts structured amounts, account/policy IDs, dates, and nodal contacts; catches spoken contradictions.",
                    },
                    {
                      step: "02",
                      badge: "badge-amber",
                      border: "hover:border-[#FCD34D]",
                      dot: "bg-[#D97706]",
                      title: "Sarvam Prism Execution-Risk Gate",
                      desc: "Calibrates completeness, execution risk (1-5), escalation tier, and dispatch readiness before drafting.",
                    },
                    {
                      step: "03",
                      badge: "badge-emerald",
                      border: "hover:border-[#6EE7B7]",
                      dot: "bg-[#059669]",
                      title: "Grounded Packet & Cross-Model Audit",
                      desc: "Drafts formal escalation email, portal checklist, and timeline via Sarvam-105B, audited by Token Factory.",
                    },
                    {
                      step: "04",
                      badge: "badge-coral",
                      border: "hover:border-[#F9A8D4]",
                      dot: "bg-[#DB2777]",
                      title: "Native Briefing & Spoken Approval",
                      desc: "Translates summary via Mayura in 10 Indian scripts and synthesizes Bulbul v4 Flash MP3 audio.",
                    },
                  ].map((stage) => (
                    <div
                      key={stage.step}
                      className={`glass-panel-sub glass-specular p-4.5 space-y-2 transition-all duration-200 ${stage.border}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`glass-badge ${stage.badge} px-2 py-0.5 font-mono text-[11px] font-semibold`}
                        >
                          STAGE {stage.step}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full ${stage.dot} opacity-75`}
                        />
                      </div>
                      <h3 className="text-[14.5px] font-semibold tracking-tight text-[#0F172A]">
                        {stage.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#475569]">
                        {stage.desc}
                      </p>
                    </div>
                  ))}
                </div>

                {extractedDoc && (
                  <div className="glass-panel-sub border border-[#A7F3D0] bg-[#ECFDF5]/85 px-4 py-3 text-xs font-medium text-[#065F46]">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.85}
                      />
                      <span>
                        Document extracted ({sourceFileName}). Click &quot;Verify
                        &amp; Run Risk Gate&quot; on the left to continue to
                        Stage 1 and Stage 2.
                      </span>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <>
                <VerificationPanel
                  extractedDoc={extractedDoc}
                  voiceTranscript={voiceTranscript}
                  discrepancyFlags={discrepancyFlags}
                  matchedRules={matchedRules}
                  docLatencyMs={telemetryMs.docAi}
                  retrieveLatencyMs={telemetryMs.retrieve}
                  isLoadingRules={isRunningGate && matchedRules.length === 0}
                />

                {isRunningGate && !prismResult ? (
                  <section className="glass-card rounded-[8px] p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#0F4C81]">
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        strokeWidth={1.75}
                      />
                      <span>
                        Running Sarvam Prism calibration and deterministic risk
                        policy...
                      </span>
                    </div>
                    <div className="h-12 animate-pulse rounded-[6px] bg-slate-200/80" />
                    <div className="grid grid-cols-2 gap-3">
                      <div className="h-14 animate-pulse rounded-[6px] bg-slate-200/80" />
                      <div className="h-14 animate-pulse rounded-[6px] bg-slate-200/80" />
                    </div>
                  </section>
                ) : (
                  <PrismGateCard
                    extractedDoc={extractedDoc}
                    discrepancyFlags={discrepancyFlags}
                    prismResult={prismResult}
                    prismLatencyMs={telemetryMs.prism}
                    isGeneratingPacket={isGeneratingPacket}
                    hasGeneratedPacket={Boolean(executionPacket)}
                    onGeneratePacket={(clarifications) =>
                      void handleGeneratePacket(clarifications)
                    }
                  />
                )}

                {isGeneratingPacket && !executionPacket ? (
                  <section className="glass-card rounded-[8px] p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#0F4C81]">
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        strokeWidth={1.75}
                      />
                      <span>
                        Drafting grounded escalation packet via Sarvam-105B...
                      </span>
                    </div>
                    <div className="h-40 animate-pulse rounded-[6px] bg-slate-200/80" />
                  </section>
                ) : (
                  <>
                    <ExecutionPacketPanel
                      packet={executionPacket}
                      extractedDoc={extractedDoc}
                      executeLatencyMs={telemetryMs.execute}
                      onExported={handleMarkExported}
                    />
                    <AuditLogPanel
                      auditResult={auditResult}
                      isAuditing={isAuditing}
                      auditLatencyMs={telemetryMs.audit}
                    />
                  </>
                )}

                <NativeAudioBrief
                  briefing={nativeBriefing}
                  telemetryMs={telemetryMs}
                  isLocalizing={isLocalizing}
                  isSynthesizingAudio={isSynthesizingAudio}
                  onRegenerate={(lang) => void handleRegenerateAudio(lang)}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] px-6 py-10">
          <div className="glass-card rounded-[8px] p-8 text-center text-sm text-[#334155]">
            Initializing resolution workbench...
          </div>
        </div>
      }
    >
      <WorkspaceWorkbench />
    </Suspense>
  );
}
