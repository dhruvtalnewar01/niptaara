import { reminderInstant } from "@/lib/tasks/reminder-time";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IndicLangCode } from "@/types/case";
import type {
  ApprovalManifest,
  CaptureRecord,
  CompletionBasis,
  ContentStudioDubJob,
  GeneralSkillData,
  OperatingMode,
  QuoteInputData,
  RehearsalData,
  ReminderRecord,
  RequestedOutcome,
  SpaceInvitation,
  SpaceKind,
  SpaceMembership,
  SpaceRecord,
  SpaceRole,
  StudyStartData,
  TaskArtifact,
  TaskAssignment,
  TaskEvent,
  TaskEventType,
  TaskRecord,
  TaskSkill,
  TaskState,
  UserProfile,
} from "@/types/task";
import {
  buildGeneralArtifact,
  buildInitialGeneralData,
  buildInitialRehearsalData,
  buildInitialStudyData,
  buildRehearsalArtifact,
  buildStudyMarkdownArtifact,
} from "@/lib/tasks/guided-skills";
import {
  buildQuoteArtifact,
  parseQuotePrompt,
} from "@/lib/tasks/quote-engine";
import {
  isPostgresModeConfigured,
  withPostgresStoreTransaction,
} from "@/lib/server/postgres-store";
import {
  computeContentDigest,
  defaultNextActionForState,
  markStaleArtifacts,
  mutateTaskInputs,
  reopenTask,
  TaskStateError,
  transitionTask,
} from "@/lib/tasks/state-machine";

export class StoreApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;
  readonly retryAfterSeconds?: number;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: {
      field?: string;
      retryAfterSeconds?: number;
      details?: Record<string, unknown>;
    }
  ) {
    super(message);
    this.name = "StoreApiError";
    this.status = status;
    this.code = code;
    this.field = options?.field;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.details = options?.details;
  }
}

interface StoredUserAccount {
  profile: UserProfile;
  passwordSalt: string | null;
  passwordHash: string | null;
}

interface BatchIdempotencyEntry {
  userId: string;
  clientRequestId: string;
  taskIds: string[];
  createdAtIso: string;
}

interface GuestImportLedgerEntry {
  userId: string;
  guestTaskId: string;
  importedTaskId: string;
  importedAtIso: string;
}

export interface QuotaReservation {
  id: string;
  principalKey: string;
  capability: string;
  dayIso: string;
  reservedUnits: number;
  settledUnits: number | null;
  status: "reserved" | "settled" | "released";
  createdAtIso: string;
}

export interface StoredDubJobRecord {
  ownerId: string;
  job: ContentStudioDubJob;
}

export interface StoredFollowUpDraftEntry {
  cacheKey: string;
  ownerId: string;
  taskId: string;
  reminderId: string;
  contentRevision: number;
  occurrenceKey: string;
  createdAtIso: string;
  payload: Record<string, unknown>;
}

export interface RuntimeStoreSchema {
  version: 2;
  users: Record<string, StoredUserAccount>;
  spaces: Record<string, SpaceRecord>;
  memberships: Record<string, SpaceMembership>;
  invitations: Record<string, SpaceInvitation>;
  captures: Record<string, CaptureRecord>;
  tasks: Record<string, TaskRecord>;
  assignments: Record<string, TaskAssignment>;
  artifacts: Record<string, TaskArtifact>;
  approvals: Record<string, ApprovalManifest>;
  reminders: Record<string, ReminderRecord>;
  events: TaskEvent[];
  batchIdempotency: Record<string, BatchIdempotencyEntry>;
  guestImportLedger: Record<string, GuestImportLedgerEntry>;
  quotaReservations: Record<string, QuotaReservation>;
  dubJobs: Record<string, StoredDubJobRecord>;
  followUpDraftCache?: Record<string, StoredFollowUpDraftEntry>;
}

const INVITE_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours

function createEmptyStore(): RuntimeStoreSchema {
  return {
    version: 2,
    users: {},
    spaces: {},
    memberships: {},
    invitations: {},
    captures: {},
    tasks: {},
    assignments: {},
    artifacts: {},
    approvals: {},
    reminders: {},
    events: [],
    batchIdempotency: {},
    guestImportLedger: {},
    quotaReservations: {},
    dubJobs: {},
    followUpDraftCache: {},
  };
}

let resolvedStorePath: string | null = null;

export function getRuntimeStoreFilePath(): string {
  if (resolvedStorePath) return resolvedStorePath;

  const envOverride = process.env.NIPTAARA_STORE_PATH?.trim();
  if (envOverride) {
    resolvedStorePath = path.resolve(envOverride);
    return resolvedStorePath;
  }

  if (process.env.VERCEL) {
    resolvedStorePath = path.join(os.tmpdir(), "niptaara-v2-runtime-store.json");
    return resolvedStorePath;
  }

  const localCandidate = path.resolve(process.cwd(), "data", "runtime", "store.json");
  try {
    fs.mkdirSync(path.dirname(localCandidate), { recursive: true });
    fs.accessSync(path.dirname(localCandidate), fs.constants.W_OK);
    resolvedStorePath = localCandidate;
    return resolvedStorePath;
  } catch {
    resolvedStorePath = path.join(os.tmpdir(), "niptaara-v2-runtime-store.json");
    return resolvedStorePath;
  }
}

const GLOBAL_MUTEX_KEY = "__niptaaraV2StoreMutexPromise";

function getGlobalMutex(): Promise<void> {
  const g = globalThis as unknown as Record<string, Promise<void> | undefined>;
  if (!g[GLOBAL_MUTEX_KEY]) {
    g[GLOBAL_MUTEX_KEY] = Promise.resolve();
  }
  return g[GLOBAL_MUTEX_KEY]!;
}

function setGlobalMutex(next: Promise<void>): void {
  const g = globalThis as unknown as Record<string, Promise<void> | undefined>;
  g[GLOBAL_MUTEX_KEY] = next;
}

function persistStoreAtomically(filePath: string, serialized: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf8");
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Windows NTFS can raise EPERM/EBUSY on atomic rename if briefly scanned; fall back safely and clean up tmp
    try {
      fs.writeFileSync(filePath, serialized, "utf8");
    } finally {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export type StorageMode = "postgres" | "local_file" | "ephemeral_tmp" | "misconfigured_durable";

export function getStorageModeInfo(): {
  mode: StorageMode;
  durable: boolean;
  label: string;
} {
  const pg = isPostgresModeConfigured();
  if (pg.strictDurable && !pg.hasDatabaseUrl) {
    return {
      mode: "misconfigured_durable",
      durable: false,
      label: "Durable storage enabled without DATABASE_URL",
    };
  }
  if (pg.usePostgres) {
    return {
      mode: "postgres",
      durable: true,
      label: "Managed PostgreSQL",
    };
  }
  if (process.env.VERCEL) {
    return {
      mode: "ephemeral_tmp",
      durable: false,
      label: "Ephemeral serverless tmp store",
    };
  }
  return {
    mode: "local_file",
    durable: false,
    label: "Local JSON development store",
  };
}

async function withStoreTransaction<T>(
  mutating: boolean,
  fn: (store: RuntimeStoreSchema) => Promise<T> | T
): Promise<T> {
  const pg = isPostgresModeConfigured();
  if (pg.usePostgres) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      // NEVER silently fall back to /tmp when durable storage is required
      throw new StoreApiError(
        503,
        "STORAGE_UNAVAILABLE",
        "Durable database storage is enabled, but DATABASE_URL is not configured."
      );
    }
    try {
      return await withPostgresStoreTransaction({
        connectionString,
        mutating,
        createEmptyStore,
        fn,
      });
    } catch (err) {
      if (err instanceof StoreApiError) {
        throw err;
      }
      throw new StoreApiError(
        503,
        "STORAGE_UNAVAILABLE",
        "Saved workspace database is temporarily unreachable. Existing data was preserved without overwriting."
      );
    }
  }

  const previous = getGlobalMutex();
  let release!: () => void;
  setGlobalMutex(
    new Promise<void>((resolve) => {
      release = resolve;
    })
  );

  await previous;
  try {
    const filePath = getRuntimeStoreFilePath();
    let store: RuntimeStoreSchema;

    try {
      const raw = fs.readFileSync(filePath, "utf8");
      if (!raw.trim()) {
        throw new SyntaxError("Empty store file");
      }
      const parsed = JSON.parse(raw) as Partial<RuntimeStoreSchema>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new SyntaxError("Store root must be a JSON object");
      }
      store = {
        ...createEmptyStore(),
        ...parsed,
        version: 2,
        events: Array.isArray(parsed.events) ? parsed.events : [],
        followUpDraftCache:
          parsed.followUpDraftCache && typeof parsed.followUpDraftCache === "object"
            ? parsed.followUpDraftCache
            : {},
      };
    } catch (readErr) {
      const errCode = (readErr as NodeJS.ErrnoException | null)?.code;
      if (errCode === "ENOENT") {
        store = createEmptyStore();
      } else {
        throw new StoreApiError(
          503,
          "STORAGE_READ_ERROR",
          "Saved workspace data could not be read cleanly. Existing data was preserved without overwriting."
        );
      }
    }

    const result = await fn(store);

    if (mutating) {
      persistStoreAtomically(filePath, JSON.stringify(store, null, 2));
    }

    return result;
  } finally {
    release();
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const derived = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function findMembership(
  store: RuntimeStoreSchema,
  spaceId: string,
  userId: string
): SpaceMembership | null {
  for (const m of Object.values(store.memberships)) {
    if (m.spaceId === spaceId && m.userId === userId) {
      return m;
    }
  }
  return null;
}

function findPersonalSpaceForUser(store: RuntimeStoreSchema, userId: string): SpaceRecord {
  for (const space of Object.values(store.spaces)) {
    if (space.ownerId === userId && space.kind === "personal") {
      return space;
    }
  }
  const nowIso = new Date().toISOString();
  const user = store.users[userId]?.profile;
  const personalSpace: SpaceRecord = {
    id: `space_${crypto.randomUUID()}`,
    kind: "personal",
    name: "Personal",
    ownerId: userId,
    createdAtIso: nowIso,
  };
  store.spaces[personalSpace.id] = personalSpace;

  const membership: SpaceMembership = {
    id: `mem_${crypto.randomUUID()}`,
    spaceId: personalSpace.id,
    userId,
    displayName: user?.displayName ?? "Owner",
    email: user?.email ?? "",
    role: "owner",
    joinedAtIso: nowIso,
  };
  store.memberships[membership.id] = membership;
  return personalSpace;
}

function appendRedactedEvent(
  store: RuntimeStoreSchema,
  params: {
    taskId: string;
    spaceId: string;
    actorId: string;
    actorLabel: string;
    eventType: TaskEventType;
    summary: string;
    evidenceClass?: TaskEvent["evidenceClass"];
    isPrivateSourceRedacted?: boolean;
    nowIso?: string;
  }
): TaskEvent {
  const evt: TaskEvent = {
    id: `evt_${crypto.randomUUID()}`,
    taskId: params.taskId,
    spaceId: params.spaceId,
    actorId: params.actorId,
    actorLabel: params.actorLabel,
    eventType: params.eventType,
    summary: params.summary,
    evidenceClass: params.evidenceClass ?? "system",
    isPrivateSourceRedacted: params.isPrivateSourceRedacted ?? true,
    createdAtIso: params.nowIso ?? new Date().toISOString(),
  };
  store.events.push(evt);
  return evt;
}

function projectTaskForViewer(task: TaskRecord, viewerUserId: string): TaskRecord {
  if (task.creatorId === viewerUserId) {
    return task;
  }
  // Never expose raw private sourceExcerpt or captureId to another user
  return {
    ...task,
    captureId: null,
    sourceExcerpt: "",
  };
}

/* ========================================================================== *
 * User Auth, Preferences, Guest Import, Export & Account Deletion            *
 * ========================================================================== */

export async function getUserProfileById(userId: string): Promise<UserProfile | null> {
  return withStoreTransaction(false, (store) => {
    return store.users[userId]?.profile ?? null;
  });
}

export interface RegisterOrSignInInput {
  email: string;
  displayName?: string;
  password?: string;
  locale?: IndicLangCode;
  outputLanguage?: IndicLangCode;
  timeZone?: string;
}

export async function registerOrSignInUser(
  input: RegisterOrSignInInput
): Promise<{ user: UserProfile; personalSpace: SpaceRecord; isNewUser: boolean }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new StoreApiError(400, "INVALID_EMAIL", "Enter a valid email address.", {
      field: "email",
    });
  }

  return withStoreTransaction(true, (store) => {
    const existing = Object.values(store.users).find(
      (u) => u.profile.email.toLowerCase() === normalizedEmail
    );

    if (existing) {
      if (existing.passwordHash && existing.passwordSalt) {
        if (!input.password || !verifyPassword(input.password, existing.passwordSalt, existing.passwordHash)) {
          throw new StoreApiError(
            401,
            "INVALID_CREDENTIALS",
            "Incorrect email or password."
          );
        }
      }
      const personalSpace = findPersonalSpaceForUser(store, existing.profile.id);
      return {
        user: existing.profile,
        personalSpace,
        isNewUser: false,
      };
    }

    const nowIso = new Date().toISOString();
    const userId = `usr_${crypto.randomUUID()}`;
    const derivedName =
      input.displayName?.trim() ||
      normalizedEmail.split("@")[0]?.replace(/[._-]+/g, " ") ||
      "Member";

    const locale = input.locale ?? "en-IN";
    const profile: UserProfile = {
      id: userId,
      displayName: derivedName.charAt(0).toUpperCase() + derivedName.slice(1),
      email: normalizedEmail,
      locale,
      outputLanguage: input.outputLanguage ?? locale,
      timeZone: input.timeZone?.trim() || "Asia/Kolkata",
      quietHoursStart: null,
      quietHoursEnd: null,
      audioAutoPlay: false,
      createdAtIso: nowIso,
    };

    let passwordSalt: string | null = null;
    let passwordHash: string | null = null;
    if (input.password && input.password.length > 0) {
      passwordSalt = crypto.randomBytes(16).toString("hex");
      passwordHash = hashPassword(input.password, passwordSalt);
    }

    store.users[userId] = {
      profile,
      passwordSalt,
      passwordHash,
    };

    const personalSpace = findPersonalSpaceForUser(store, userId);

    // Bind any existing pending assignments addressed to this email where membership already exists
    for (const assignment of Object.values(store.assignments)) {
      if (
        assignment.assigneeEmail.toLowerCase() === normalizedEmail &&
        !assignment.assigneeUserId
      ) {
        const mem = findMembership(store, assignment.spaceId, userId);
        if (mem) {
          assignment.assigneeUserId = userId;
        }
      }
    }

    return {
      user: profile,
      personalSpace,
      isNewUser: true,
    };
  });
}

