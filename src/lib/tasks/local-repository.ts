import type { NiptaaraCaseRecord } from "@/types/case";
import type {
  ApprovalManifest,
  BillSkillData,
  CaptureRecord,
  ReminderRecord,
  TaskArtifact,
  TaskEvent,
  TaskRecord,
  TaskSkill,
  TaskState,
} from "@/types/task";
import { listCases } from "@/lib/storage/case-store";
import { detectSuspectedFraud } from "@/lib/tasks/guided-skills";
import { computeContentDigest } from "@/lib/tasks/state-machine";

export const LOCAL_V2_DB_NAME = "niptaara_v2_local";
export const LOCAL_V2_DB_VERSION = 1;
export const DEVICE_OPTIN_STORAGE_KEY = "niptaara_v2_device_optin";
export const MIGRATION_LEDGER_STORAGE_KEY = "niptaara_v2_migration_ledger";
export const LOCAL_FALLBACK_STORAGE_KEY = "niptaara_v2_local_fallback";
export const LOCAL_PERSONAL_SPACE_ID = "space_personal_guest";
export const LOCAL_GUEST_ACTOR_ID = "guest_local";

type StoreCollectionName =
  | "tasks"
  | "artifacts"
  | "events"
  | "reminders"
  | "approvals"
  | "captures";

const ALL_COLLECTIONS: readonly StoreCollectionName[] = [
  "tasks",
  "artifacts",
  "events",
  "reminders",
  "approvals",
  "captures",
];

interface LocalSnapshot {
  tasks: TaskRecord[];
  artifacts: TaskArtifact[];
  events: TaskEvent[];
  reminders: ReminderRecord[];
  approvals: ApprovalManifest[];
  captures: CaptureRecord[];
}

export interface MigrationLedgerEntry {
  legacyKey: string;
  legacyCaseId: string;
  legacyUpdatedAtIso: string;
  taskId: string;
  importedAtIso: string;
}

export type MigrationLedgerMap = Record<string, MigrationLedgerEntry>;

export interface LegacyImportPreview {
  totalLegacyCount: number;
  alreadyImportedCount: number;
  pendingCases: NiptaaraCaseRecord[];
  ledger: MigrationLedgerMap;
}

export interface LegacyImportResult {
  importedTasks: TaskRecord[];
  skippedCount: number;
  totalLegacyCount: number;
  ledger: MigrationLedgerMap;
}

const ephemeralMemory: LocalSnapshot = {
  tasks: [],
  artifacts: [],
  events: [],
  reminders: [],
  approvals: [],
  captures: [],
};

let hydratedFromDevice = false;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function makeId(prefix: string): string {
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Checks whether the guest has explicitly enabled `"Keep on this device"`.
 * Default guest session starts ephemeral (in-memory only).
 */
export function isDevicePersistenceEnabled(): boolean {
  if (!isBrowser()) return false;
  try {
    return window.localStorage.getItem(DEVICE_OPTIN_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function getGuestRetentionMode(): "ephemeral" | "device" {
  return isDevicePersistenceEnabled() ? "device" : "ephemeral";
}

function readFallbackSnapshot(): LocalSnapshot {
  if (!isBrowser()) {
    return {
      tasks: [],
      artifacts: [],
      events: [],
      reminders: [],
      approvals: [],
      captures: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_FALLBACK_STORAGE_KEY);
    if (!raw) {
      return {
        tasks: [],
        artifacts: [],
        events: [],
        reminders: [],
        approvals: [],
        captures: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      artifacts: Array.isArray(parsed.artifacts) ? parsed.artifacts : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
      captures: Array.isArray(parsed.captures) ? parsed.captures : [],
    };
  } catch {
    return {
      tasks: [],
      artifacts: [],
      events: [],
      reminders: [],
      approvals: [],
      captures: [],
    };
  }
}

function writeFallbackSnapshot(snapshot: LocalSnapshot): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(LOCAL_FALLBACK_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota or private-browsing storage restrictions cleanly
  }
}

function openLocalV2Db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowser() || typeof window.indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = window.indexedDB.open(LOCAL_V2_DB_NAME, LOCAL_V2_DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error("Failed to open IndexedDB."));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ALL_COLLECTIONS) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: "id" });
        }
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open error."));
    request.onblocked = () => reject(new Error("IndexedDB open blocked."));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB operation failed."));
  });
}

