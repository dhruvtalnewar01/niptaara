import { NextResponse } from "next/server";
import { z } from "zod";
import { indicLangEnum } from "@/lib/sarvam/schemas";
import {
  buildApiErrorResponse,
  enforceMutationOrigin,
  makeRequestId,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  createServerTasksBatch,
  listServerTasks,
  StoreApiError,
} from "@/lib/server/store";
import type { TaskState } from "@/types/task";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const taskStateEnum = z.enum([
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
]);

const taskItemInputSchema = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().max(5000).optional(),
  sourceExcerpt: z.string().max(4000).optional(),
  mode: z.enum(["do_for_me", "do_with_me", "help_start"]).default("do_for_me"),
  skill: z
    .enum(["quote", "study_start", "bill_dispute", "rehearsal", "general", "checklist"])
    .default("general"),
  requestedOutcome: z
    .enum([
      "accepted_artifact",
      "external_handoff",
      "practice_summary",
      "started_progress",
      "delegated_completion",
      "simple_done",
    ])
    .optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueReason: z.string().max(240).nullable().optional(),
  timeZone: z.string().trim().max(80).optional(),
  outputLanguage: indicLangEnum.optional(),
  structuredHint: z.record(z.string(), z.unknown()).optional(),
});

const createTasksPayloadSchema = z.union([
  z.object({
    spaceId: z.string().trim().max(120).optional(),
    clientRequestId: z.string().trim().min(1).max(140).optional(),
    rawCaptureText: z.string().max(8000).optional(),
    items: z.array(taskItemInputSchema).min(1).max(20),
  }),
  taskItemInputSchema.extend({
    spaceId: z.string().trim().max(120).optional(),
    clientRequestId: z.string().trim().min(1).max(140).optional(),
    rawCaptureText: z.string().max(8000).optional(),
  }),
]);

export async function GET(req: Request) {
  const requestId = makeRequestId();
  try {
    const user = await requireSessionUser(req);
    const url = new URL(req.url);

    const spaceId = url.searchParams.get("spaceId")?.trim() || undefined;
    const rawState = url.searchParams.get("state")?.trim() || undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;
    const includeArchived = url.searchParams.get("includeArchived") === "true";
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit ? Math.min(Math.max(1, Number(rawLimit) || 50), 50) : 50;

    let validatedState: TaskState | undefined;
    if (rawState) {
      const parsedState = taskStateEnum.safeParse(rawState);
      if (!parsedState.success) {
        throw new StoreApiError(400, "INVALID_STATE_FILTER", `Unknown state filter '${rawState}'.`);
      }
      validatedState = parsedState.data;
    }

    const tasks = await listServerTasks(user.id, {
      spaceId,
      state: validatedState,
      search,
      includeArchived,
      limit,
    });

    return NextResponse.json({
      tasks,
      count: tasks.length,
      requestId,
    });
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = makeRequestId();
  try {
    enforceMutationOrigin(req);
    const user = await requireSessionUser(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new StoreApiError(400, "BAD_JSON", "Request body must be valid JSON.");
    }

    const parsed = createTasksPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StoreApiError(
        400,
        "VALIDATION_ERROR",
        issue?.message ?? "Invalid task creation payload.",
        { field: issue?.path.join(".") }
      );
    }

    const data = parsed.data;
    const items = "items" in data ? data.items : [data];

    const result = await createServerTasksBatch(user.id, {
      spaceId: data.spaceId,
      clientRequestId: data.clientRequestId,
      rawCaptureText: data.rawCaptureText,
      items,
    });

    return NextResponse.json(
      {
        tasks: result.tasks,
        task: result.tasks[0] ?? null,
        replayed: result.replayed,
        requestId,
      },
      { status: result.replayed ? 200 : 201 }
    );
  } catch (err) {
    return buildApiErrorResponse(err, requestId);
  }
}