export interface GuestTaskImportItem {
  id: string;
  title: string;
  description?: string;
  sourceExcerpt?: string;
  mode: OperatingMode;
  skill: TaskSkill;
  requestedOutcome: RequestedOutcome;
  state?: TaskState;
  dueDate?: string | null;
  dueReason?: string | null;
  timeZone?: string;
  outputLanguage?: IndicLangCode;
  isLegacyImported?: boolean;
  quoteData?: QuoteInputData | null;
  studyData?: StudyStartData | null;
  rehearsalData?: RehearsalData | null;
  billData?: TaskRecord["billData"];
  generalData?: GeneralSkillData | null;
  createdAtIso?: string;
  updatedAtIso?: string;
}

/**
 * Explicitly imports user-selected guest tasks ONLY into the signed-in user's Personal space.
 * Never silently attaches guest data without explicit `import_guest` action, and deduplicates per guest task ID.
 */
export async function importGuestTasksIntoPersonal(
  userId: string,
  guestTasks: readonly GuestTaskImportItem[],
  guestArtifacts: readonly TaskArtifact[] = []
): Promise<{ importedTasks: TaskRecord[]; skippedCount: number }> {
  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "User account not found.");
    }

    const personalSpace = findPersonalSpaceForUser(store, userId);
    const nowIso = new Date().toISOString();
    const importedTasks: TaskRecord[] = [];
    let skippedCount = 0;

    const taskIdMap = new Map<string, string>();

    for (const item of guestTasks) {
      const ledgerKey = `${userId}::${item.id}`;
      if (store.guestImportLedger[ledgerKey]) {
        skippedCount += 1;
        continue;
      }

      const newTaskId = `task_${crypto.randomUUID()}`;
      taskIdMap.set(item.id, newTaskId);

      const safeState: TaskState = item.isLegacyImported
        ? item.billData?.executionPacket
          ? "review"
          : "needs_input"
        : item.state ?? "captured";

      const record: TaskRecord = {
        id: newTaskId,
        spaceId: personalSpace.id,
        spaceKind: "personal",
        creatorId: userId,
        ownerLabel: account.profile.displayName,
        title: item.title.trim(),
        description: item.description?.trim() ?? "",
        sourceExcerpt: item.sourceExcerpt ?? "",
        captureId: null,
        mode: item.mode,
        skill: item.skill,
        requestedOutcome: item.requestedOutcome,
        state: safeState,
        revision: 1,
        approvedRevision: null,
        completionBasis: safeState === "completed" ? "user_confirmed" : null,
        dueDate: item.dueDate ?? null,
        dueReason: item.dueReason ?? null,
        timeZone: item.timeZone?.trim() || account.profile.timeZone,
        snoozedUntilDate: null,
        archived: false,
        pinned: false,
        outputLanguage: item.outputLanguage ?? account.profile.outputLanguage,
        nextActionLabel: defaultNextActionForState(safeState, item.skill),
        parentTaskId: null,
        sourceTaskId: null,
        isLegacyImported: Boolean(item.isLegacyImported),
        quoteData: item.quoteData ?? null,
        studyData: item.studyData ?? null,
        rehearsalData: item.rehearsalData ?? null,
        billData: item.billData ?? null,
        generalData: item.generalData ?? null,
        createdAtIso: item.createdAtIso || nowIso,
        updatedAtIso: item.updatedAtIso || nowIso,
      };

      store.tasks[newTaskId] = record;
      importedTasks.push(record);

      store.guestImportLedger[ledgerKey] = {
        userId,
        guestTaskId: item.id,
        importedTaskId: newTaskId,
        importedAtIso: nowIso,
      };

      appendRedactedEvent(store, {
        taskId: newTaskId,
        spaceId: personalSpace.id,
        actorId: userId,
        actorLabel: account.profile.displayName,
        eventType: item.isLegacyImported ? "legacy_imported" : "task_captured",
        summary: `Imported "${record.title}" into Personal space.`,
        evidenceClass: "user_confirmed",
        isPrivateSourceRedacted: false,
        nowIso,
      });
    }

    for (const art of guestArtifacts) {
      const mappedTaskId = taskIdMap.get(art.taskId);
      if (!mappedTaskId) continue;
      const newArtId = `art_${crypto.randomUUID()}`;
      store.artifacts[newArtId] = {
        ...art,
        id: newArtId,
        taskId: mappedTaskId,
        revision: 1,
        reviewStatus: "pending",
      };
    }

    return { importedTasks, skippedCount };
  });
}

export interface UpdatePreferencesInput {
  displayName?: string;
  locale?: IndicLangCode;
  outputLanguage?: IndicLangCode;
  timeZone?: string;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  audioAutoPlay?: boolean;
}

export async function updateUserPreferences(
  userId: string,
  patch: UpdatePreferencesInput
): Promise<UserProfile> {
  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "User account not found.");
    }

    const updated: UserProfile = {
      ...account.profile,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
      ...(patch.locale !== undefined ? { locale: patch.locale } : {}),
      ...(patch.outputLanguage !== undefined ? { outputLanguage: patch.outputLanguage } : {}),
      ...(patch.timeZone !== undefined ? { timeZone: patch.timeZone.trim() } : {}),
      ...(patch.quietHoursStart !== undefined ? { quietHoursStart: patch.quietHoursStart } : {}),
      ...(patch.quietHoursEnd !== undefined ? { quietHoursEnd: patch.quietHoursEnd } : {}),
      ...(patch.audioAutoPlay !== undefined ? { audioAutoPlay: patch.audioAutoPlay } : {}),
    };

    account.profile = updated;

    // Keep membership displayName in sync
    for (const mem of Object.values(store.memberships)) {
      if (mem.userId === userId) {
        mem.displayName = updated.displayName;
      }
    }

    return updated;
  });
}

export async function exportUserData(userId: string): Promise<Record<string, unknown>> {
  return withStoreTransaction(false, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "User account not found.");
    }

    const myMemberships = Object.values(store.memberships).filter((m) => m.userId === userId);
    const accessibleSpaceIds = new Set(myMemberships.map((m) => m.spaceId));

    const spaces = Object.values(store.spaces).filter((s) => accessibleSpaceIds.has(s.id));
    const tasks = Object.values(store.tasks)
      .filter((t) => accessibleSpaceIds.has(t.spaceId))
      .map((t) => projectTaskForViewer(t, userId));

    const accessibleTaskIds = new Set(tasks.map((t) => t.id));
    const artifacts = Object.values(store.artifacts).filter((a) =>
      accessibleTaskIds.has(a.taskId)
    );
    const reminders = Object.values(store.reminders).filter((r) => r.ownerId === userId);
    const captures = Object.values(store.captures).filter((c) => c.ownerId === userId);
    const events = store.events.filter((e) => accessibleSpaceIds.has(e.spaceId));

    return {
      exportedAtIso: new Date().toISOString(),
      version: "niptaara-2.0",
      profile: account.profile,
      spaces,
      memberships: myMemberships,
      tasks,
      artifacts,
      reminders,
      captures,
      events,
    };
  });
}

