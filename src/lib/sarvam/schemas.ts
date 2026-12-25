import { z } from "zod";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";

export const indicLangEnum = z.enum([
  "hi-IN",
  "mr-IN",
  "ta-IN",
  "te-IN",
  "kn-IN",
  "ml-IN",
  "bn-IN",
  "gu-IN",
  "pa-IN",
  "od-IN",
  "en-IN",
]);

export const documentTypeEnum = z.enum([
  "telecom_bill",
  "utility_bill",
  "bank_statement",
  "insurance_claim",
  "notice",
  "other",
]);

export const authorityEnum = z.enum(["TRAI", "RBI", "IRDAI", "CPA_2019"]);

export const extractedDocSchema = z.object({
  providerName: z.string().nullable(),
  documentType: documentTypeEnum,
  accountOrPolicyId: z.string().nullable(),
  invoiceOrRefNo: z.string().nullable(),
  billedAmountInr: z.number().nullable(),
  dueDateIso: z.string().nullable(),
  billingPeriod: z.string().nullable(),
  customerName: z.string().nullable().optional(),
  escalationEmails: z.array(z.string()),
  lineItems: z.array(
    z.object({
      description: z.string(),
      amountInr: z.number(),
    })
  ),
  rawProvenancePages: z.array(z.number()),
});

export const discrepancyFlagSchema = z.object({
  code: z.enum([
    "AMOUNT_MISMATCH",
    "MISSING_ACCOUNT_ID",
    "MISSING_INVOICE_NO",
    "DATE_CONFLICT",
  ]),
  severity: z.enum(["warning", "blocking"]),
  field: z.string(),
  voiceValue: z.string().nullable(),
  documentValue: z.string().nullable(),
  explanation: z.string(),
});

export const matchedRuleInputSchema = z.object({
  ruleId: z.string(),
  authority: authorityEnum,
  title: z.string(),
  clauseText: z.string(),
  requiredFields: z.array(z.string()).optional(),
  evidenceChecklist: z.array(z.string()).optional(),
  similarityScore: z.number(),
});

export const retrieveRequestSchema = z.object({
  queryText: z.string().min(2).max(8000),
  categoryHint: documentTypeEnum.optional(),
});

export const prismGateRequestSchema = z.object({
  extractedDoc: extractedDocSchema,
  voiceIntent: z.string().max(12000),
  discrepancyFlags: z.array(discrepancyFlagSchema),
  matchedRules: z.array(matchedRuleInputSchema),
});

export const executeRequestSchema = z.object({
  extractedDoc: extractedDocSchema,
  voiceTranscript: z.string().max(12000),
  matchedRules: z.array(matchedRuleInputSchema),
  clarifications: z.record(z.string(), z.string()).optional(),
  languageCode: indicLangEnum.optional(),
});

export const auditRequestSchema = z.object({
  extractedDoc: extractedDocSchema,
  matchedRules: z.array(matchedRuleInputSchema),
  clarifications: z.record(z.string(), z.string()).optional(),
  packet: z.object({
    emailSubject: z.string(),
    recipientGuidance: z.string(),
    emailBody: z.string(),
    portalFields: z.array(z.object({ label: z.string(), value: z.string() })),
    escalationSchedule: z.array(
      z.object({
        dayOffset: z.number(),
        action: z.string(),
        authority: z.string(),
      })
    ),
  }),
});

export const localizeRequestSchema = z.object({
  sourceText: z.string().min(2).max(2000),
  targetLanguage: indicLangEnum,
});

export const ttsRequestSchema = z.object({
  nativeText: z.string().min(1).max(1800),
  languageCode: indicLangEnum,
  speaker: z.string().optional(),
});

export function truncateAtSentenceBoundary(text: string, maxChars = 1800): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;

  const sliced = trimmed.slice(0, maxChars);
  const minCutIndex = Math.floor(maxChars * 0.6);
  let lastBoundary = -1;

  for (let i = sliced.length - 1; i >= minCutIndex; i -= 1) {
    const ch = sliced[i];
    if (ch === "।" || ch === "." || ch === "!" || ch === "?") {
      lastBoundary = i + 1;
      break;
    }
  }

  if (lastBoundary > minCutIndex) {
    return sliced.slice(0, lastBoundary).trim();
  }

  const lastSpace = sliced.lastIndexOf(" ");
  if (lastSpace > minCutIndex) {
    return sliced.slice(0, lastSpace).trim();
  }

  return sliced.trim();
}

export const evalsRequestSchema = z.object({
  mode: z
    .enum(["deterministic", "languages", "single_language", "full"])
    .default("deterministic"),
  languageCode: indicLangEnum.optional(),
});

export const DOC_AI_EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    provider_name: {
      type: "string",
      description:
        "Name of the telecom operator, utility provider, bank, or insurance company issuing the document.",
    },
    document_type: {
      type: "string",
      enum: [
        "telecom_bill",
        "utility_bill",
        "bank_statement",
        "insurance_claim",
        "notice",
        "other",
      ],
      description: "Category of the uploaded Indian bill, statement, claim, or notice.",
    },
    account_or_policy_id: {
      type: "string",
      description:
        "Consumer account number, subscriber ID, customer ID, bank account masked ID, or insurance policy number.",
    },
    invoice_or_ref_no: {
      type: "string",
      description:
        "Bill invoice number, transaction reference number, UTR, claim ID, or notice reference number.",
    },
    billed_amount_inr: {
      type: "number",
      description:
        "Total disputed, billed, charged, or claimed amount in INR as a numeric value without currency symbols.",
    },
    due_date: {
      type: "string",
      description:
        "Due date, transaction date, or notice deadline formatted as YYYY-MM-DD if printed on the document.",
    },
    billing_period: {
      type: "string",
      description: "Billing cycle, statement period, or policy coverage period.",
    },
    customer_name: {
      type: "string",
      description: "Name of the billed customer or policyholder.",
    },
    escalation_contacts: {
      type: "array",
      items: { type: "string" },
      description:
        "Support, nodal officer, or grievance redressal email addresses printed on the document.",
    },
    line_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          description: { type: "string" },
          amount_inr: { type: "number" },
        },
      },
      description: "Itemized charges, deductions, penalties, or claim line items.",
    },
  },
};

export const DOMAIN_KEYTERMS: string[] = [
  "TRAI",
  "RBI",
  "IRDAI",
  "Nodal Officer",
  "Appellate Authority",
  "Ombudsman",
  "Airtel",
  "Jio",
  "Vodafone",
  "BSNL",
  "BESCOM",
  "MSEB",
  "Tata Power",
  "HDFC Bank",
  "ICICI Bank",
  "SBI",
  "Axis Bank",
  "Star Health",
  "HDFC ERGO",
  "ICICI Lombard",
  "Niva Bupa",
  "TPA",
  "UPI",
  "IMPS",
  "NEFT",
  "Consumer Protection Act",
  "E-Daakhil",
  "Invoice",
  "Policy Number",
  "Consumer Number",
  "Rupees",
];

export function mapLangForDictate(lang: IndicLangCode | "unknown"): string {
  if (lang === "unknown") return "auto";
  if (lang === "od-IN") return "or-IN";
  return lang;
}

export function getDefaultSpeakerForLang(lang: IndicLangCode): string {
  const match = INDIC_LANGUAGES.find((item) => item.code === lang);
  return match?.defaultSpeaker ?? "simran_en_customer";
}
