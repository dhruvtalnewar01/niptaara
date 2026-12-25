import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SarvamGatewayError,
  createSarvamClient,
  mapErrorToNextResponse,
  withSarvamRetry,
} from "@/lib/sarvam/client";
import { checkRateLimit, getRateLimitKey } from "@/lib/sarvam/rate-limit";
import { DOC_AI_EXTRACTION_SCHEMA } from "@/lib/sarvam/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4.0 MiB Vercel serverless limit

const ALLOWED_DOCUMENT_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
]);

const docLanguageSchema = z
  .string()
  .trim()
  .min(2)
  .max(16)
  .regex(/^(indic|[a-z]{2,3}-[A-Za-z]{2,4})$/, "Invalid document language code.");

function resolveDocumentMimeType(rawType: string, fileName: string): string | null {
  const normalizedType = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (ALLOWED_DOCUMENT_MIMES.has(normalizedType)) {
    return normalizedType === "image/jpg" ? "image/jpeg" : normalizedType;
  }

  if (!normalizedType || normalizedType === "application/octet-stream") {
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith(".pdf")) return "application/pdf";
    if (lowerName.endsWith(".png")) return "image/png";
    if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) return "image/jpeg";
  }

  return null;
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(getRateLimitKey(req, "doc-start"), 20, 60_000);
    if (!rl.allowed) {
      throw new SarvamGatewayError(
        429,
        "RATE_LIMITED",
        "Document upload rate limit reached. Wait briefly and retry.",
        true,
        rl.retryAfterSeconds
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Request body must be valid multipart/form-data.",
        false
      );
    }

    const rawFile = formData.get("file");
    if (!rawFile || typeof rawFile !== "object" || !("arrayBuffer" in rawFile)) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Missing required 'file' field in multipart/form-data.",
        false
      );
    }

    const file = rawFile as Blob & { name?: string };
    const fileName =
      typeof file.name === "string" && file.name.trim() ? file.name.trim() : "document.pdf";

    if (file.size <= 0) {
      throw new SarvamGatewayError(400, "BAD_REQUEST", "Uploaded document file is empty.", false);
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Document file exceeds the 4.0 MB serverless upload limit.",
        false
      );
    }

    const contentType = resolveDocumentMimeType(file.type, fileName);
    if (!contentType) {
      throw new SarvamGatewayError(
        400,
        "BAD_REQUEST",
        "Unsupported document format. Upload a PDF, PNG, or JPEG file.",
        false
      );
    }

    const rawLanguage = formData.get("language");
    let language = "en-IN";
    if (typeof rawLanguage === "string" && rawLanguage.trim().length > 0) {
      const parsedLang = docLanguageSchema.safeParse(rawLanguage);
      if (!parsedLang.success) {
        throw new SarvamGatewayError(
          400,
          "BAD_REQUEST",
          parsedLang.error.issues[0]?.message ?? "Invalid language parameter.",
          false
        );
      }
      language = parsedLang.data;
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const client = createSarvamClient();

    const job = await withSarvamRetry(() =>
      client.docAi.extract({
        file: [
          {
            data: buffer,
            filename: fileName,
            contentType,
            contentLength: buffer.length,
          },
        ],
        schema: JSON.stringify(DOC_AI_EXTRACTION_SCHEMA),
        language,
        output_format: "json",
        mode: "basic",
      })
    );

    return NextResponse.json({
      jobId: job.job_id,
      status: job.status === "pending" ? "queued" : "processing",
    });
  } catch (err) {
    return mapErrorToNextResponse(err);
  }
}