export async function deleteUserAccount(userId: string): Promise<{ deletedAtIso: string; purgedTaskCount: number }> {
  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "User account not found.");
    }

    // Ownership-transfer guard: block deletion if user owns a shared space that still has other members
    const ownedSharedSpacesWithOthers = Object.values(store.spaces).filter((space) => {
      if (space.ownerId !== userId || space.kind === "personal") return false;
      const otherMembers = Object.values(store.memberships).filter(
        (m) => m.spaceId === space.id && m.userId !== userId
      );
      return otherMembers.length > 0;
    });

    if (ownedSharedSpacesWithOthers.length > 0) {
      throw new StoreApiError(
        409,
        "OWNERSHIP_TRANSFER_REQUIRED",
        `Remove other members from shared space "${ownedSharedSpacesWithOthers[0]?.name}" before deleting your account.`
      );
    }

    const nowIso = new Date().toISOString();
    const ownedSpaceIds = new Set(
      Object.values(store.spaces)
        .filter((s) => s.ownerId === userId)
        .map((s) => s.id)
    );

    let purgedTaskCount = 0;
    for (const [taskId, task] of Object.entries(store.tasks)) {
      if (ownedSpaceIds.has(task.spaceId) || (task.spaceKind === "personal" && task.creatorId === userId)) {
        delete store.tasks[taskId];
        purgedTaskCount += 1;
        for (const [artId, art] of Object.entries(store.artifacts)) {
          if (art.taskId === taskId) delete store.artifacts[artId];
        }
      }
    }

    for (const spaceId of ownedSpaceIds) {
      delete store.spaces[spaceId];
    }

    for (const [memId, mem] of Object.entries(store.memberships)) {
      if (mem.userId === userId || ownedSpaceIds.has(mem.spaceId)) {
        delete store.memberships[memId];
      }
    }

    for (const [invId, inv] of Object.entries(store.invitations)) {
      if (
        inv.inviterId === userId ||
        ownedSpaceIds.has(inv.spaceId) ||
        inv.intendedEmail.toLowerCase() === account.profile.email.toLowerCase()
      ) {
        inv.revokedAtIso = nowIso;
        delete store.invitations[invId];
      }
    }

    for (const [asgId, asg] of Object.entries(store.assignments)) {
      if (ownedSpaceIds.has(asg.spaceId)) {
        delete store.assignments[asgId];
      } else if (asg.assigneeUserId === userId) {
        asg.status = "cancelled";
        asg.updatedAtIso = nowIso;
      }
    }

    for (const [remId, rem] of Object.entries(store.reminders)) {
      if (rem.ownerId === userId || ownedSpaceIds.has(rem.spaceId)) {
        delete store.reminders[remId];
      }
    }

    for (const [capId, cap] of Object.entries(store.captures)) {
      if (cap.ownerId === userId) delete store.captures[capId];
    }

    for (const [apprId, appr] of Object.entries(store.approvals)) {
      if (appr.actorId === userId) delete store.approvals[apprId];
    }

    for (const [jobId, dub] of Object.entries(store.dubJobs)) {
      if (dub.ownerId === userId) delete store.dubJobs[jobId];
    }

    store.events = store.events.filter((e) => !ownedSpaceIds.has(e.spaceId));
    delete store.users[userId];

    return { deletedAtIso: nowIso, purgedTaskCount };
  });
}

/* ========================================================================== *
 * Spaces, Invitations (48h Single-Use) & Member Removal                      *
 * ========================================================================== */

export interface SpaceSummaryView {
  space: SpaceRecord;
  role: SpaceRole;
  memberCount: number;
}

export async function listUserSpaces(userId: string): Promise<SpaceSummaryView[]> {
  return withStoreTransaction(true, (store) => {
    findPersonalSpaceForUser(store, userId);
    const myMemberships = Object.values(store.memberships).filter((m) => m.userId === userId);

    return myMemberships
      .map((mem) => {
        const space = store.spaces[mem.spaceId];
        if (!space) return null;
        const memberCount = Object.values(store.memberships).filter(
          (m) => m.spaceId === space.id
        ).length;
        return {
          space,
          role: mem.role,
          memberCount,
        };
      })
      .filter((item): item is SpaceSummaryView => item !== null)
      .sort((a, b) => {
        if (a.space.kind === "personal" && b.space.kind !== "personal") return -1;
        if (b.space.kind === "personal" && a.space.kind !== "personal") return 1;
        return a.space.createdAtIso.localeCompare(b.space.createdAtIso);
      });
  });
}

export async function createSpace(
  userId: string,
  input: { kind: SpaceKind; name: string }
): Promise<{ space: SpaceRecord; membership: SpaceMembership }> {
  if (input.kind === "personal") {
    throw new StoreApiError(
      400,
      "PERSONAL_SPACE_SINGLETON",
      "Each account already has a private Personal space. Choose Family, Study, or Work."
    );
  }
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    throw new StoreApiError(400, "INVALID_SPACE_NAME", "Space name must be 2–80 characters.", {
      field: "name",
    });
  }

  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "User account not found.");
    }

    const nowIso = new Date().toISOString();
    const space: SpaceRecord = {
      id: `space_${crypto.randomUUID()}`,
      kind: input.kind,
      name: cleanName,
      ownerId: userId,
      createdAtIso: nowIso,
    };
    store.spaces[space.id] = space;

    const membership: SpaceMembership = {
      id: `mem_${crypto.randomUUID()}`,
      spaceId: space.id,
      userId,
      displayName: account.profile.displayName,
      email: account.profile.email,
      role: "owner",
      joinedAtIso: nowIso,
    };
    store.memberships[membership.id] = membership;

    return { space, membership };
  });
}

export async function getSpaceDetailAuthorized(
  userId: string,
  spaceId: string
): Promise<{
  space: SpaceRecord;
  role: SpaceRole;
  members: SpaceMembership[];
  invitations: SpaceInvitation[];
  assignments: TaskAssignment[];
}> {
  return withStoreTransaction(false, (store) => {
    const space = store.spaces[spaceId];
    const membership = space ? findMembership(store, spaceId, userId) : null;
    if (!space || !membership) {
      // Neutral 404 for unknown OR unauthorized space IDs
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }

    const members = Object.values(store.memberships)
      .filter((m) => m.spaceId === spaceId)
      .sort((a, b) => a.joinedAtIso.localeCompare(b.joinedAtIso));

    // Only space owner can view invitation tokens
    const invitations =
      membership.role === "owner"
        ? Object.values(store.invitations)
            .filter((inv) => inv.spaceId === spaceId)
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
        : [];

    const assignments = Object.values(store.assignments)
      .filter((asg) => asg.spaceId === spaceId)
      .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));

    return {
      space,
      role: membership.role,
      members,
      invitations,
      assignments,
    };
  });
}

export async function createSpaceInvite(
  actorId: string,
  spaceId: string,
  input: {
    intendedEmail: string;
    intendedName: string;
    role: "editor" | "viewer";
    taskAssignmentId?: string | null;
  }
): Promise<SpaceInvitation> {
  const email = input.intendedEmail.trim().toLowerCase();
  const name = input.intendedName.trim() || email.split("@")[0] || "Member";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new StoreApiError(400, "INVALID_EMAIL", "Provide a valid recipient email.", {
      field: "intendedEmail",
    });
  }

  return withStoreTransaction(true, (store) => {
    const space = store.spaces[spaceId];
    const actorMembership = space ? findMembership(store, spaceId, actorId) : null;
    if (!space || !actorMembership) {
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }
    if (space.kind === "personal") {
      throw new StoreApiError(
        403,
        "PERSONAL_SPACE_PRIVATE",
        "Personal space cannot accept external members. Share into a Family, Study, or Work space."
      );
    }
    if (actorMembership.role !== "owner") {
      throw new StoreApiError(
        403,
        "OWNER_REQUIRED",
        "Only the space owner can invite members."
      );
    }

    const nowMs = Date.now();
    const token = crypto.randomBytes(24).toString("base64url");
    const invitation: SpaceInvitation = {
      id: `inv_${crypto.randomUUID()}`,
      spaceId: space.id,
      spaceName: space.name,
      spaceKind: space.kind,
      token,
      intendedEmail: email,
      intendedName: name,
      role: input.role,
      inviterId: actorId,
      inviterName: actorMembership.displayName,
      expiresAtIso: new Date(nowMs + INVITE_TTL_MS).toISOString(),
      consumedAtIso: null,
      revokedAtIso: null,
      taskAssignmentId: input.taskAssignmentId ?? null,
      createdAtIso: new Date(nowMs).toISOString(),
    };

    store.invitations[invitation.id] = invitation;
    return invitation;
  });
}

export interface InviteInspectionView {
  id: string;
  spaceId: string;
  spaceName: string;
  spaceKind: SpaceKind;
  intendedEmail: string;
  intendedName: string;
  role: SpaceRole;
  inviterName: string;
  expiresAtIso: string;
  status: "valid" | "expired" | "consumed" | "revoked";
  emailMatchesViewer: boolean | null;
}

export async function inspectInvite(
  token: string,
  viewerEmail?: string | null,
  nowMs: number = Date.now()
): Promise<InviteInspectionView> {
  return withStoreTransaction(false, (store) => {
    const invite = Object.values(store.invitations).find((i) => i.token === token.trim());
    if (!invite) {
      throw new StoreApiError(404, "INVITE_NOT_FOUND", "Invitation link was not found.");
    }

    const status: InviteInspectionView["status"] = invite.revokedAtIso
      ? "revoked"
      : invite.consumedAtIso
        ? "consumed"
        : nowMs > Date.parse(invite.expiresAtIso)
          ? "expired"
          : "valid";

    return {
      id: invite.id,
      spaceId: invite.spaceId,
      spaceName: invite.spaceName,
      spaceKind: invite.spaceKind,
      intendedEmail: invite.intendedEmail,
      intendedName: invite.intendedName,
      role: invite.role,
      inviterName: invite.inviterName,
      expiresAtIso: invite.expiresAtIso,
      status,
      emailMatchesViewer: viewerEmail
        ? viewerEmail.trim().toLowerCase() === invite.intendedEmail.toLowerCase()
        : null,
    };
  });
}

export async function acceptSpaceInvite(
  userId: string,
  token: string,
  nowMs: number = Date.now()
): Promise<{ space: SpaceRecord; membership: SpaceMembership }> {
  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "Sign in before accepting an invitation.");
    }

    const invite = Object.values(store.invitations).find((i) => i.token === token.trim());
    if (!invite) {
      throw new StoreApiError(404, "INVITE_NOT_FOUND", "Invitation link was not found.");
    }

    if (invite.revokedAtIso !== null) {
      throw new StoreApiError(410, "INVITE_REVOKED", "This invitation was revoked by the space owner.");
    }
    if (invite.consumedAtIso !== null) {
      throw new StoreApiError(409, "INVITE_ALREADY_USED", "This single-use invitation has already been accepted.");
    }
    if (nowMs > Date.parse(invite.expiresAtIso)) {
      throw new StoreApiError(410, "INVITE_EXPIRED", "This invitation expired after 48 hours.");
    }

    if (account.profile.email.toLowerCase() !== invite.intendedEmail.toLowerCase()) {
      throw new StoreApiError(
        403,
        "INVITE_WRONG_RECIPIENT",
        `This invitation was issued for ${invite.intendedEmail}. Sign in with that account to accept.`
      );
    }

    const space = store.spaces[invite.spaceId];
    if (!space) {
      throw new StoreApiError(404, "SPACE_NOT_FOUND", "Target space no longer exists.");
    }

    const nowIso = new Date(nowMs).toISOString();
    invite.consumedAtIso = nowIso;

    let membership = findMembership(store, space.id, userId);
    if (!membership) {
      membership = {
        id: `mem_${crypto.randomUUID()}`,
        spaceId: space.id,
        userId,
        displayName: account.profile.displayName,
        email: account.profile.email,
        role: invite.role,
        joinedAtIso: nowIso,
      };
      store.memberships[membership.id] = membership;
    } else if (membership.role === "viewer" && invite.role === "editor") {
      membership.role = "editor";
    }

    // Link pending assignments in this space addressed to this member's email
    for (const assignment of Object.values(store.assignments)) {
      if (
        assignment.spaceId === space.id &&
        assignment.assigneeEmail.toLowerCase() === account.profile.email.toLowerCase() &&
        (assignment.status === "pending" || assignment.status === "counter_proposed")
      ) {
        assignment.assigneeUserId = userId;
        assignment.assigneeName = account.profile.displayName;
        assignment.updatedAtIso = nowIso;
      }
    }

    return { space, membership };
  });
}

/**
 * Removes a member from a space:
 * - Revokes pending invitations for that member in the space
 * - Cancels pending/active assignments for that member and returns responsibility to requester
 * - Expires any unconsumed approvals by that member in the space
 * - Blocks all future read/write/download access (neutral 404)
 */