async function readAllFromDeviceCollection<T extends { id: string }>(
  collection: StoreCollectionName
): Promise<T[]> {
  try {
    const db = await openLocalV2Db();
    try {
      const tx = db.transaction(collection, "readonly");
      const store = tx.objectStore(collection);
      const items = await idbReq(store.getAll());
      return Array.isArray(items) ? (items as T[]) : [];
    } finally {
      db.close();
    }
  } catch {
    const fallback = readFallbackSnapshot();
    return (fallback[collection] as unknown as T[]) ?? [];
  }
}

async function putToDeviceCollection<T extends { id: string }>(
  collection: StoreCollectionName,
  records: readonly T[]
): Promise<void> {
  if (records.length === 0) return;
  try {
    const db = await openLocalV2Db();
    try {
      const tx = db.transaction(collection, "readwrite");
      const store = tx.objectStore(collection);
      for (const item of records) {
        await idbReq(store.put(item));
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Transaction failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted."));
      });
    } finally {
      db.close();
    }
  } catch {
    const fallback = readFallbackSnapshot();
    const map = new Map<string, T>();
    for (const existing of fallback[collection] as unknown as T[]) {
      map.set(existing.id, existing);
    }
    for (const rec of records) {
      map.set(rec.id, rec);
    }
    (fallback[collection] as unknown as T[]) = Array.from(map.values());
    writeFallbackSnapshot(fallback);
  }
}

async function deleteFromDeviceCollection(
  collection: StoreCollectionName,
  id: string
): Promise<void> {
  try {
    const db = await openLocalV2Db();
    try {
      const tx = db.transaction(collection, "readwrite");
      await idbReq(tx.objectStore(collection).delete(id));
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Delete transaction failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Delete transaction aborted."));
      });
    } finally {
      db.close();
    }
  } catch {
    const fallback = readFallbackSnapshot();
    (fallback[collection] as Array<{ id: string }>) = (
      fallback[collection] as Array<{ id: string }>
    ).filter((item) => item.id !== id);
    writeFallbackSnapshot(fallback);
  }
}

function mergeById<T extends { id: string }>(a: readonly T[], b: readonly T[]): T[] {
  const map = new Map<string, T>();
  for (const item of a) map.set(item.id, item);
  for (const item of b) map.set(item.id, item);
  return Array.from(map.values());
}

async function ensureHydratedIfOptedIn(): Promise<void> {
  if (!isBrowser() || hydratedFromDevice || !isDevicePersistenceEnabled()) {
    return;
  }
  hydratedFromDevice = true;
  const [tasks, artifacts, events, reminders, approvals, captures] = await Promise.all([
    readAllFromDeviceCollection<TaskRecord>("tasks"),
    readAllFromDeviceCollection<TaskArtifact>("artifacts"),
    readAllFromDeviceCollection<TaskEvent>("events"),
    readAllFromDeviceCollection<ReminderRecord>("reminders"),
    readAllFromDeviceCollection<ApprovalManifest>("approvals"),
    readAllFromDeviceCollection<CaptureRecord>("captures"),
  ]);

  ephemeralMemory.tasks = mergeById(tasks, ephemeralMemory.tasks);
  ephemeralMemory.artifacts = mergeById(artifacts, ephemeralMemory.artifacts);
  ephemeralMemory.events = mergeById(events, ephemeralMemory.events);
  ephemeralMemory.reminders = mergeById(reminders, ephemeralMemory.reminders);
  ephemeralMemory.approvals = mergeById(approvals, ephemeralMemory.approvals);
  ephemeralMemory.captures = mergeById(captures, ephemeralMemory.captures);
}

