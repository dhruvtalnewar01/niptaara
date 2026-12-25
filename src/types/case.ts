export type IndicLangCode =
  | "hi-IN"
  | "mr-IN"
  | "ta-IN"
  | "te-IN"
  | "kn-IN"
  | "ml-IN"
  | "bn-IN"
  | "gu-IN"
  | "pa-IN"
  | "od-IN"
  | "en-IN";

export interface LanguageOption {
  code: IndicLangCode;
  englishName: string;
  nativeName: string;
  scriptRegex: RegExp;
  defaultSpeaker: string;
}

export const INDIC_LANGUAGES: LanguageOption[] = [
  {
    code: "hi-IN",
    englishName: "Hindi",
    nativeName: "हिन्दी",
    scriptRegex: /[\u0900-\u097F]/,
    defaultSpeaker: "aparna_hi_customer",
  },
  {
    code: "mr-IN",
    englishName: "Marathi",
    nativeName: "मराठी",
    scriptRegex: /[\u0900-\u097F]/,
    defaultSpeaker: "ishita_mr_conversational",
  },
  {
    code: "ta-IN",
    englishName: "Tamil",
    nativeName: "தமிழ்",
    scriptRegex: /[\u0B80-\u0BFF]/,
    defaultSpeaker: "gokul_ta_narration",
  },
  {
    code: "te-IN",
    englishName: "Telugu",
    nativeName: "తెలుగు",
    scriptRegex: /[\u0C00-\u0C7F]/,
    defaultSpeaker: "kavitha_te_conversation",
  },
  {
    code: "kn-IN",
    englishName: "Kannada",
    nativeName: "ಕನ್ನಡ",
    scriptRegex: /[\u0C80-\u0CFF]/,
    defaultSpeaker: "chaitra_kn_conversation",
  },
  {
    code: "ml-IN",
    englishName: "Malayalam",
    nativeName: "മലയാളം",
    scriptRegex: /[\u0D00-\u0D7F]/,
    defaultSpeaker: "simran_en_customer",
  },
  {
    code: "bn-IN",
    englishName: "Bengali",
    nativeName: "বাংলা",
    scriptRegex: /[\u0980-\u09FF]/,
    defaultSpeaker: "arnab_bn_conversation",
  },
  {
    code: "gu-IN",
    englishName: "Gujarati",
    nativeName: "ગુજરાતી",
    scriptRegex: /[\u0A80-\u0AFF]/,
    defaultSpeaker: "bhavik_gu_conversation",
  },
  {
    code: "pa-IN",
    englishName: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    scriptRegex: /[\u0A00-\u0A7F]/,
    defaultSpeaker: "anand_pa_conversation",
  },
  {
    code: "od-IN",
    englishName: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    scriptRegex: /[\u0B00-\u0B7F]/,
    defaultSpeaker: "simran_en_customer",
  },
  {
    code: "en-IN",
    englishName: "English (India)",
    nativeName: "English",
    scriptRegex: /[A-Za-z]/,
    defaultSpeaker: "simran_en_customer",
  },
];

export type RoutingVerdict =
  | "AUTO_READY"
  | "CLARIFY_REQUIRED"
  | "HUMAN_ESCALATION_HOLD";

export type DocumentCategory =
  | "telecom_bill"
  | "utility_bill"
  | "bank_statement"
  | "insurance_claim"
  | "notice"
  | "other";

export type RegulatoryAuthority = "TRAI" | "RBI" | "IRDAI" | "CPA_2019";

export interface ExtractedDoc {
  providerName: string | null;
  documentType: DocumentCategory;
  accountOrPolicyId: string | null;
  invoiceOrRefNo: string | null;
  billedAmountInr: number | null;
  dueDateIso: string | null;
  billingPeriod: string | null;
  customerName?: string | null;
  escalationEmails: string[];
  lineItems: Array<{ description: string; amountInr: number }>;
  rawProvenancePages: number[];
}

export interface DiscrepancyFlag {
  code:
    | "AMOUNT_MISMATCH"
    | "MISSING_ACCOUNT_ID"
    | "MISSING_INVOICE_NO"
    | "DATE_CONFLICT";
  severity: "warning" | "blocking";
  field: string;
  voiceValue: string | null;
  documentValue: string | null;
  explanation: string;
}

export interface StatutoryRule {
  ruleId: string;
  authority: RegulatoryAuthority;
  title: string;
  clauseText: string;
  requiredFields: string[];
  evidenceChecklist: string[];
  escalationWindowDays: number;
}