export async function removeSpaceMember(
  actorId: string,
  spaceId: string,
  targetUserId: string
): Promise<{
  removedUserId: string;
  revokedInvitesCount: number;
  cancelledAssignmentsCount: number;
}> {
  return withStoreTransaction(true, (store) => {
    const space = store.spaces[spaceId];
    const actorMembership = space ? findMembership(store, spaceId, actorId) : null;
    if (!space || !actorMembership) {
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }

    const isSelfLeave = actorId === targetUserId;
    if (!isSelfLeave && actorMembership.role !== "owner") {
      throw new StoreApiError(
        403,
        "OWNER_REQUIRED",
        "Only the space owner can remove members."
      );
    }

    const targetMembership = findMembership(store, spaceId, targetUserId);
    if (!targetMembership) {
      throw new StoreApiError(404, "MEMBER_NOT_FOUND", "Member is not in this space.");
    }

    if (targetMembership.role === "owner") {
      throw new StoreApiError(
        400,
        "CANNOT_REMOVE_OWNER",
        "The space owner cannot be removed."
      );
    }

    const nowIso = new Date().toISOString();
    delete store.memberships[targetMembership.id];

    // 1. Revoke unconsumed invites for target's email in this space
    let revokedInvitesCount = 0;
    for (const inv of Object.values(store.invitations)) {
      if (
        inv.spaceId === spaceId &&
        inv.intendedEmail.toLowerCase() === targetMembership.email.toLowerCase() &&
        inv.consumedAtIso === null &&
        inv.revokedAtIso === null
      ) {
        inv.revokedAtIso = nowIso;
        revokedInvitesCount += 1;
      }
    }

    // 2. Cancel active/pending assignments for removed member and return responsibility to requester
    let cancelledAssignmentsCount = 0;
    for (const asg of Object.values(store.assignments)) {
      const matchesTarget =
        asg.spaceId === spaceId &&
        (asg.assigneeUserId === targetUserId ||
          asg.assigneeEmail.toLowerCase() === targetMembership.email.toLowerCase());

      if (
        matchesTarget &&
        asg.status !== "confirmed" &&
        asg.status !== "declined" &&
        asg.status !== "cancelled"
      ) {
        asg.status = "cancelled";
        asg.updatedAtIso = nowIso;
        cancelledAssignmentsCount += 1;

        const sharedTask = store.tasks[asg.taskId];
        if (sharedTask) {
          sharedTask.ownerLabel = asg.requesterName;
          sharedTask.nextActionLabel = `Member removed. Reassign or complete directly`;
          sharedTask.updatedAtIso = nowIso;

          appendRedactedEvent(store, {
            taskId: sharedTask.id,
            spaceId,
            actorId,
            actorLabel: actorMembership.displayName,
            eventType: "assignment_responded",
            summary: `Access revoked for ${targetMembership.displayName}; assignment cancelled and returned to ${asg.requesterName}.`,
            evidenceClass: "system",
            isPrivateSourceRedacted: true,
            nowIso,
          });
        }
      }
    }

    // 3. Invalidate unconsumed approvals granted to removed member in this space
    const spaceTaskIds = new Set(
      Object.values(store.tasks)
        .filter((t) => t.spaceId === spaceId)
        .map((t) => t.id)
    );
    for (const appr of Object.values(store.approvals)) {
      if (appr.actorId === targetUserId && spaceTaskIds.has(appr.taskId) && appr.consumedAtIso === null) {
        appr.expiresAtIso = new Date(0).toISOString();
      }
    }

    return {
      removedUserId: targetUserId,
      revokedInvitesCount,
      cancelledAssignmentsCount,
    };
  });
}

/* ========================================================================== *
 * Server Tasks CRUD, Optimistic Concurrency & Skill Runs                     *
 * ========================================================================== */

export interface ServerTaskQuery {
  spaceId?: string;
  state?: TaskState;
  search?: string;
  includeArchived?: boolean;
  limit?: number;
}