/**
 * Toggles explicit `"Keep on this device"` opt-in.
 * Enabling flushes all current in-memory guest records to IndexedDB / localStorage fallback.
 */
export async function setDevicePersistenceEnabled(enabled: boolean): Promise<void> {
  if (!isBrowser()) return;
  try {
    if (enabled) {
      window.localStorage.setItem(DEVICE_OPTIN_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(DEVICE_OPTIN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }

  if (enabled) {
    hydratedFromDevice = false;
    await ensureHydratedIfOptedIn();
    // Update captures to reflect device retention
    ephemeralMemory.captures = ephemeralMemory.captures.map((c) =>
      c.retentionMode === "ephemeral" ? { ...c, retentionMode: "device" } : c
    );
    await Promise.all([
      putToDeviceCollection("tasks", ephemeralMemory.tasks),
      putToDeviceCollection("artifacts", ephemeralMemory.artifacts),
      putToDeviceCollection("events", ephemeralMemory.events),
      putToDeviceCollection("reminders", ephemeralMemory.reminders),
      putToDeviceCollection("approvals", ephemeralMemory.approvals),
      putToDeviceCollection("captures", ephemeralMemory.captures),
    ]);
  }
}

export async function clearLocalV2Data(): Promise<void> {
  ephemeralMemory.tasks = [];
  ephemeralMemory.artifacts = [];
  ephemeralMemory.events = [];
  ephemeralMemory.reminders = [];
  ephemeralMemory.approvals = [];
  ephemeralMemory.captures = [];
  hydratedFromDevice = false;

  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(LOCAL_FALLBACK_STORAGE_KEY);
    window.localStorage.removeItem(MIGRATION_LEDGER_STORAGE_KEY);
  } catch {
    // Ignore
  }

  try {
    const db = await openLocalV2Db();
    try {
      const tx = db.transaction([...ALL_COLLECTIONS], "readwrite");
      for (const col of ALL_COLLECTIONS) {
        tx.objectStore(col).clear();
      }
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore
  }
}

/* ========================================================================== *
 * Tasks CRUD                                                                 *
 * ========================================================================== */

export interface LocalTaskFilter {
  state?: TaskState;
  skill?: TaskSkill;
  includeArchived?: boolean;
  search?: string;
}

export function sortTasksForToday(tasks: readonly TaskRecord[]): TaskRecord[] {
  return [...tasks].sort((a, b) => {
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
}

export async function listLocalTasks(filter: LocalTaskFilter = {}): Promise<TaskRecord[]> {
  await ensureHydratedIfOptedIn();
  const q = filter.search?.trim().toLowerCase() ?? "";

  const filtered = ephemeralMemory.tasks.filter((task) => {
    if (!filter.includeArchived && task.archived) return false;
    if (filter.state && task.state !== filter.state) return false;
    if (filter.skill && task.skill !== filter.skill) return false;
    if (q) {
      const hay = `${task.title} ${task.description} ${task.ownerLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return sortTasksForToday(filtered);
}

export async function getLocalTask(id: string): Promise<TaskRecord | null> {
  await ensureHydratedIfOptedIn();
  return ephemeralMemory.tasks.find((t) => t.id === id) ?? null;
}

export async function saveLocalTask(task: TaskRecord): Promise<TaskRecord> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.tasks.findIndex((t) => t.id === task.id);
  if (idx >= 0) {
    ephemeralMemory.tasks[idx] = task;
  } else {
    ephemeralMemory.tasks.push(task);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("tasks", [task]);
  }
  return task;
}

export async function saveLocalTasksBatch(tasks: readonly TaskRecord[]): Promise<TaskRecord[]> {
  await ensureHydratedIfOptedIn();
  for (const task of tasks) {
    const idx = ephemeralMemory.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) {
      ephemeralMemory.tasks[idx] = task;
    } else {
      ephemeralMemory.tasks.push(task);
    }
  }
  if (isDevicePersistenceEnabled() && tasks.length > 0) {
    await putToDeviceCollection("tasks", tasks);
  }
  return [...tasks];
}

export async function deleteLocalTask(id: string): Promise<void> {
  await ensureHydratedIfOptedIn();
  ephemeralMemory.tasks = ephemeralMemory.tasks.filter((t) => t.id !== id);
  if (isDevicePersistenceEnabled()) {
    await deleteFromDeviceCollection("tasks", id);
  }
}

/* ========================================================================== *
 * Artifacts CRUD                                                             *
 * ========================================================================== */

export async function listLocalArtifacts(taskId?: string): Promise<TaskArtifact[]> {
  await ensureHydratedIfOptedIn();
  const items = taskId
    ? ephemeralMemory.artifacts.filter((a) => a.taskId === taskId)
    : [...ephemeralMemory.artifacts];
  return items.sort((a, b) => {
    if (a.taskId === b.taskId && b.revision !== a.revision) {
      return b.revision - a.revision;
    }
    return b.createdAtIso.localeCompare(a.createdAtIso);
  });
}

export async function getLocalArtifact(id: string): Promise<TaskArtifact | null> {
  await ensureHydratedIfOptedIn();
  return ephemeralMemory.artifacts.find((a) => a.id === id) ?? null;
}

export async function saveLocalArtifact(artifact: TaskArtifact): Promise<TaskArtifact> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.artifacts.findIndex((a) => a.id === artifact.id);
  if (idx >= 0) {
    ephemeralMemory.artifacts[idx] = artifact;
  } else {
    ephemeralMemory.artifacts.push(artifact);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("artifacts", [artifact]);
  }
  return artifact;
}

export async function deleteLocalArtifact(id: string): Promise<void> {
  await ensureHydratedIfOptedIn();
  ephemeralMemory.artifacts = ephemeralMemory.artifacts.filter((a) => a.id !== id);
  if (isDevicePersistenceEnabled()) {
    await deleteFromDeviceCollection("artifacts", id);
  }
}

/* ========================================================================== *
 * Events CRUD                                                                *
 * ========================================================================== */

export async function listLocalEvents(taskId?: string): Promise<TaskEvent[]> {
  await ensureHydratedIfOptedIn();
  const list = taskId
    ? ephemeralMemory.events.filter((e) => e.taskId === taskId)
    : [...ephemeralMemory.events];
  return list.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export async function appendLocalEvent(event: TaskEvent): Promise<TaskEvent> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.events.findIndex((e) => e.id === event.id);
  if (idx >= 0) {
    ephemeralMemory.events[idx] = event;
  } else {
    ephemeralMemory.events.push(event);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("events", [event]);
  }
  return event;
}

/* ========================================================================== *
 * Reminders CRUD                                                             *
 * ========================================================================== */

export async function listLocalReminders(taskId?: string): Promise<ReminderRecord[]> {
  await ensureHydratedIfOptedIn();
  const list = taskId
    ? ephemeralMemory.reminders.filter((r) => r.taskId === taskId)
    : [...ephemeralMemory.reminders];
  return list.sort((a, b) => a.nextFireAtIso.localeCompare(b.nextFireAtIso));
}

export async function saveLocalReminder(reminder: ReminderRecord): Promise<ReminderRecord> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.reminders.findIndex((r) => r.id === reminder.id);
  if (idx >= 0) {
    ephemeralMemory.reminders[idx] = reminder;
  } else {
    ephemeralMemory.reminders.push(reminder);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("reminders", [reminder]);
  }
  return reminder;
}

export async function deleteLocalReminder(id: string): Promise<void> {
  await ensureHydratedIfOptedIn();
  ephemeralMemory.reminders = ephemeralMemory.reminders.filter((r) => r.id !== id);
  if (isDevicePersistenceEnabled()) {
    await deleteFromDeviceCollection("reminders", id);
  }
}

/* ========================================================================== *
 * Approvals CRUD                                                             *
 * ========================================================================== */

export async function listLocalApprovals(taskId?: string): Promise<ApprovalManifest[]> {
  await ensureHydratedIfOptedIn();
  const list = taskId
    ? ephemeralMemory.approvals.filter((a) => a.taskId === taskId)
    : [...ephemeralMemory.approvals];
  return list.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export async function getLocalApproval(id: string): Promise<ApprovalManifest | null> {
  await ensureHydratedIfOptedIn();
  return ephemeralMemory.approvals.find((a) => a.id === id) ?? null;
}

export async function saveLocalApproval(manifest: ApprovalManifest): Promise<ApprovalManifest> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.approvals.findIndex((a) => a.id === manifest.id);
  if (idx >= 0) {
    ephemeralMemory.approvals[idx] = manifest;
  } else {
    ephemeralMemory.approvals.push(manifest);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("approvals", [manifest]);
  }
  return manifest;
}

/* ========================================================================== *
 * Captures CRUD                                                              *
 * ========================================================================== */

export async function listLocalCaptures(): Promise<CaptureRecord[]> {
  await ensureHydratedIfOptedIn();
  return [...ephemeralMemory.captures].sort((a, b) =>
    b.createdAtIso.localeCompare(a.createdAtIso)
  );
}

export async function getLocalCapture(id: string): Promise<CaptureRecord | null> {
  await ensureHydratedIfOptedIn();
  return ephemeralMemory.captures.find((c) => c.id === id) ?? null;
}

export async function saveLocalCapture(capture: CaptureRecord): Promise<CaptureRecord> {
  await ensureHydratedIfOptedIn();
  const idx = ephemeralMemory.captures.findIndex((c) => c.id === capture.id);
  if (idx >= 0) {
    ephemeralMemory.captures[idx] = capture;
  } else {
    ephemeralMemory.captures.push(capture);
  }
  if (isDevicePersistenceEnabled()) {
    await putToDeviceCollection("captures", [capture]);
  }
  return capture;
}

export interface GuestImportBundle {
  tasks: TaskRecord[];
  artifacts: TaskArtifact[];
}

export async function exportGuestBundleForImport(
  selectedTaskIds?: readonly string[]
): Promise<GuestImportBundle> {
  await ensureHydratedIfOptedIn();
  const idSet = selectedTaskIds ? new Set(selectedTaskIds) : null;
  const tasks = ephemeralMemory.tasks.filter((t) => !idSet || idSet.has(t.id));
  const taskIdSet = new Set(tasks.map((t) => t.id));
  const artifacts = ephemeralMemory.artifacts.filter((a) => taskIdSet.has(a.taskId));
  return { tasks, artifacts };
}

/* ========================================================================== *
 * Non-Destructive Idempotent Legacy v1 Case Importer                         *
 * ========================================================================== */

function makeLegacyDedupKey(legacyCase: NiptaaraCaseRecord): string {
  return `${legacyCase.id}::${legacyCase.updatedAtIso}`;
}

export function readMigrationLedger(): MigrationLedgerMap {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(MIGRATION_LEDGER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as MigrationLedgerMap;
  } catch {
    return {};
  }
}

function writeMigrationLedger(ledger: MigrationLedgerMap): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(MIGRATION_LEDGER_STORAGE_KEY, JSON.stringify(ledger));
  } catch {
    // Ignore storage error cleanly
  }
}

function mapLegacyCaseToTask(
  legacyCase: NiptaaraCaseRecord,
  existingTaskId?: string
): {
  task: TaskRecord;
  artifact: TaskArtifact | null;
  event: TaskEvent;
} {
  const taskId = existingTaskId || `task_legacy_${legacyCase.id}`;
  const provider = legacyCase.extractedDoc?.providerName?.trim();
  const title = provider
    ? `Bill check — ${provider}`
    : legacyCase.sourceFileName.trim()
      ? `Bill check — ${legacyCase.sourceFileName.trim()}`
      : "Imported bill dispute";

  const billData: BillSkillData = {
    extractedDoc: legacyCase.extractedDoc,
    sourceFileName: legacyCase.sourceFileName,
    userClaimText: legacyCase.voiceTranscript,
    userClarifications: {},
    discrepancyFlags: legacyCase.discrepancyFlags ?? [],
    matchedRules: (legacyCase.matchedRules ?? []).map((rule) => ({
      ruleId: rule.ruleId,
      authority: rule.authority,
      title: rule.title,
      clauseText: rule.clauseText,
      requiredFields: [],
      evidenceChecklist: rule.evidenceChecklist ?? [],
      similarityScore: rule.similarityScore,
    })),
    verdict: legacyCase.prismResult?.verdict ?? null,
    executionPacket: legacyCase.executionPacket,
    auditResult: legacyCase.auditResult,
    replyRecord: null,
    resolutionState: "prepared",
    followUpDateIso: null,
    suspectFraud: detectSuspectedFraud(legacyCase.voiceTranscript ?? ""),
    legacyCaseId: legacyCase.id,
  };

  const hasPacket = Boolean(legacyCase.executionPacket);

  const task: TaskRecord = {
    id: taskId,
    spaceId: LOCAL_PERSONAL_SPACE_ID,
    spaceKind: "personal",
    creatorId: LOCAL_GUEST_ACTOR_ID,
    ownerLabel: "You",
    title,
    description:
      legacyCase.voiceTranscript.trim() ||
      `Imported from Niptaara v1 (${legacyCase.sourceFileName || legacyCase.id}).`,
    sourceExcerpt: legacyCase.voiceTranscript.trim(),
    captureId: null,
    mode: "do_for_me",
    skill: "bill_dispute",
    requestedOutcome: "accepted_artifact",
    state: hasPacket ? "review" : "needs_input",
    revision: 1,
    // Strictly unverified on import until re-reviewed in v2!
    approvedRevision: null,
    completionBasis: null,
    dueDate: legacyCase.extractedDoc?.dueDateIso ?? null,
    dueReason: legacyCase.extractedDoc?.dueDateIso
      ? "Extracted from legacy v1 document"
      : null,
    timeZone: "Asia/Kolkata",
    snoozedUntilDate: null,
    archived: false,
    pinned: false,
    outputLanguage: legacyCase.languageCode,
    nextActionLabel: hasPacket
      ? "Re-review imported v1 packet before external handoff"
      : "Complete missing bill details",
    parentTaskId: null,
    sourceTaskId: null,
    isLegacyImported: true,
    billData,
    createdAtIso: legacyCase.createdAtIso,
    updatedAtIso: legacyCase.updatedAtIso,
  };

  let artifact: TaskArtifact | null = null;
  if (legacyCase.executionPacket) {
    const md = [
      `# ${legacyCase.executionPacket.emailSubject}`,
      "",
      `**Recipient guidance:** ${legacyCase.executionPacket.recipientGuidance}`,
      "",
      legacyCase.executionPacket.emailBody,
    ].join("\n");

    artifact = {
      id: `art_legacy_${legacyCase.id}`,
      taskId,
      revision: 1,
      kind: "bill_letter",
      title: legacyCase.executionPacket.emailSubject,
      contentMarkdown: md,
      emailSubject: legacyCase.executionPacket.emailSubject,
      emailBody: legacyCase.executionPacket.emailBody,
      contentDigest: computeContentDigest(md),
      language: legacyCase.languageCode,
      validationPassed: false,
      validationNotes: [
        "Imported from Niptaara v1 — marked unverified until you re-review facts and amounts.",
        ...(legacyCase.status === "exported"
          ? ["Legacy status was 'exported'; external delivery history is unknown in v2."]
          : []),
      ],
      reviewStatus: "pending",
      createdAtIso: legacyCase.updatedAtIso,
    };
  }

  const event: TaskEvent = {
    id: makeId("evt_legacy"),
    taskId,
    spaceId: LOCAL_PERSONAL_SPACE_ID,
    actorId: LOCAL_GUEST_ACTOR_ID,
    actorLabel: "System",
    eventType: "legacy_imported",
    summary: `Imported legacy v1 case (${legacyCase.sourceFileName || legacyCase.id}) as unverified draft.`,
    evidenceClass: "system",
    isPrivateSourceRedacted: false,
    createdAtIso: legacyCase.updatedAtIso,
  };

  return { task, artifact, event };
}

/**
 * Non-destructively previews legacy v1 cases from `niptaara_db` (`@/lib/storage/case-store`)
 * without modifying or deleting any v1 record.
 */
export async function previewLegacyCases(): Promise<LegacyImportPreview> {
  await ensureHydratedIfOptedIn();
  const allLegacy = await listCases();
  const ledger = readMigrationLedger();

  const pendingCases = allLegacy.filter((legacyCase) => {
    const key = makeLegacyDedupKey(legacyCase);
    return !ledger[key];
  });

  return {
    totalLegacyCount: allLegacy.length,
    alreadyImportedCount: allLegacy.length - pendingCases.length,
    pendingCases,
    ledger,
  };
}

/**
 * Idempotently imports legacy v1 cases into Personal v2 `bill_dispute` tasks.
 * Never mutates or deletes `niptaara_db`. Deduplicates by `legacyCase.id + updatedAtIso`.
 */
export async function importLegacyCasesToTasks(options?: {
  selectedCaseIds?: readonly string[];
}): Promise<LegacyImportResult> {
  await ensureHydratedIfOptedIn();
  const allLegacy = await listCases();
  const ledger: MigrationLedgerMap = { ...readMigrationLedger() };
  const selectedSet = options?.selectedCaseIds ? new Set(options.selectedCaseIds) : null;

  const importedTasks: TaskRecord[] = [];
  const importedArtifacts: TaskArtifact[] = [];
  const importedEvents: TaskEvent[] = [];
  let skippedCount = 0;

  for (const legacyCase of allLegacy) {
    if (selectedSet && !selectedSet.has(legacyCase.id)) {
      skippedCount += 1;
      continue;
    }

    const dedupKey = makeLegacyDedupKey(legacyCase);
    if (ledger[dedupKey]) {
      skippedCount += 1;
      continue;
    }

    // Check if an older revision of this same legacyCase.id was imported earlier so we update in-place
    const priorEntry = Object.values(ledger).find((e) => e.legacyCaseId === legacyCase.id);
    const { task, artifact, event } = mapLegacyCaseToTask(legacyCase, priorEntry?.taskId);

    importedTasks.push(task);
    if (artifact) importedArtifacts.push(artifact);
    importedEvents.push(event);

    ledger[dedupKey] = {
      legacyKey: dedupKey,
      legacyCaseId: legacyCase.id,
      legacyUpdatedAtIso: legacyCase.updatedAtIso,
      taskId: task.id,
      importedAtIso: new Date().toISOString(),
    };
  }

  if (importedTasks.length > 0) {
    await saveLocalTasksBatch(importedTasks);
    for (const art of importedArtifacts) {
      await saveLocalArtifact(art);
    }
    for (const evt of importedEvents) {
      await appendLocalEvent(evt);
    }
    writeMigrationLedger(ledger);
  }

  return {
    importedTasks,
    skippedCount,
    totalLegacyCount: allLegacy.length,
    ledger,
  };
}
