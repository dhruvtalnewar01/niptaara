import { generalSchema } from "@/lib/tasks/general-schema";
import { NextResponse } from "next/server";
import { z } from "zod";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  clearSessionCookieHeader,
  createSessionCookieHeader,
  enforceMutationOrigin,
  getSessionUser,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  importGuestTasksIntoPersonal,
  listUserSpaces,
  registerOrSignInUser,
  StoreApiError,
} from "@/lib/server/store";
import type { TaskArtifact } from "@/types/task";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const signInSchema = z.object({
  action: z.enum(["signin", "register"]).default("signin"),
  email: z.string().trim().email().max(180),
  displayName: z.string().trim().min(1).max(80).optional(),
  password: z.string().min(1).max(128).optional(),
  locale: indicLangEnum.optional(),
  outputLanguage: indicLangEnum.optional(),
  timeZone: z.string().trim().min(2).max(80).optional(),
});

const logoutSchema = z.object({
  action: z.literal("logout"),
});

const guestTaskImportItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(240),
  description: z.string().max(4000).optional(),
  sourceExcerpt: z.string().max(4000).optional(),
  mode: z.enum(["do_for_me", "do_with_me", "help_start"]),
  skill: z.enum(["quote", "study_start", "bill_dispute", "rehearsal", "general", "checklist"]),
  requestedOutcome: z.enum([
    "accepted_artifact",
    "external_handoff",
    "practice_summary",
    "started_progress",
    "delegated_completion",
    "simple_done",
  ]),
  state: z
    .enum([
      "captured",
      "planning",
      "working",
      "needs_input",
      "review",
      "action_pending",
      "uncertain",
      "performed",
      "waiting",
      "failed",
      "completed",
      "cancelled",
    ])
    .optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueReason: z.string().max(240).nullable().optional(),
  timeZone: z.string().max(80).optional(),
  outputLanguage: indicLangEnum.optional(),
  isLegacyImported: z.boolean().optional(),
  quoteData: z.record(z.string(), z.unknown()).nullable().optional(),
  studyData: z.record(z.string(), z.unknown()).nullable().optional(),
  rehearsalData: z.record(z.string(), z.unknown()).nullable().optional(),
  billData: z.record(z.string(), z.unknown()).nullable().optional(),
  generalData: generalSchema.nullable().optional(),
  createdAtIso: z.string().max(64).optional(),
  updatedAtIso: z.string().max(64).optional(),
});

const guestArtifactImportSchema = z.object({
  id: z.string().trim().min(1).max(120),
  taskId: z.string().trim().min(1).max(120),
  revision: z.number().int().min(1),
  kind: z.enum([
    "quote_document",
    "study_outline",
    "bill_letter",
    "rehearsal_script",
    "general_draft",
    "dubbed_media",
  ]),
  title: z.string().trim().min(1).max(240),
  contentMarkdown: z.string().max(60_000),
  contentHtml: z.string().max(120_000).optional(),
  emailSubject: z.string().max(400).optional(),
  emailBody: z.string().max(20_000).optional(),
  contentDigest: z.string().trim().min(8).max(128),
  language: indicLangEnum,
  computedTotalPaise: z.number().int().nullable().optional(),
  validationPassed: z.boolean(),
  validationNotes: z.array(z.string().max(400)).max(20),
  reviewStatus: z.enum(["pending", "accepted", "stale", "rejected"]),
  createdAtIso: z.string().max(64),
});

const importGuestSchema = z.object({
  action: z.literal("import_guest"),
  tasks: z.array(guestTaskImportItemSchema).min(1).max(50),
  artifacts: z.array(guestArtifactImportSchema).max(100).optional(),
});

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await getSessionUser(req);
    const spaces = user ? await listUserSpaces(user.id) : [];
    return NextResponse.json(
      {
        authenticated: Boolean(user),
        user,
        spaces,
        requestId,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const actionVal =
      rawBody && typeof rawBody === "object" && "action" in rawBody
        ? (rawBody as Record<string, unknown>).action
        : "signin";

    if (actionVal === "logout") {
      const parsedLogout = logoutSchema.safeParse(rawBody);
      if (!parsedLogout.success) {
        throw new StoreApiError(400, "VALIDATION_ERROR", "Invalid logout payload.");
      }
      const res = NextResponse.json({
        authenticated: false,
        user: null,
        requestId,
      });
      res.headers.set("Set-Cookie", clearSessionCookieHeader());
      return res;
    }

    if (actionVal === "import_guest") {
      const user = await requireSessionUser(req);
      const parsedImport = importGuestSchema.safeParse(rawBody);
      if (!parsedImport.success) {
        const issue = parsedImport.error.issues[0];
        throw new StoreApiError(
          400,
          "VALIDATION_ERROR",
          issue?.message ?? "Invalid guest import payload.",
          { field: issue?.path.join(".") }
        );
      }

      const typedItems = parsedImport.data.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        sourceExcerpt: t.sourceExcerpt,
        mode: t.mode,
        skill: t.skill,
        requestedOutcome: t.requestedOutcome,
        state: t.state,
        dueDate: t.dueDate,
        dueReason: t.dueReason,
        timeZone: t.timeZone,
        outputLanguage: t.outputLanguage,
        isLegacyImported: t.isLegacyImported,
        quoteData: (t.quoteData ?? null) as never,
        studyData: (t.studyData ?? null) as never,
        rehearsalData: (t.rehearsalData ?? null) as never,
        billData: (t.billData ?? null) as never,
        generalData: (t.generalData ?? null) as never,
        createdAtIso: t.createdAtIso,
        updatedAtIso: t.updatedAtIso,
      }));

      const result = await importGuestTasksIntoPersonal(
        user.id,
        typedItems,
        (parsedImport.data.artifacts ?? []) as TaskArtifact[]
      );

      return NextResponse.json({
        ...result,
        destinationSpaceKind: "personal",
        requestId,
      });
    }

    const parsedSignIn = signInSchema.safeParse(rawBody);
    if (!parsedSignIn.success) {
      const issue = parsedSignIn.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid sign-in request.",
        { field: issue?.path.join(".") }
      );
    }

    const { user, personalSpace, isNewUser } = await registerOrSignInUser(
      parsedSignIn.data
    );
    const spaces = await listUserSpaces(user.id);

    const res = NextResponse.json({
      authenticated: true,
      user,
      personalSpace,
      spaces,
      isNewUser,
      requestId,
    });
    res.headers.set("Set-Cookie", createSessionCookieHeader(user));
    return res;
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