export async function listServerTasks(
  userId: string,
  query: ServerTaskQuery = {}
): Promise<TaskRecord[]> {
  return withStoreTransaction(false, (store) => {
    const memberSpaceIds = new Set(
      Object.values(store.memberships)
        .filter((m) => m.userId === userId)
        .map((m) => m.spaceId)
    );

    if (query.spaceId && !memberSpaceIds.has(query.spaceId)) {
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }

    const searchLower = query.search?.trim().toLowerCase() ?? "";
    const maxItems = Math.max(1, Math.min(query.limit ?? 50, 50));

    const matching = Object.values(store.tasks)
      .filter((task) => {
        if (!memberSpaceIds.has(task.spaceId)) return false;
        if (query.spaceId && task.spaceId !== query.spaceId) return false;
        if (!query.includeArchived && task.archived) return false;
        if (query.state && task.state !== query.state) return false;
        if (searchLower) {
          const hay = `${task.title} ${task.description} ${task.ownerLabel}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .map((task) => projectTaskForViewer(task, userId))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.dueDate && b.dueDate) {
          const cmp = a.dueDate.localeCompare(b.dueDate);
          if (cmp !== 0) return cmp;
        } else if (a.dueDate && !b.dueDate) {
          return -1;
        } else if (!a.dueDate && b.dueDate) {
          return 1;
        }
        return b.updatedAtIso.localeCompare(a.updatedAtIso);
      });

    return matching.slice(0, maxItems);
  });
}

export interface CreateServerTaskItemInput {
  title: string;
  description?: string;
  sourceExcerpt?: string;
  mode: OperatingMode;
  skill: TaskSkill;
  requestedOutcome?: RequestedOutcome;
  dueDate?: string | null;
  dueReason?: string | null;
  timeZone?: string;
  outputLanguage?: IndicLangCode;
  quoteData?: QuoteInputData | null;
  studyData?: StudyStartData | null;
  rehearsalData?: RehearsalData | null;
  billData?: TaskRecord["billData"];
  generalData?: GeneralSkillData | null;
  structuredHint?: Record<string, unknown>;
}

function defaultOutcomeForSkill(skill: TaskSkill, mode: OperatingMode): RequestedOutcome {
  if (skill === "checklist") return "simple_done";
  if (skill === "study_start" || mode === "help_start") return "started_progress";
  if (skill === "rehearsal") return "practice_summary";
  return "accepted_artifact";
}

function initializeSkillDataIfMissing(
  item: CreateServerTaskItemInput,
  locale: IndicLangCode
): Pick<
  TaskRecord,
  "quoteData" | "studyData" | "rehearsalData" | "billData" | "generalData"
> {
  const promptBasis = item.sourceExcerpt?.trim() || item.description?.trim() || item.title.trim();

  if (item.skill === "quote") {
    if (item.quoteData) return { quoteData: item.quoteData };
    const parsed = parseQuotePrompt(promptBasis);
    return {
      quoteData: {
        clientName:
          parsed.clientName ??
          (typeof item.structuredHint?.clientName === "string"
            ? item.structuredHint.clientName
            : ""),
        currency: "INR",
        items: parsed.items ?? [],
        orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
        taxMode: parsed.taxMode ?? "unspecified",
        gstPercent: parsed.gstPercent ?? null,
      },
    };
  }

  if (item.skill === "study_start") {
    return {
      studyData: item.studyData ?? buildInitialStudyData(promptBasis, item.title),
    };
  }

  if (item.skill === "rehearsal") {
    return {
      rehearsalData: item.rehearsalData ?? buildInitialRehearsalData(promptBasis, locale),
    };
  }

  if (item.skill === "general" || item.skill === "checklist") {
    const rawSubKind = item.structuredHint?.subKind;
    const subKind: GeneralSkillData["subKind"] =
      rawSubKind === "appointment" ||
      rawSubKind === "job_application" ||
      rawSubKind === "meeting_agenda"
        ? rawSubKind
        : "general";
    return {
      generalData: item.generalData ?? buildInitialGeneralData(promptBasis, subKind, item.structuredHint?.steps),
    };
  }

  if (item.skill === "bill_dispute") {
    return {
      billData: item.billData ?? null,
    };
  }

  return {};
}

export async function createServerTasksBatch(
  userId: string,
  input: {
    spaceId?: string;
    clientRequestId?: string;
    rawCaptureText?: string;
    items: readonly CreateServerTaskItemInput[];
  }
): Promise<{ tasks: TaskRecord[]; replayed: boolean }> {
  if (input.items.length === 0 || input.items.length > 20) {
    throw new StoreApiError(
      400,
      "INVALID_BATCH_SIZE",
      "Provide between 1 and 20 task items per batch."
    );
  }

  return withStoreTransaction(true, (store) => {
    const account = store.users[userId];
    if (!account) {
      throw new StoreApiError(401, "AUTH_REQUIRED", "Sign in required.");
    }

    if (input.clientRequestId?.trim()) {
      const idemKey = `${userId}::${input.clientRequestId.trim()}`;
      const prior = store.batchIdempotency[idemKey];
      if (prior) {
        const existingTasks = prior.taskIds
          .map((id) => store.tasks[id])
          .filter((t): t is TaskRecord => Boolean(t))
          .map((t) => projectTaskForViewer(t, userId));
        return { tasks: existingTasks, replayed: true };
      }
    }

    const personalSpace = findPersonalSpaceForUser(store, userId);
    const targetSpaceId = input.spaceId?.trim() || personalSpace.id;
    const space = store.spaces[targetSpaceId];
    const membership = space ? findMembership(store, targetSpaceId, userId) : null;

    if (!space || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }
    if (membership.role === "viewer") {
      throw new StoreApiError(403, "VIEWER_READ_ONLY", "Viewers cannot create tasks in this space.");
    }

    const nowIso = new Date().toISOString();
    let captureId: string | null = null;

    if (input.rawCaptureText?.trim() && space.kind === "personal") {
      const cap: CaptureRecord = {
        id: `cap_${crypto.randomUUID()}`,
        ownerId: userId,
        rawText: input.rawCaptureText.trim(),
        locale: account.profile.locale,
        timeZone: account.profile.timeZone,
        retentionMode: "account",
        createdAtIso: nowIso,
      };
      store.captures[cap.id] = cap;
      captureId = cap.id;
    }

    const createdTasks: TaskRecord[] = [];

    for (const item of input.items) {
      const outLang = item.outputLanguage ?? account.profile.outputLanguage;
      const skillDefaults = initializeSkillDataIfMissing(item, outLang);
      const outcome = item.requestedOutcome ?? defaultOutcomeForSkill(item.skill, item.mode);

      const task: TaskRecord = {
        id: `task_${crypto.randomUUID()}`,
        spaceId: space.id,
        spaceKind: space.kind,
        creatorId: userId,
        ownerLabel: account.profile.displayName,
        title: item.title.trim(),
        description: item.description?.trim() ?? "",
        sourceExcerpt: space.kind === "personal" ? (item.sourceExcerpt?.trim() ?? "") : "",
        captureId: space.kind === "personal" ? captureId : null,
        mode: item.mode,
        skill: item.skill,
        requestedOutcome: outcome,
        state: "captured",
        revision: 1,
        approvedRevision: null,
        completionBasis: null,
        dueDate: item.dueDate ?? null,
        dueReason: item.dueReason ?? null,
        timeZone: item.timeZone?.trim() || account.profile.timeZone,
        snoozedUntilDate: null,
        archived: false,
        pinned: false,
        outputLanguage: outLang,
        nextActionLabel: skillDefaults.generalData?.steps[0]?.text || defaultNextActionForState("captured", item.skill),
        parentTaskId: null,
        sourceTaskId: null,
        isLegacyImported: false,
        ...skillDefaults,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };

      store.tasks[task.id] = task;
      createdTasks.push(task);

      appendRedactedEvent(store, {
        taskId: task.id,
        spaceId: space.id,
        actorId: userId,
        actorLabel: account.profile.displayName,
        eventType: input.items.length > 1 ? "split_created" : "task_captured",
        summary: `Created task "${task.title}".`,
        evidenceClass: "system",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    }

    if (input.clientRequestId?.trim()) {
      const idemKey = `${userId}::${input.clientRequestId.trim()}`;
      store.batchIdempotency[idemKey] = {
        userId,
        clientRequestId: input.clientRequestId.trim(),
        taskIds: createdTasks.map((t) => t.id),
        createdAtIso: nowIso,
      };
    }

    return { tasks: createdTasks, replayed: false };
  });
}

export async function getServerTaskAuthorized(
  userId: string,
  taskId: string
): Promise<{
  task: TaskRecord;
  role: SpaceRole;
  artifacts: TaskArtifact[];
  events: TaskEvent[];
  assignment: TaskAssignment | null;
  reminders: ReminderRecord[];
}> {
  return withStoreTransaction(false, (store) => {
    const rawTask = store.tasks[taskId];
    const membership = rawTask ? findMembership(store, rawTask.spaceId, userId) : null;
    if (!rawTask || !membership) {
      // Neutral 404 for both unknown and unauthorized task IDs per PRD §03
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }

    const artifacts = Object.values(store.artifacts)
      .filter((a) => a.taskId === taskId)
      .sort((a, b) => b.revision - a.revision || b.createdAtIso.localeCompare(a.createdAtIso));

    const events = store.events
      .filter((e) => e.taskId === taskId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

    const assignment =
      (rawTask.assignmentId ? store.assignments[rawTask.assignmentId] : null) ??
      Object.values(store.assignments).find((a) => a.taskId === taskId) ??
      null;

    const reminders = Object.values(store.reminders)
      .filter((r) => r.taskId === taskId && r.ownerId === userId)
      .sort((a, b) => a.nextFireAtIso.localeCompare(b.nextFireAtIso));

    return {
      task: projectTaskForViewer(rawTask, userId),
      role: membership.role,
      artifacts,
      events,
      assignment,
      reminders,
    };
  });
}

export interface UpdateServerTaskPatch {
  expectedRevision: number;
  title?: string;
  description?: string;
  mode?: OperatingMode;
  dueDate?: string | null;
  dueReason?: string | null;
  snoozedUntilDate?: string | null;
  archived?: boolean;
  pinned?: boolean;
  outputLanguage?: IndicLangCode;
  nextActionLabel?: string;
  quoteData?: QuoteInputData | null;
  studyData?: StudyStartData | null;
  rehearsalData?: RehearsalData | null;
  billData?: TaskRecord["billData"];
  generalData?: GeneralSkillData | null;
  transitionTo?: TaskState;
  reopen?: boolean;
  explicitOwnerAction?: boolean;
  completionBasis?: CompletionBasis;
  acceptCurrentRevision?: boolean;
}

export async function updateServerTask(
  userId: string,
  taskId: string,
  patch: UpdateServerTaskPatch
): Promise<{
  task: TaskRecord;
  artifacts: TaskArtifact[];
  invalidatedArtifactIds: string[];
}> {
  return withStoreTransaction(true, (store) => {
    const existing = store.tasks[taskId];
    const membership = existing ? findMembership(store, existing.spaceId, userId) : null;
    if (!existing || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }
    if (membership.role === "viewer") {
      throw new StoreApiError(403, "VIEWER_READ_ONLY", "Viewers cannot edit tasks.");
    }

    if (existing.revision !== patch.expectedRevision) {
      throw new StoreApiError(
        409,
        "REVISION_CONFLICT",
        `Task is at revision ${existing.revision}, expected ${patch.expectedRevision}.`,
        {
          details: {
            currentRevision: existing.revision,
            currentTask: projectTaskForViewer(existing, userId),
          },
        }
      );
    }

    const nowIso = new Date().toISOString();
    const taskArtifacts = Object.values(store.artifacts).filter((a) => a.taskId === taskId);

    // 1. Apply input mutations if any content fields are present
    const mutationResult = mutateTaskInputs(
      existing,
      (draft) => {
        if (patch.title !== undefined) draft.title = patch.title.trim();
        if (patch.description !== undefined) draft.description = patch.description;
        if (patch.mode !== undefined) draft.mode = patch.mode;
        if (patch.dueDate !== undefined) draft.dueDate = patch.dueDate;
        if (patch.dueReason !== undefined) draft.dueReason = patch.dueReason;
        if (patch.outputLanguage !== undefined) draft.outputLanguage = patch.outputLanguage;
        if (patch.quoteData !== undefined) draft.quoteData = patch.quoteData;
        if (patch.studyData !== undefined) draft.studyData = patch.studyData;
        if (patch.rehearsalData !== undefined) draft.rehearsalData = patch.rehearsalData;
        if (patch.billData !== undefined) draft.billData = patch.billData;
        if (patch.generalData !== undefined) draft.generalData = patch.generalData;
        return draft;
      },
      taskArtifacts,
      nowIso
    );

    let workingTask = mutationResult.task;
    const invalidatedArtifactIds: string[] = [];

    for (const updatedArt of mutationResult.artifacts) {
      const oldArt = store.artifacts[updatedArt.id];
      if (oldArt && oldArt.reviewStatus !== "stale" && updatedArt.reviewStatus === "stale") {
        invalidatedArtifactIds.push(updatedArt.id);
      }
      store.artifacts[updatedArt.id] = updatedArt;
    }

    if (mutationResult.reviewInvalidated) {
      appendRedactedEvent(store, {
        taskId,
        spaceId: existing.spaceId,
        actorId: userId,
        actorLabel: membership.displayName,
        eventType: "review_invalidated",
        summary: `Inputs changed; task advanced to revision v${workingTask.revision} and prior review was marked stale.`,
        evidenceClass: "system",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    } else if (patch.mode !== undefined && patch.mode !== existing.mode) {
      appendRedactedEvent(store, {
        taskId,
        spaceId: existing.spaceId,
        actorId: userId,
        actorLabel: membership.displayName,
        eventType: "mode_changed",
        summary: `Switched mode to ${patch.mode}.`,
        evidenceClass: "user_confirmed",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    }

    // 2. Non-content overlay flags (snooze, archive, pin, nextActionLabel)
    let overlayChanged = false;
    if (patch.snoozedUntilDate !== undefined && patch.snoozedUntilDate !== workingTask.snoozedUntilDate) {
      workingTask = { ...workingTask, snoozedUntilDate: patch.snoozedUntilDate };
      overlayChanged = true;
      appendRedactedEvent(store, {
        taskId,
        spaceId: existing.spaceId,
        actorId: userId,
        actorLabel: membership.displayName,
        eventType: "task_snoozed",
        summary: patch.snoozedUntilDate
          ? `Snoozed until ${patch.snoozedUntilDate}.`
          : "Cleared snooze date.",
        evidenceClass: "user_confirmed",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    }
    if (patch.archived !== undefined && patch.archived !== workingTask.archived) {
      workingTask = { ...workingTask, archived: patch.archived };
      overlayChanged = true;
      appendRedactedEvent(store, {
        taskId,
        spaceId: existing.spaceId,
        actorId: userId,
        actorLabel: membership.displayName,
        eventType: "task_archived",
        summary: patch.archived ? "Archived task." : "Restored task from archive.",
        evidenceClass: "user_confirmed",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    }
    if (patch.pinned !== undefined && patch.pinned !== workingTask.pinned) {
      workingTask = { ...workingTask, pinned: patch.pinned };
      overlayChanged = true;
    }
    if (patch.nextActionLabel !== undefined && patch.nextActionLabel !== workingTask.nextActionLabel) {
      workingTask = { ...workingTask, nextActionLabel: patch.nextActionLabel };
      overlayChanged = true;
    }

    // 3. Accept current artifact revision
    if (patch.acceptCurrentRevision) {
      const latestRevArtifact = Object.values(store.artifacts).find(
        (a) => a.taskId === taskId && a.revision === workingTask.revision
      );
      if (!latestRevArtifact || !latestRevArtifact.validationPassed) {
        throw new StoreApiError(
          422,
          "UNVALIDATED_ARTIFACT",
          "Cannot accept revision before a validated artifact exists for the current revision."
        );
      }
      latestRevArtifact.reviewStatus = "accepted";
      workingTask = {
        ...workingTask,
        approvedRevision: workingTask.revision,
        updatedAtIso: nowIso,
      };
      overlayChanged = true;
      appendRedactedEvent(store, {
        taskId,
        spaceId: existing.spaceId,
        actorId: userId,
        actorLabel: membership.displayName,
        eventType: "artifact_accepted",
        summary: `Accepted draft revision v${workingTask.revision}.`,
        evidenceClass: "accepted_artifact",
        isPrivateSourceRedacted: true,
        nowIso,
      });
    }

    // 4. State machine transition or explicit reopen
    try {
      if (patch.reopen) {
        workingTask = reopenTask(workingTask, nowIso);
        appendRedactedEvent(store, {
          taskId,
          spaceId: existing.spaceId,
          actorId: userId,
          actorLabel: membership.displayName,
          eventType: "task_reopened",
          summary: `Reopened task at revision v${workingTask.revision}.`,
          evidenceClass: "user_confirmed",
          isPrivateSourceRedacted: true,
          nowIso,
        });
      } else if (patch.transitionTo && patch.transitionTo !== workingTask.state) {
        const currentArtifact = Object.values(store.artifacts).find(
          (a) => a.taskId === taskId && a.revision === workingTask.revision
        );
        workingTask = transitionTask(workingTask, patch.transitionTo, {
          explicitOwnerAction: patch.explicitOwnerAction,
          completionBasis:
            patch.completionBasis ??
            (workingTask.approvedRevision === workingTask.revision
              ? "accepted_artifact"
              : undefined),
          hasFreshValidatedArtifact:
            patch.transitionTo === "review"
              ? Boolean(currentArtifact?.validationPassed)
              : undefined,
          nowIso,
        });

        if (workingTask.state === "completed") {
          appendRedactedEvent(store, {
            taskId,
            spaceId: existing.spaceId,
            actorId: userId,
            actorLabel: membership.displayName,
            eventType: "task_completed",
            summary: `Marked completed (${workingTask.completionBasis ?? "user_confirmed"}).`,
            evidenceClass: workingTask.completionBasis ?? "user_confirmed",
            isPrivateSourceRedacted: true,
            nowIso,
          });
        }
      }
    } catch (err) {
      if (err instanceof TaskStateError) {
        throw new StoreApiError(422, err.code, err.message);
      }
      throw err;
    }

    if (overlayChanged && !mutationResult.changed && !patch.reopen) {
      workingTask = {
        ...workingTask,
        revision: workingTask.revision + 1,
        updatedAtIso: nowIso,
      };
    }

    store.tasks[taskId] = workingTask;
    const allArtifacts = Object.values(store.artifacts)
      .filter((a) => a.taskId === taskId)
      .sort((a, b) => b.revision - a.revision);

    return {
      task: projectTaskForViewer(workingTask, userId),
      artifacts: allArtifacts,
      invalidatedArtifactIds,
    };
  });
}

export async function deleteServerTask(userId: string, taskId: string): Promise<void> {
  return withStoreTransaction(true, (store) => {
    const task = store.tasks[taskId];
    const membership = task ? findMembership(store, task.spaceId, userId) : null;
    if (!task || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }
    if (membership.role !== "owner" && task.creatorId !== userId) {
      throw new StoreApiError(
        403,
        "DELETE_FORBIDDEN",
        "Only the task creator or space owner can delete this task."
      );
    }

    delete store.tasks[taskId];
    for (const [artId, art] of Object.entries(store.artifacts)) {
      if (art.taskId === taskId) delete store.artifacts[artId];
    }
    for (const [remId, rem] of Object.entries(store.reminders)) {
      if (rem.taskId === taskId) delete store.reminders[remId];
    }
    for (const [asgId, asg] of Object.entries(store.assignments)) {
      if (asg.taskId === taskId) delete store.assignments[asgId];
    }
  });
}

export interface RunTaskSkillInput {
  expectedRevision?: number;
  mode?: OperatingMode;
  quoteData?: QuoteInputData;
  studyData?: StudyStartData;
  rehearsalData?: RehearsalData;
  generalData?: GeneralSkillData;
  billLetterMarkdown?: string;
  billEmailSubject?: string;
  billEmailBody?: string;
}

/**
 * Prepares a versioned `TaskArtifact` for the task's active revision and moves the task to `review`
 * (or `needs_input` if validation fails). Reuses an existing identical artifact on safe retry.
 */
export async function runServerTaskSkill(
  userId: string,
  taskId: string,
  input: RunTaskSkillInput = {}
): Promise<{ task: TaskRecord; artifact: TaskArtifact; reused: boolean }> {
  return withStoreTransaction(true, (store) => {
    const existing = store.tasks[taskId];
    const membership = existing ? findMembership(store, existing.spaceId, userId) : null;
    if (!existing || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }
    if (membership.role === "viewer") {
      throw new StoreApiError(403, "VIEWER_READ_ONLY", "Viewers cannot run task preparation.");
    }

    if (
      input.expectedRevision !== undefined &&
      existing.revision !== input.expectedRevision
    ) {
      throw new StoreApiError(
        409,
        "REVISION_CONFLICT",
        `Task is at revision ${existing.revision}, expected ${input.expectedRevision}.`,
        { details: { currentRevision: existing.revision } }
      );
    }

    const nowIso = new Date().toISOString();
    const priorArtifacts = Object.values(store.artifacts).filter((a) => a.taskId === taskId);

    // Apply any confirmed input updates first
    const mutated = mutateTaskInputs(
      existing,
      (draft) => {
        if (input.mode !== undefined) draft.mode = input.mode;
        if (input.quoteData !== undefined) draft.quoteData = input.quoteData;
        if (input.studyData !== undefined) draft.studyData = input.studyData;
        if (input.rehearsalData !== undefined) draft.rehearsalData = input.rehearsalData;
        if (input.generalData !== undefined) draft.generalData = input.generalData;
        return draft;
      },
      priorArtifacts,
      nowIso
    );

    let task = mutated.task;
    for (const art of mutated.artifacts) {
      store.artifacts[art.id] = art;
    }

    // Check if an identical completed artifact already exists for this exact revision when inputs did not change
    if (!mutated.changed) {
      const existingForRevision = Object.values(store.artifacts).find(
        (a) => a.taskId === taskId && a.revision === task.revision && a.reviewStatus !== "stale"
      );
      if (existingForRevision && !input.billLetterMarkdown) {
        return {
          task: projectTaskForViewer(task, userId),
          artifact: existingForRevision,
          reused: true,
        };
      }
    }

    let artifact: TaskArtifact;

    if (task.skill === "quote") {
      const quote =
        task.quoteData ??
        ({
          clientName: "Client",
          currency: "INR",
          items: [],
          orderDiscountPaise: 0,
          taxMode: "unspecified",
        } satisfies QuoteInputData);
      task = { ...task, quoteData: quote };
      artifact = buildQuoteArtifact(task, quote, nowIso).artifact;
    } else if (task.skill === "study_start" ||
      (task.mode === "help_start" && task.generalData && input.studyData)) {
      const study =
        task.studyData ??
        buildInitialStudyData(task.description || task.title, task.title);
      task = { ...task, studyData: study };
      artifact = buildStudyMarkdownArtifact(task, study, nowIso);
    } else if (task.skill === "rehearsal") {
      const rehearsal =
        task.rehearsalData ??
        buildInitialRehearsalData(task.description || task.title, task.outputLanguage);
      task = { ...task, rehearsalData: rehearsal };
      artifact = buildRehearsalArtifact(task, rehearsal, nowIso);
    } else if (task.skill === "bill_dispute") {
      const md =
        input.billLetterMarkdown?.trim() ||
        task.billData?.executionPacket?.emailBody ||
        `# ${task.title}\n\nUpload a bill or confirm charge details to generate a verified escalation letter.`;
      const hasVerifiedPacket = Boolean(
        input.billLetterMarkdown?.trim() || task.billData?.executionPacket
      );
      artifact = {
        id: `art_${crypto.randomUUID()}`,
        taskId: task.id,
        revision: task.revision,
        kind: "bill_letter",
        title: input.billEmailSubject?.trim() || `${task.title}: Complaint Draft`,
        contentMarkdown: md,
        emailSubject:
          input.billEmailSubject?.trim() || task.billData?.executionPacket?.emailSubject,
        emailBody:
          input.billEmailBody?.trim() || task.billData?.executionPacket?.emailBody,
        contentDigest: computeContentDigest(md),
        language: task.outputLanguage,
        validationPassed: hasVerifiedPacket,
        validationNotes: hasVerifiedPacket
          ? ["Draft prepared from recorded bill details. Review amounts and recipient before sending."]
          : ["Bill details or claim verification still needed."],
        reviewStatus: "pending",
        createdAtIso: nowIso,
      };
    } else {
      const general =
        task.generalData ??
        buildInitialGeneralData(task.description || task.title, "general");
      task = { ...task, generalData: general };
      artifact = buildGeneralArtifact(task, general, nowIso);
    }

    // Mark any older artifacts on this task stale
    const staled = markStaleArtifacts(
      Object.values(store.artifacts).filter((a) => a.taskId === taskId),
      taskId,
      task.revision + 1
    );
    for (const s of staled) {
      if (s.id !== artifact.id && s.revision < task.revision) {
        store.artifacts[s.id] = { ...s, reviewStatus: "stale" };
      }
    }

    store.artifacts[artifact.id] = artifact;

    // Advance task through legal state path (`captured -> planning -> working -> review` or `needs_input`)
    const targetState: TaskState = artifact.validationPassed ? "review" : "needs_input";
    task = {
      ...task,
      state: targetState,
      nextActionLabel: task.generalData
        ? task.generalData.steps.find(s => !s.done)?.text || "Review the result"
        : defaultNextActionForState(targetState, task.skill),
      updatedAtIso: nowIso,
    };
    store.tasks[task.id] = task;

    appendRedactedEvent(store, {
      taskId: task.id,
      spaceId: task.spaceId,
      actorId: userId,
      actorLabel: membership.displayName,
      eventType: "artifact_prepared",
      summary: `Prepared ${artifact.kind.replace(/_/g, " ")} (v${artifact.revision}).`,
      evidenceClass: "system",
      isPrivateSourceRedacted: true,
      nowIso,
    });

    return {
      task: projectTaskForViewer(task, userId),
      artifact,
      reused: false,
    };
  });
}

/* ========================================================================== *
 * J6 · Sanitised Task Share & Assignment Lifecycle                           *
 * ========================================================================== */

export type ShareSelectableField = "title" | "description" | "dueDate" | "selectedArtifact";

export interface ShareTaskToSpaceInput {
  targetSpaceId: string;
  assigneeEmail: string;
  assigneeName: string;
  includeFields: readonly ShareSelectableField[];
  selectedArtifactId?: string | null;
  proposedDueDate?: string | null;
  createInviteIfMissing?: boolean;
}

/**
 * Creates a SANITISED linked task copy in `targetSpaceId`:
 * - Copies ONLY explicitly selected fields (`title`, `description`, `dueDate`, `selectedArtifact`)
 * - NEVER copies `captureId`, `sourceExcerpt`, sibling tasks, private events, or attachments!
 */
export async function shareTaskToSpace(
  actorId: string,
  sourceTaskId: string,
  input: ShareTaskToSpaceInput
): Promise<{
  sharedTask: TaskRecord;
  assignment: TaskAssignment;
  invitation: SpaceInvitation | null;
}> {
  const assigneeEmail = input.assigneeEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(assigneeEmail)) {
    throw new StoreApiError(400, "INVALID_EMAIL", "Enter a valid assignee email address.", {
      field: "assigneeEmail",
    });
  }

  return withStoreTransaction(true, (store) => {
    const sourceTask = store.tasks[sourceTaskId];
    const sourceMem = sourceTask ? findMembership(store, sourceTask.spaceId, actorId) : null;
    if (!sourceTask || !sourceMem) {
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }
    if (sourceMem.role === "viewer") {
      throw new StoreApiError(403, "VIEWER_READ_ONLY", "Viewers cannot share tasks.");
    }

    const targetSpace = store.spaces[input.targetSpaceId];
    const targetMem = targetSpace ? findMembership(store, targetSpace.id, actorId) : null;
    if (!targetSpace || !targetMem) {
      throw new StoreApiError(404, "SPACE_NOT_FOUND", "Destination space not found.");
    }
    if (targetSpace.kind === "personal") {
      throw new StoreApiError(
        400,
        "CANNOT_SHARE_TO_PERSONAL",
        "Choose a Family, Study, or Work space to share a responsibility."
      );
    }
    if (targetMem.role === "viewer") {
      throw new StoreApiError(
        403,
        "VIEWER_READ_ONLY",
        "Viewers cannot delegate tasks into this space."
      );
    }

    const fieldSet = new Set<ShareSelectableField>(["title", ...input.includeFields]);
    const nowIso = new Date().toISOString();

    // Check if assignee already has an account & membership in targetSpace
    const existingAssigneeUser = Object.values(store.users).find(
      (u) => u.profile.email.toLowerCase() === assigneeEmail
    );
    const existingAssigneeMem = existingAssigneeUser
      ? findMembership(store, targetSpace.id, existingAssigneeUser.profile.id)
      : null;

    if (existingAssigneeMem && existingAssigneeMem.role === "viewer") {
      throw new StoreApiError(
        422,
        "ASSIGNEE_IS_VIEWER",
        "Assignees must have editor or owner permissions in the destination space."
      );
    }

    const sharedTaskId = `task_${crypto.randomUUID()}`;
    const assignmentId = `asg_${crypto.randomUUID()}`;
    const cleanAssigneeName =
      existingAssigneeUser?.profile.displayName ||
      input.assigneeName.trim() ||
      assigneeEmail.split("@")[0] ||
      "Assignee";

    const sharedDueDate =
      input.proposedDueDate !== undefined
        ? input.proposedDueDate
        : fieldSet.has("dueDate")
          ? sourceTask.dueDate
          : null;

    // Strictly sanitised copy: NO captureId, NO sourceExcerpt, NO private bill/raw data
    const sharedTask: TaskRecord = {
      id: sharedTaskId,
      spaceId: targetSpace.id,
      spaceKind: targetSpace.kind,
      creatorId: actorId,
      ownerLabel: `${sourceMem.displayName} → ${cleanAssigneeName} (pending)`,
      title: sourceTask.title,
      description: fieldSet.has("description") ? sourceTask.description : "",
      sourceExcerpt: "",
      captureId: null,
      mode: sourceTask.mode,
      skill: sourceTask.skill === "bill_dispute" ? "general" : sourceTask.skill,
      requestedOutcome: "delegated_completion",
      state: "captured",
      revision: 1,
      approvedRevision: null,
      completionBasis: null,
      dueDate: sharedDueDate,
      dueReason: sharedDueDate ? "Proposed on shared assignment" : null,
      timeZone: sourceTask.timeZone,
      snoozedUntilDate: null,
      archived: false,
      pinned: false,
      outputLanguage: sourceTask.outputLanguage,
      nextActionLabel: `Awaiting response from ${cleanAssigneeName}`,
      parentTaskId: null,
      sourceTaskId: sourceTask.id,
      isLegacyImported: false,
      generalData:
        sourceTask.generalData
          ? {
              subKind: sourceTask.generalData.subKind,
              desiredOutcome: sourceTask.generalData.desiredOutcome,
              mainObstacle: sourceTask.generalData.mainObstacle,
              backgroundNotes: fieldSet.has("description")
                ? sourceTask.generalData.backgroundNotes
                : "",
              steps: sourceTask.generalData.steps.map((s) => ({ ...s })),
            }
          : buildInitialGeneralData(
              sourceTask.title,
              /\bagenda\b/i.test(sourceTask.title) ? "meeting_agenda" : "general"
            ),
      assignmentId,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    store.tasks[sharedTaskId] = sharedTask;

    // Copy ONLY the explicitly chosen artifact if `selectedArtifact` is included
    if (fieldSet.has("selectedArtifact") && input.selectedArtifactId) {
      const srcArt = store.artifacts[input.selectedArtifactId];
      if (srcArt && srcArt.taskId === sourceTask.id) {
        const copiedArtId = `art_${crypto.randomUUID()}`;
        store.artifacts[copiedArtId] = {
          id: copiedArtId,
          taskId: sharedTaskId,
          revision: 1,
          kind: srcArt.kind,
          title: srcArt.title,
          contentMarkdown: srcArt.contentMarkdown,
          contentHtml: srcArt.contentHtml,
          contentDigest: srcArt.contentDigest,
          language: srcArt.language,
          computedTotalPaise: srcArt.computedTotalPaise,
          validationPassed: srcArt.validationPassed,
          validationNotes: [...srcArt.validationNotes],
          reviewStatus: "pending",
          createdAtIso: nowIso,
        };
      }
    }

    const assignment: TaskAssignment = {
      id: assignmentId,
      taskId: sharedTaskId,
      sourceTaskId: sourceTask.id,
      spaceId: targetSpace.id,
      requesterId: actorId,
      requesterName: sourceMem.displayName,
      assigneeEmail,
      assigneeUserId: existingAssigneeMem ? existingAssigneeUser?.profile.id ?? null : null,
      assigneeName: cleanAssigneeName,
      status: "pending",
      proposedDueDate: sharedDueDate,
      counterDueDate: null,
      counterNote: null,
      sharedFields: Array.from(fieldSet),
      updatedAtIso: nowIso,
    };
    store.assignments[assignmentId] = assignment;

    let invitation: SpaceInvitation | null = null;
    if (!existingAssigneeMem && (input.createInviteIfMissing ?? true)) {
      if (targetMem.role !== "owner") {
        throw new StoreApiError(
          403,
          "OWNER_INVITE_REQUIRED",
          "Assignee is not yet a member of this space; ask the space owner to invite them first."
        );
      }
      invitation = {
        id: `inv_${crypto.randomUUID()}`,
        spaceId: targetSpace.id,
        spaceName: targetSpace.name,
        spaceKind: targetSpace.kind,
        token: crypto.randomBytes(24).toString("base64url"),
        intendedEmail: assigneeEmail,
        intendedName: cleanAssigneeName,
        role: "editor",
        inviterId: actorId,
        inviterName: targetMem.displayName,
        expiresAtIso: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
        consumedAtIso: null,
        revokedAtIso: null,
        taskAssignmentId: assignmentId,
        createdAtIso: nowIso,
      };
      store.invitations[invitation.id] = invitation;
    }

    appendRedactedEvent(store, {
      taskId: sharedTaskId,
      spaceId: targetSpace.id,
      actorId,
      actorLabel: sourceMem.displayName,
      eventType: "task_shared",
      summary: `${sourceMem.displayName} shared "${sharedTask.title}" with ${cleanAssigneeName} (fields: ${Array.from(fieldSet).join(", ")}).`,
      evidenceClass: "user_confirmed",
      isPrivateSourceRedacted: true,
      nowIso,
    });

    appendRedactedEvent(store, {
      taskId: sourceTask.id,
      spaceId: sourceTask.spaceId,
      actorId,
      actorLabel: sourceMem.displayName,
      eventType: "task_shared",
      summary: `Shared sanitised copy to ${targetSpace.name} for ${cleanAssigneeName}.`,
      evidenceClass: "user_confirmed",
      isPrivateSourceRedacted: true,
      nowIso,
    });

    return {
      sharedTask: projectTaskForViewer(sharedTask, actorId),
      assignment,
      invitation,
    };
  });
}

export interface RespondToAssignmentInput {
  action: "accept" | "decline" | "counter" | "request_review" | "confirm_handoff";
  counterDueDate?: string | null;
  counterNote?: string | null;
}

export async function respondToAssignment(
  actorId: string,
  assignmentId: string,
  input: RespondToAssignmentInput
): Promise<{ assignment: TaskAssignment; task: TaskRecord }> {
  return withStoreTransaction(true, (store) => {
    const assignment = store.assignments[assignmentId];
    if (!assignment) {
      throw new StoreApiError(404, "NOT_FOUND", "Assignment not found.");
    }

    const membership = findMembership(store, assignment.spaceId, actorId);
    if (!membership) {
      // Removed members or outsiders receive neutral 404
      throw new StoreApiError(404, "NOT_FOUND", "Assignment not found.");
    }

    const task = store.tasks[assignment.taskId];
    if (!task) {
      throw new StoreApiError(404, "NOT_FOUND", "Assigned task not found.");
    }

    const actorEmail = membership.email.toLowerCase();
    const isAssignee =
      assignment.assigneeUserId === actorId ||
      assignment.assigneeEmail.toLowerCase() === actorEmail;
    const isRequesterOrOwner =
      assignment.requesterId === actorId || membership.role === "owner";

    const nowIso = new Date().toISOString();

    if (input.action === "confirm_handoff") {
      if (!isRequesterOrOwner) {
        throw new StoreApiError(
          403,
          "REQUESTER_CONFIRM_REQUIRED",
          "Only the requester or space owner can confirm the completed handoff."
        );
      }
      if (assignment.status === "cancelled" || assignment.status === "declined") {
        throw new StoreApiError(
          409,
          "ASSIGNMENT_INACTIVE",
          `Cannot confirm a ${assignment.status} assignment.`
        );
      }

      assignment.status = "confirmed";
      assignment.updatedAtIso = nowIso;

      task.state = "completed";
      task.completionBasis = "recipient_confirmed";
      task.nextActionLabel = "Handoff confirmed";
      task.revision += 1;
      task.updatedAtIso = nowIso;

      if (assignment.sourceTaskId) {
        const srcTask = store.tasks[assignment.sourceTaskId];
        if (srcTask && srcTask.state !== "completed") {
          srcTask.nextActionLabel = `${assignment.assigneeName} completed shared responsibility`;
          srcTask.updatedAtIso = nowIso;
        }
      }

      appendRedactedEvent(store, {
        taskId: task.id,
        spaceId: task.spaceId,
        actorId,
        actorLabel: membership.displayName,
        eventType: "task_completed",
        summary: `${membership.displayName} confirmed handoff from ${assignment.assigneeName}.`,
        evidenceClass: "recipient_confirmed",
        isPrivateSourceRedacted: true,
        nowIso,
      });

      return { assignment, task: projectTaskForViewer(task, actorId) };
    }

    // All assignee actions require active editor/owner membership and matching identity
    if (!isAssignee) {
      throw new StoreApiError(
        403,
        "NOT_ASSIGNEE",
        "Only the designated assignee can respond to this assignment."
      );
    }
    if (membership.role === "viewer") {
      throw new StoreApiError(
        403,
        "VIEWER_READ_ONLY",
        "Assignees must hold editor or owner role."
      );
    }
    if (assignment.status === "cancelled") {
      throw new StoreApiError(
        409,
        "ASSIGNMENT_CANCELLED",
        "This assignment offer is no longer active."
      );
    }

    assignment.assigneeUserId = actorId;
    assignment.assigneeName = membership.displayName;

    if (input.action === "accept") {
      // Enforce single active accepted assignee per task
      const conflictingAccepted = Object.values(store.assignments).find(
        (other) =>
          other.taskId === task.id &&
          other.id !== assignment.id &&
          other.status === "accepted"
      );
      if (conflictingAccepted) {
        throw new StoreApiError(
          409,
          "ALREADY_ASSIGNED",
          "Another member has already accepted this task."
        );
      }

      assignment.status = "accepted";
      if (assignment.counterDueDate) {
        task.dueDate = assignment.counterDueDate;
      }
      task.ownerLabel = membership.displayName;
      if (task.state === "captured") {
        task.state = "planning";
      }
      task.nextActionLabel = `Accepted by ${membership.displayName}`;
      task.revision += 1;
      task.updatedAtIso = nowIso;
    } else if (input.action === "decline") {
      assignment.status = "declined";
      task.ownerLabel = assignment.requesterName;
      task.nextActionLabel = `Declined by ${membership.displayName}, returned to ${assignment.requesterName}`;
      task.revision += 1;
      task.updatedAtIso = nowIso;

      if (assignment.sourceTaskId) {
        const srcTask = store.tasks[assignment.sourceTaskId];
        if (srcTask) {
          srcTask.nextActionLabel = `${membership.displayName} declined. Reassign or handle directly`;
          srcTask.updatedAtIso = nowIso;
        }
      }
    } else if (input.action === "counter") {
      if (!input.counterDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.counterDueDate)) {
        throw new StoreApiError(
          400,
          "INVALID_COUNTER_DATE",
          "Provide a valid YYYY-MM-DD counterDueDate.",
          { field: "counterDueDate" }
        );
      }
      assignment.status = "counter_proposed";
      assignment.counterDueDate = input.counterDueDate;
      assignment.counterNote = input.counterNote?.trim() || null;
      task.dueDate = input.counterDueDate;
      task.dueReason = `Proposed by ${membership.displayName}`;
      task.nextActionLabel = `${membership.displayName} proposed ${input.counterDueDate}`;
      task.revision += 1;
      task.updatedAtIso = nowIso;
    } else if (input.action === "request_review") {
      assignment.status = "review_requested";
      task.state = "review";
      task.nextActionLabel = `Review requested from ${assignment.requesterName}`;
      task.revision += 1;
      task.updatedAtIso = nowIso;
    }

    assignment.updatedAtIso = nowIso;

    appendRedactedEvent(store, {
      taskId: task.id,
      spaceId: task.spaceId,
      actorId,
      actorLabel: membership.displayName,
      eventType: "assignment_responded",
      summary: `${membership.displayName} responded '${input.action}' on "${task.title}".`,
      evidenceClass: "recipient_confirmed",
      isPrivateSourceRedacted: true,
      nowIso,
    });

    return { assignment, task: projectTaskForViewer(task, actorId) };
  });
}

/* ========================================================================== *
 * Reminders & Space-Scoped Redacted Activity                                 *
 * ========================================================================== */

function computeNextFireAtIso(day: string, time: string, zone: string) {
  try { return reminderInstant(day, time, zone); }
  catch { throw new StoreApiError(400, "INVALID_REMINDER_TIME", "Choose a valid date, time and time zone."); }
}

export async function listServerReminders(
  userId: string,
  taskId?: string
): Promise<ReminderRecord[]> {
  return withStoreTransaction(false, (store) => {
    return Object.values(store.reminders)
      .filter((r) => r.ownerId === userId && (!taskId || r.taskId === taskId))
      .sort((a, b) => a.nextFireAtIso.localeCompare(b.nextFireAtIso));
  });
}

export async function createServerReminder(
  userId: string,
  input: {
    taskId: string;
    scheduleKind: ReminderRecord["scheduleKind"];
    localDateIso: string;
    localTimeHm: string;
    timeZone?: string;
    channel: ReminderRecord["channel"];
  }
): Promise<ReminderRecord> {
  return withStoreTransaction(true, (store) => {
    const task = store.tasks[input.taskId];
    const membership = task ? findMembership(store, task.spaceId, userId) : null;
    if (!task || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Task not found.");
    }

    if (task.archived || task.state === "completed" || task.state === "cancelled") {
      throw new StoreApiError(409, "TASK_CLOSED", "Choose an open task.");
    }

    if (input.channel === "cowork_draft" && process.env.NIPTAARA_ENABLE_COWORK !== "true") {
      throw new StoreApiError(
        422,
        "COWORK_UNAVAILABLE",
        "Hosted Cowork scheduling is not enabled on this deployment. Choose in-app or local .ics calendar reminder."
      );
    }

    const occurrenceKey = `${input.localDateIso}T${input.localTimeHm}::${input.channel}::${input.scheduleKind}`;
    const duplicate = Object.values(store.reminders).find(
      (r) =>
        r.ownerId === userId &&
        r.taskId === task.id &&
        r.occurrenceKey === occurrenceKey &&
        r.timeZone === (input.timeZone?.trim() || task.timeZone) &&
        r.status !== "cancelled"
    );
    if (duplicate) {
      return duplicate;
    }

    const nowIso = new Date().toISOString();
    const reminder: ReminderRecord = {
      id: `rem_${crypto.randomUUID()}`,
      taskId: task.id,
      taskTitle: task.title,
      spaceId: task.spaceId,
      ownerId: userId,
      scheduleKind: input.scheduleKind,
      localDateIso: input.localDateIso,
      localTimeHm: input.localTimeHm,
      timeZone: input.timeZone?.trim() || task.timeZone,
      channel: input.channel,
      status: "scheduled",
      nextFireAtIso: computeNextFireAtIso(input.localDateIso, input.localTimeHm, input.timeZone?.trim() || task.timeZone),
      lastFiredAtIso: null,
      occurrenceKey,
      externalJobId: null,
      lastDraftPreview: null,
      createdAtIso: nowIso,
    };

    store.reminders[reminder.id] = reminder;

    appendRedactedEvent(store, {
      taskId: task.id,
      spaceId: task.spaceId,
      actorId: userId,
      actorLabel: membership.displayName,
      eventType: "reminder_scheduled",
      summary: `Scheduled ${input.scheduleKind} check-in (${input.localDateIso} ${input.localTimeHm}, ${input.channel}).`,
      evidenceClass: "user_confirmed",
      isPrivateSourceRedacted: true,
      nowIso,
    });

    return reminder;
  });
}

export async function updateServerReminder(
  userId: string,
  reminderId: string,
  patch: {
    status?: ReminderRecord["status"];
    localDateIso?: string;
    localTimeHm?: string;
  }
): Promise<ReminderRecord> {
  return withStoreTransaction(true, (store) => {
    const reminder = store.reminders[reminderId];
    if (!reminder || reminder.ownerId !== userId) {
      throw new StoreApiError(404, "NOT_FOUND", "Reminder not found.");
    }

    if (patch.status !== undefined) {
      reminder.status = patch.status;
    }
    if (patch.localDateIso !== undefined) {
      reminder.localDateIso = patch.localDateIso;
    }
    if (patch.localTimeHm !== undefined) {
      reminder.localTimeHm = patch.localTimeHm;
    }
    reminder.nextFireAtIso = computeNextFireAtIso(
      reminder.localDateIso,
      reminder.localTimeHm,
      reminder.timeZone
    );

    return reminder;
  });
}

export async function deleteServerReminder(userId: string, reminderId: string): Promise<void> {
  return withStoreTransaction(true, (store) => {
    const reminder = store.reminders[reminderId];
    if (!reminder || reminder.ownerId !== userId) {
      throw new StoreApiError(404, "NOT_FOUND", "Reminder not found.");
    }
    delete store.reminders[reminderId];
  });
}

export async function listSpaceActivity(
  userId: string,
  options: { spaceId?: string; limit?: number } = {}
): Promise<TaskEvent[]> {
  return withStoreTransaction(false, (store) => {
    const memberSpaceIds = new Set(
      Object.values(store.memberships)
        .filter((m) => m.userId === userId)
        .map((m) => m.spaceId)
    );

    if (options.spaceId && !memberSpaceIds.has(options.spaceId)) {
      throw new StoreApiError(404, "NOT_FOUND", "Space not found.");
    }

    const maxItems = Math.max(1, Math.min(options.limit ?? 50, 100));
    return store.events
      .filter((evt) => {
        if (!memberSpaceIds.has(evt.spaceId)) return false;
        if (options.spaceId && evt.spaceId !== options.spaceId) return false;
        return true;
      })
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .slice(0, maxItems);
  });
}

/* ========================================================================== *
 * Atomic Spend Quota Tracker (`reserveQuota` / `settleQuota`)                *
 * ========================================================================== */

function getDailyCapForPrincipal(principalKey: string): number {
  const configuredAccountCap = Number(process.env.NIPTAARA_DAILY_QUOTA_UNITS ?? "240");
  const configuredGuestCap = Number(process.env.NIPTAARA_GUEST_DAILY_QUOTA_UNITS ?? "60");
  if (principalKey.startsWith("guest:")) {
    return Number.isFinite(configuredGuestCap) && configuredGuestCap > 0
      ? configuredGuestCap
      : 60;
  }
  return Number.isFinite(configuredAccountCap) && configuredAccountCap > 0
    ? configuredAccountCap
    : 240;
}

export async function reserveQuota(
  principalKey: string,
  capability: string,
  estimatedUnits: number
): Promise<QuotaReservation> {
  const safeUnits = Math.max(1, Math.ceil(estimatedUnits));
  const dayIso = new Date().toISOString().slice(0, 10);
  const dailyCap = getDailyCapForPrincipal(principalKey);

  return withStoreTransaction(true, (store) => {
    let usedToday = 0;
    for (const entry of Object.values(store.quotaReservations)) {
      if (entry.principalKey === principalKey && entry.dayIso === dayIso) {
        if (entry.status === "reserved") {
          usedToday += entry.reservedUnits;
        } else if (entry.status === "settled") {
          usedToday += entry.settledUnits ?? entry.reservedUnits;
        }
      }
    }

    if (usedToday + safeUnits > dailyCap) {
      throw new StoreApiError(
        429,
        "QUOTA_EXCEEDED",
        `Daily live provider budget (${dailyCap} units) reached for this session. Use local deterministic mode or try again tomorrow.`,
        { retryAfterSeconds: 3600 }
      );
    }

    const reservation: QuotaReservation = {
      id: `qres_${crypto.randomUUID()}`,
      principalKey,
      capability,
      dayIso,
      reservedUnits: safeUnits,
      settledUnits: null,
      status: "reserved",
      createdAtIso: new Date().toISOString(),
    };
    store.quotaReservations[reservation.id] = reservation;
    return reservation;
  });
}

export async function settleQuota(
  reservationId: string,
  actualUnits: number,
  status: "settled" | "released" = "settled"
): Promise<void> {
  return withStoreTransaction(true, (store) => {
    const entry = store.quotaReservations[reservationId];
    if (!entry) return;
    entry.status = status;
    entry.settledUnits = status === "released" ? 0 : Math.max(0, Math.ceil(actualUnits));
  });
}

/* ========================================================================== *
 * Owner-Scoped Dubbing Job Persistence                                       *
 * ========================================================================== */

export async function saveDubbingJobRecord(
  ownerId: string,
  job: ContentStudioDubJob
): Promise<ContentStudioDubJob> {
  return withStoreTransaction(true, (store) => {
    store.dubJobs[job.jobId] = {
      ownerId,
      job,
    };
    if (job.taskId && store.tasks[job.taskId]) {
      const task = store.tasks[job.taskId];
      if (task) {
        const current = task.dubJobs ?? [];
        const idx = current.findIndex((j) => j.jobId === job.jobId);
        const nextDubs =
          idx >= 0
            ? current.map((j, i) => (i === idx ? job : j))
            : [...current, job];
        task.dubJobs = nextDubs;
        task.updatedAtIso = job.updatedAtIso;
      }
    }
    return job;
  });
}

export async function getDubbingJobRecordAuthorized(
  ownerId: string,
  jobId: string
): Promise<ContentStudioDubJob> {
  return withStoreTransaction(false, (store) => {
    const record = store.dubJobs[jobId];
    if (!record || record.ownerId !== ownerId) {
      throw new StoreApiError(404, "NOT_FOUND", "Dubbing job not found.");
    }
    return record.job;
  });
}

/* ========================================================================== *
 * Authorized Follow-up Draft Scope & Idempotency Cache                       *
 * ========================================================================== */

export interface AuthorizedReminderDraftScope {
  reminder: ReminderRecord;
  task: TaskRecord;
  cacheKey: string;
  cachedPayload: Record<string, unknown> | null;
  skipReason: string | null;
}

export async function resolveAuthorizedReminderForDraft(
  userId: string,
  reminderId: string,
  options: {
    expectedRevision?: number;
    idempotencyKey?: string;
  } = {}
): Promise<AuthorizedReminderDraftScope> {
  return withStoreTransaction(false, (store) => {
    const reminder = store.reminders[reminderId];
    if (!reminder || reminder.ownerId !== userId) {
      throw new StoreApiError(404, "NOT_FOUND", "Follow-up reminder not found.");
    }

    const task = store.tasks[reminder.taskId];
    const membership = task ? findMembership(store, task.spaceId, userId) : null;
    if (!task || !membership) {
      throw new StoreApiError(404, "NOT_FOUND", "Task for this follow-up was not found.");
    }

    if (
      options.expectedRevision !== undefined &&
      task.revision !== options.expectedRevision
    ) {
      throw new StoreApiError(
        409,
        "REVISION_CONFLICT",
        `Task is at revision ${task.revision}, expected ${options.expectedRevision}. Refresh before drafting.`,
        { details: { currentRevision: task.revision } }
      );
    }

    const cacheKey = options.idempotencyKey?.trim()
      ? `${userId}::${reminder.id}::${task.revision}::${options.idempotencyKey.trim()}`
      : `${userId}::${task.id}::${reminder.id}::v${task.revision}::${reminder.occurrenceKey}`;

    let skipReason: string | null = null;
    if (task.archived || task.state === "completed" || task.state === "cancelled") {
      skipReason = `Task is already ${task.archived ? "archived" : task.state}; no follow-up draft is needed.`;
    } else if (reminder.status === "cancelled" || reminder.status === "completed") {
      skipReason = `Follow-up reminder is ${reminder.status}; no draft is needed.`;
    }

    const cached = store.followUpDraftCache?.[cacheKey] ?? null;

    return {
      reminder,
      task: projectTaskForViewer(task, userId),
      cacheKey,
      cachedPayload: cached ? cached.payload : null,
      skipReason,
    };
  });
}

export async function saveFollowUpDraftCacheEntry(
  userId: string,
  entry: {
    cacheKey: string;
    taskId: string;
    reminderId: string;
    contentRevision: number;
    occurrenceKey: string;
    payload: Record<string, unknown>;
    draftPreview?: string | null;
  }
): Promise<void> {
  return withStoreTransaction(true, (store) => {
    const reminder = store.reminders[entry.reminderId];
    if (!reminder || reminder.ownerId !== userId) {
      return;
    }
    if (!store.followUpDraftCache) {
      store.followUpDraftCache = {};
    }
    store.followUpDraftCache[entry.cacheKey] = {
      cacheKey: entry.cacheKey,
      ownerId: userId,
      taskId: entry.taskId,
      reminderId: entry.reminderId,
      contentRevision: entry.contentRevision,
      occurrenceKey: entry.occurrenceKey,
      createdAtIso: new Date().toISOString(),
      payload: entry.payload,
    };
    if (entry.draftPreview) {
      reminder.lastDraftPreview = entry.draftPreview.slice(0, 280);
    }
  });
}

export function resetRuntimeStorePathForTests(): void {
  resolvedStorePath = null;
}
