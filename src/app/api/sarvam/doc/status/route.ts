import { NextResponse } from "next/server";
import type { SarvamAI } from "sarvamai";
import { z } from "zod";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { documentTypeEnum } from "@/lib/sarvam/schemas";
import type { DocumentCategory, ExtractedDoc } from "@/types/case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const jobIdSchema = z
  .string()
  .trim()
  .min(8, "Invalid jobId parameter.")
  .max(128, "Invalid jobId parameter.")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid jobId format.");

function asNonEmptyString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (
    /^(?:null|none|n\/a|na|pending|not\s+(?:specified|available|allotted|applicable)|to\s+be\s+(?:notified|assigned|confirmed)|--)$/i.test(
      trimmed
    ) ||
    /claim ref pending|not yet allotted/i.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

function asNumberOrNull(val: unknown): number | null {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === "string") {
    const cleaned = val.replace(/[₹,\s]|rs\.?|inr/gi, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asDocumentType(val: unknown): DocumentCategory {
  const parsed = documentTypeEnum.safeParse(val);
  if (parsed.success) return parsed.data;
  if (typeof val === "string") {
    const lower = val.toLowerCase();
    if (/telecom|postpaid|prepaid|broadband|mobile|airtel|jio|vodafone|bsnl/.test(lower)) {
      return "telecom_bill";
    }
    if (/insurance|claim|policy|hospital|health|irdai|tpa/.test(lower)) {
      return "insurance_claim";
    }
    if (/bank|upi|debit|credit|statement|transaction|utr|rbi/.test(lower)) {
      return "bank_statement";
    }
    if (/utility|electric|water|gas|power|bescom|mseb|discom/.test(lower)) {
      return "utility_bill";
    }
    if (/notice|summons|legal|warning|demand/.test(lower)) {
      return "notice";
    }
  }
  return "other";
}

function extractCleanEmails(raw: string): string[] {
  const matches = raw.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g);
  return matches ? matches.map((m) => m.toLowerCase()) : [];
}

function asEscalationEmails(val: unknown): string[] {
  const emails = new Set<string>();
  if (Array.isArray(val)) {
    for (const item of val) {
      if (typeof item === "string") {
        for (const e of extractCleanEmails(item)) {
          emails.add(e);
        }
      }
    }
  } else if (typeof val === "string" && val.trim().length > 0) {
    for (const e of extractCleanEmails(val)) {
      emails.add(e);
    }
  }
  // Prioritize nodal/grievance officer emails first when multiple are present
  return Array.from(emails).sort((a, b) => {
    const score = (e: string) => (/nodal|grievance|ombudsman|appellate/.test(e) ? 0 : 1);
    return score(a) - score(b);
  });
}

function asLineItems(val: unknown): Array<{ description: string; amountInr: number }> {
  if (!Array.isArray(val)) return [];
  const items: Array<{ description: string; amountInr: number }> = [];
  for (const entry of val) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const description = asNonEmptyString(row.description);
    const amountInr = asNumberOrNull(row.amount_inr ?? row.amountInr);
    if (description && amountInr !== null) {
      items.push({ description, amountInr });
    }
  }
  return items;
}

function extractProvenancePages(annotations: unknown): number[] {
  const pages = new Set<number>();

  function walk(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item);
      }
      return;
    }

    const record = node as Record<string, unknown>;
    if (Array.isArray(record.sources)) {
      for (const source of record.sources) {
        if (source && typeof source === "object") {
          const srcObj = source as Record<string, unknown>;
          const pageVal = srcObj.page_num ?? srcObj.pageNum;
          if (typeof pageVal === "number" && Number.isInteger(pageVal) && pageVal > 0) {
            pages.add(pageVal);
          }
        }
      }
    }

    for (const [key, value] of Object.entries(record)) {
      if ((key === "page_num" || key === "pageNum") && typeof value === "number") {
        if (Number.isInteger(value) && value > 0) {
          pages.add(value);
        }
      } else if (key !== "sources" && typeof value === "object" && value !== null) {
        walk(value);
      }
    }
  }

  walk(annotations);
  return Array.from(pages).sort((a, b) => a - b);
}

function normalizeExtractedDoc(
  result: Record<string, unknown>,
  annotations: Record<string, unknown>
): ExtractedDoc {
  return {
    providerName: asNonEmptyString(result.provider_name ?? result.providerName),
    documentType: asDocumentType(result.document_type ?? result.documentType),
    accountOrPolicyId: asNonEmptyString(result.account_or_policy_id ?? result.accountOrPolicyId),
    invoiceOrRefNo: asNonEmptyString(result.invoice_or_ref_no ?? result.invoiceOrRefNo),
    billedAmountInr: asNumberOrNull(result.billed_amount_inr ?? result.billedAmountInr),
    dueDateIso: asNonEmptyString(result.due_date ?? result.dueDateIso),
    billingPeriod: asNonEmptyString(result.billing_period ?? result.billingPeriod),
    customerName: asNonEmptyString(result.customer_name ?? result.customerName),
    escalationEmails: asEscalationEmails(result.escalation_contacts ?? result.escalationEmails),
    lineItems: asLineItems(result.line_items ?? result.lineItems),
    rawProvenancePages: extractProvenancePages(annotations),
  };
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "doc-status"), 60, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Document status polling rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    const url = new URL(req.url);
    const parsedJobId = jobIdSchema.safeParse(url.searchParams.get("jobId") ?? "");
    if (!parsedJobId.success) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        parsedJobId.error.issues[0]?.message ?? "Missing or invalid jobId query parameter.",
        false
      );
    }

    const jobId = parsedJobId.data;
    const client = createSarvamClient();

    const st = await withSarvamRetry(() => client.docAi.getStatus(jobId));
    const statusLower = st.status.toLowerCase();

    if (statusLower === "completed" || statusLower === "partially_completed") {
      const results = await withSarvamRetry(() => client.docAi.getResults(jobId));
      const extractPayload =
        "type" in results && results.type === "extract"
          ? results
          : "result" in results
            ? (results as unknown as SarvamAI.DocAiExtractResults)
            : null;

      if (!extractPayload || !extractPayload.result || typeof extractPayload.result !== "object") {
        throw new SarvamGatewayError(
          502,
          "UPSTREAM_ERROR",
          "Sarvam Document AI returned malformed extraction results.",
          true
        );
      }

      const extracted = normalizeExtractedDoc(
        extractPayload.result,
        extractPayload.annotations ?? {}
      );
      const pageCount =
        extractPayload.usage?.pages_total ?? st.usage?.pages_total ?? st.usage?.pages_processed;

      return NextResponse.json({
        status: "completed",
        extracted,
        pageCount,
        latencyMs: Date.now() - startedAt,
      });
    }

    if (statusLower === "failed" || statusLower === "rejected") {
      return NextResponse.json({
        status: "failed",
        error: st.error?.message ?? "Document extraction failed",
        latencyMs: Date.now() - startedAt,
      });
    }

    return NextResponse.json({
      status: "processing",
      pageCount: st.usage?.pages_total,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