export interface StatutoryRuleVector extends StatutoryRule {
  embedding: number[];
}

export interface StatutoryRuleMatch {
  ruleId: string;
  authority: RegulatoryAuthority;
  title: string;
  clauseText: string;
  requiredFields: string[];
  evidenceChecklist: string[];
  similarityScore: number;
}

export interface PrismDecision {
  questionId: string;
  label: string;
  type: "noul" | "choice" | "score";
  value: string | number;
  probability: number;
}

export interface PrismGateResult {
  verdict: RoutingVerdict;
  decisions: PrismDecision[];
  missingFields: string[];
  evidenceCompleteProb: number;
  executionRiskScore: number;
  escalationTier: string;
  readyForDispatchProb: number;
  latencyMs: number;
}

export interface ExecutionPacket {
  emailSubject: string;
  recipientGuidance: string;
  emailBody: string;
  portalFields: Array<{ label: string; value: string }>;
  escalationSchedule: Array<{
    dayOffset: number;
    action: string;
    authority: string;
  }>;
  icsMeta?: {
    summary: string;
    description: string;
    followUpDays: number;
  };
}

export interface AuditCheck {
  claim: string;
  verified: boolean;
  sourceRef: string;
}

export interface AuditResult {
  passed: boolean;
  modelUsed: string;
  checks: AuditCheck[];
  latencyMs?: number;
}

export interface NativeBriefing {
  languageCode: IndicLangCode;
  text: string;
  audioBase64: string | null;
}

export interface NiptaaraCaseRecord {
  id: string;
  createdAtIso: string;
  updatedAtIso: string;
  languageCode: IndicLangCode;
  status: "intake" | "gated" | "packet_ready" | "exported";
  sourceFileName: string;
  extractedDoc: ExtractedDoc | null;
  voiceTranscript: string;
  detectedVoiceLanguage?: string;
  discrepancyFlags: DiscrepancyFlag[];
  matchedRules: Array<{
    ruleId: string;
    authority: RegulatoryAuthority;
    title: string;
    clauseText: string;
    similarityScore: number;
    evidenceChecklist?: string[];
  }>;
  prismResult: {
    verdict: RoutingVerdict;
    evidenceCompleteProb: number;
    executionRiskScore: number;
    escalationTier: string;
    readyForDispatchProb: number;
    decisions?: PrismDecision[];
    missingFields?: string[];
  } | null;
  executionPacket: ExecutionPacket | null;
  auditResult: AuditResult | null;
  nativeBriefing: NativeBriefing | null;
  telemetryMs: Record<string, number>;
}

export interface EvalCaseSpec {
  id: string;
  tier: "A" | "B" | "C";
  title: string;
  category: DocumentCategory;
  expectedVerdict: RoutingVerdict;
  expectedDiscrepancyCodes: DiscrepancyFlag["code"][];
  expectedAuthority: RegulatoryAuthority;
  extractedDoc: ExtractedDoc;
  voiceTranscript: string;
  groundTruthFields: {
    providerName: string | null;
    accountOrPolicyId: string | null;
    invoiceOrRefNo: string | null;
    billedAmountInr: number | null;
    dueDateIso: string | null;
  };
}

export interface EvalCaseResult {
  id: string;
  tier: "A" | "B" | "C";
  title: string;
  category: DocumentCategory;
  expectedVerdict: RoutingVerdict;
  predictedVerdict: RoutingVerdict;
  verdictCorrect: boolean;
  fieldF1: number;
  contradictionDetected: boolean;
  expectedContradiction: boolean;
  falseAutoSend: boolean;
  discrepancyCodes: DiscrepancyFlag["code"][];
  latencyMs: number;
}

export interface LanguageHealthResult {
  code: IndicLangCode;
  englishName: string;
  nativeName: string;
  translateOk: boolean;
  nativeScriptValid: boolean;
  ttsOk: boolean;
  audioBytes: number;
  mp3HeaderValid: boolean;
  translatedSample: string;
  latencyMs: number;
  error?: string;
}

export interface EvalSummary {
  executedAtIso: string;
  mode: "deterministic" | "languages" | "full";
  totalCases: number;
  fieldFidelityF1: number;
  verdictAccuracy: number;
  falseAutoSendRate: number;
  contradictionCatchRate: number;
  languagesPassing: number;
  totalLanguages: number;
}
