"use client";
import { reminderInstant } from "@/lib/tasks/reminder-time";


import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { IndicLangCode } from "@/types/case";
import type {
  BillSkillData,
  CapabilitiesPayload,
  CompletionBasis,
  GeneralSkillData,
  OperatingMode,
  QuoteInputData,
  RehearsalData,
  ReminderRecord,
  SpaceRecord,
  StudyStartData,
  TaskArtifact,
  TaskAssignment,
  TaskEvent,
  TaskProposal,
  TaskRecord,
  TaskState,
  UserProfile,
} from "@/types/task";
import {
  appendLocalEvent,
  clearLocalV2Data,
  deleteLocalArtifact,
  deleteLocalReminder,
  deleteLocalTask,
  exportGuestBundleForImport,
  getLocalTask,
  importLegacyCasesToTasks,
  isDevicePersistenceEnabled,
  listLocalArtifacts,
  listLocalEvents,
  listLocalReminders,
  listLocalTasks,
  LOCAL_GUEST_ACTOR_ID,
  LOCAL_PERSONAL_SPACE_ID,
  previewLegacyCases,
  saveLocalArtifact,
  saveLocalReminder,
  saveLocalTask,
  saveLocalTasksBatch,
  setDevicePersistenceEnabled,
  sortTasksForToday,
  type LegacyImportPreview,
  type LegacyImportResult,
} from "@/lib/tasks/local-repository";
import {
  buildGeneralArtifact,
  buildInitialGeneralData,
  buildInitialRehearsalData,
  buildInitialStudyData,
  buildRehearsalArtifact,
  buildStudyMarkdownArtifact,
  detectSuspectedFraud,
} from "@/lib/tasks/guided-skills";
import { buildQuoteArtifact, parseQuotePrompt } from "@/lib/tasks/quote-engine";
import {
  computeContentDigest,
  defaultNextActionForState,
  markStaleArtifacts,
  mutateTaskInputs,
  reopenTask,
  transitionTask,
} from "@/lib/tasks/state-machine";

const COMPOSER_DRAFT_KEY = "niptaara_v2_composer_draft";
const ACTIVE_SPACE_STORAGE_KEY = "niptaara_v2_active_space";

export interface PendingAttachment {
  file: File;
  name: string;
  sizeBytes: number;
  mimeType: string;
}

export interface TaskDetailPayload {
  task: TaskRecord;
  artifacts: TaskArtifact[];
  events: TaskEvent[];
  assignments: TaskAssignment[];
  reminders: ReminderRecord[];
  canEdit: boolean;
  space: SpaceRecord | null;
}

export interface TaskPatchInput {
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
  billData?: BillSkillData | null;
  generalData?: GeneralSkillData | null;
  transitionTo?: TaskState;
  reopen?: boolean;
  explicitOwnerAction?: boolean;
  completionBasis?: CompletionBasis;
  acceptCurrentRevision?: boolean;
}

export type TaskMutationOutcome =
  | {
      ok: true;
      task: TaskRecord;
      artifacts?: TaskArtifact[];
      events?: TaskEvent[];
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      currentTask?: TaskRecord;
    };

export interface RunSkillInput {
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

export interface CreateReminderInput {
  taskId: string;
  taskTitle: string;
  scheduleKind?: "once" | "weekly";
  localDateIso: string;
  localTimeHm?: string;
  timeZone?: string;
  channel?: "in_app" | "local_ics" | "cowork_draft";
}

interface V2WorkspaceContextValue {
  hydrated: boolean;
  loading: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  spaces: SpaceRecord[];
  activeSpaceId: string;
  activeSpace: SpaceRecord;
  setActiveSpaceId: (spaceId: string) => void;
  composerDraft: string;
  setComposerDraft: (value: string) => void;
  pendingAttachment: PendingAttachment | null;
  setPendingAttachment: (att: PendingAttachment | null) => void;
  devicePersistence: boolean;
  toggleDevicePersistence: (enabled: boolean) => Promise<void>;
  tasks: TaskRecord[];
  artifacts: TaskArtifact[];
  reminders: ReminderRecord[];
  events: TaskEvent[];
  capabilities: CapabilitiesPayload | null;
  legacyPreview: LegacyImportPreview | null;
  guestImportCandidate: { tasks: TaskRecord[]; artifacts: TaskArtifact[] } | null;
  refreshAll: () => Promise<void>;
  createTasksFromProposals: (
    proposals: readonly TaskProposal[],
    rawCaptureText: string,
    targetSpaceId?: string
  ) => Promise<TaskRecord[]>;
  getTaskDetail: (taskId: string) => Promise<TaskDetailPayload | null>;
  updateTask: (taskId: string, patch: TaskPatchInput) => Promise<TaskMutationOutcome>;
  runTaskSkill: (taskId: string, input?: RunSkillInput) => Promise<TaskMutationOutcome>;
  deleteTask: (taskId: string) => Promise<boolean>;
  deleteArtifact: (artifactId: string) => Promise<void>;
  createReminder: (input: CreateReminderInput) => Promise<ReminderRecord | null>;
  updateReminderStatus: (
    reminderId: string,
    status: ReminderRecord["status"]
  ) => Promise<ReminderRecord | null>;
  deleteReminder: (reminderId: string) => Promise<void>;
  importLegacyCases: (selectedIds?: string[]) => Promise<LegacyImportResult>;
  refreshLegacyPreview: () => Promise<void>;
  signInOrRegister: (payload: {
    action: "signin" | "register";
    email: string;
    displayName?: string;
    password?: string;
    locale?: IndicLangCode;
    outputLanguage?: IndicLangCode;
    timeZone?: string;
  }) => Promise<{ ok: boolean; error?: string; user?: UserProfile }>;
  signOut: () => Promise<void>;
  importSelectedGuestTasks: (selectedTaskIds: string[]) => Promise<{ ok: boolean; count: number; error?: string }>;
  dismissGuestImport: () => void;
  clearGuestData: () => Promise<void>;
}

const GUEST_PERSONAL_SPACE: SpaceRecord = {
  id: LOCAL_PERSONAL_SPACE_ID,
  kind: "personal",
  name: "Personal",
  ownerId: LOCAL_GUEST_ACTOR_ID,
  createdAtIso: "2026-12-26T00:00:00.000Z",
};

const V2WorkspaceContext = createContext<V2WorkspaceContextValue | null>(null);

function makeLocalId(prefix: string): string {
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function buildInitialQuoteData(proposal: TaskProposal): QuoteInputData {
  const parsed = parseQuotePrompt(proposal.sourceExcerpt || proposal.title);
  const hint = proposal.structuredHint as Partial<QuoteInputData> | undefined;
  return {
    clientName:
      (typeof hint?.clientName === "string" && hint.clientName) ||
      parsed.clientName ||
      "",
    clientEmail:
      (typeof hint?.clientEmail === "string" && hint.clientEmail) ||
      parsed.clientEmail ||
      "",
    currency: "INR",
    items:
      Array.isArray(hint?.items) && hint.items.length > 0
        ? hint.items
        : parsed.items && parsed.items.length > 0
          ? parsed.items
          : [
              {
                id: makeLocalId("qi"),
                description: "Deliverable",
                quantity: 1,
                unitRatePaise: 0,
              },
            ],
    orderDiscountPaise:
      typeof hint?.orderDiscountPaise === "number"
        ? hint.orderDiscountPaise
        : (parsed.orderDiscountPaise ?? 0),
    taxMode: hint?.taxMode ?? parsed.taxMode ?? "unspecified",
    gstPercent: hint?.gstPercent ?? parsed.gstPercent ?? null,
    notes: hint?.notes ?? "",
    validUntilDate: hint?.validUntilDate ?? null,
  };
}

function inferGeneralSubKind(text: string): GeneralSkillData["subKind"] {
  if (/\b(dentist|doctor|clinic|appointment|salon|checkup|hospital)\b/i.test(text)) {
    return "appointment";
  }
  if (/\b(intern|internship|jobs?|resume|cv|cover letter)\b/i.test(text)) {
    return "job_application";
  }
  if (/\b(agenda|meeting|sync|standup)\b/i.test(text)) {
    return "meeting_agenda";
  }
  return "general";
}

function buildLocalTaskFromProposal(
  proposal: TaskProposal,
  space: SpaceRecord,
  outputLanguage: IndicLangCode,
  nowIso: string
): { task: TaskRecord; initialArtifact: TaskArtifact | null } {
  const taskId = makeLocalId("task");
  const promptText = proposal.sourceExcerpt || proposal.title;

  let quoteData: QuoteInputData | null = null;
  let studyData: StudyStartData | null = null;
  let rehearsalData: RehearsalData | null = null;
  let billData: BillSkillData | null = null;
  let generalData: GeneralSkillData | null = null;
  let initialState: TaskState = "captured";

  if (proposal.skill === "quote") {
    quoteData = buildInitialQuoteData(proposal);
    initialState = quoteData.taxMode === "unspecified" ? "needs_input" : "review";
  } else if (proposal.skill === "study_start") {
    studyData = buildInitialStudyData(promptText, proposal.title);
    initialState = "review";
  } else if (proposal.skill === "rehearsal") {
    rehearsalData = buildInitialRehearsalData(promptText, outputLanguage);
    initialState = "needs_input";
  } else if (proposal.skill === "bill_dispute") {
    billData = {
      extractedDoc: null,
      sourceFileName: "",
      userClaimText: promptText,
      userClarifications: {},
      discrepancyFlags: [],
      matchedRules: [],
      verdict: null,
      executionPacket: null,
      auditResult: null,
      replyRecord: null,
      resolutionState: "prepared",
      followUpDateIso: null,
      suspectFraud: detectSuspectedFraud(promptText),
    };
    initialState = "needs_input";
  } else if (proposal.skill === "general") {
    const kind = proposal.structuredHint?.subKind;
    generalData = buildInitialGeneralData(promptText,
      kind === "appointment" || kind === "job_application" || kind === "meeting_agenda" ? kind : inferGeneralSubKind(promptText), proposal.structuredHint?.steps);
    initialState = "review";
  } else {
    generalData = buildInitialGeneralData(promptText, "general", proposal.structuredHint?.steps);
    initialState = "captured";
  }

  const task: TaskRecord = {
    id: taskId,
    spaceId: space.id,
    spaceKind: space.kind,
    creatorId: LOCAL_GUEST_ACTOR_ID,
    ownerLabel: "You",
    title: proposal.title.trim() || "Untitled task",
    description: promptText,
    sourceExcerpt: proposal.sourceExcerpt || proposal.title,
    captureId: null,
    mode: proposal.mode,
    skill: proposal.skill,
    requestedOutcome: proposal.outcome,
    state: initialState,
    revision: 1,
    approvedRevision: null,
    completionBasis: null,
    dueDate: proposal.dueDate ?? null,
    dueReason: proposal.dueReason ?? null,
    timeZone: "Asia/Kolkata",
    snoozedUntilDate: null,
    archived: false,
    pinned: false,
    outputLanguage,
    nextActionLabel:
      generalData?.steps[0]?.text || proposal.nextQuestion ||
      (proposal.skill === "study_start"
        ? studyData?.firstTinyAction ?? defaultNextActionForState(initialState, proposal.skill)
        : defaultNextActionForState(initialState, proposal.skill)),
    parentTaskId: null,
    sourceTaskId: null,
    isLegacyImported: false,
    quoteData,
    studyData,
    rehearsalData,
    billData,
    generalData,
    dubJobs: [],
    assignmentId: null,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  let initialArtifact: TaskArtifact | null = null;
  if (proposal.skill === "quote" && quoteData) {
    initialArtifact = buildQuoteArtifact(task, quoteData, nowIso).artifact;
  } else if (proposal.skill === "study_start" && studyData) {
    initialArtifact = buildStudyMarkdownArtifact(task, studyData, nowIso);
  } else if (proposal.skill === "general" && generalData) {
    initialArtifact = buildGeneralArtifact(task, generalData, nowIso);
  }

  return { task, initialArtifact };
}

export function V2WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [spaces, setSpaces] = useState<SpaceRecord[]>([GUEST_PERSONAL_SPACE]);
  const [activeSpaceId, setActiveSpaceIdState] = useState<string>(LOCAL_PERSONAL_SPACE_ID);
  const [composerDraft, setComposerDraftState] = useState<string>("");
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [devicePersistence, setDevicePersistenceState] = useState<boolean>(false);

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [artifacts, setArtifacts] = useState<TaskArtifact[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilitiesPayload | null>(null);
  const [legacyPreview, setLegacyPreview] = useState<LegacyImportPreview | null>(null);
  const [guestImportCandidate, setGuestImportCandidate] = useState<{
    tasks: TaskRecord[];
    artifacts: TaskArtifact[];
  } | null>(null);

  const authenticatedRef = useRef(authenticated);
  authenticatedRef.current = authenticated;
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;
  const draftTouchedByUserRef = useRef(false);
  const initialDraftCheckedRef = useRef(false);
  const refreshSeqRef = useRef(0);
  const refreshAbortRef = useRef<AbortController | null>(null);

  const setComposerDraft = useCallback((value: string) => {
    draftTouchedByUserRef.current = true;
    setComposerDraftState(value);
    if (typeof window !== "undefined") {
      try {
        if (value) {
          const ownerKey = userIdRef.current ?? "guest";
          window.sessionStorage.setItem(
            COMPOSER_DRAFT_KEY,
            JSON.stringify({ text: value, ownerKey, updatedAtMs: Date.now() })
          );
        } else {
          window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
        }
      } catch {
        // Ignore storage error without restoring deleted text
      }
    }
  }, []);

  const setActiveSpaceId = useCallback((spaceId: string) => {
    setActiveSpaceIdState(spaceId);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(ACTIVE_SPACE_STORAGE_KEY, spaceId);
      } catch {
        // Ignore storage error
      }
    }
  }, []);

  const refreshLegacyPreview = useCallback(async () => {
    try {
      const preview = await previewLegacyCases();
      setLegacyPreview(preview);
    } catch {
      setLegacyPreview(null);
    }
  }, []);

  const loadGuestState = useCallback(async () => {
    const [localTasks, localArtifacts, localReminders, localEvents] = await Promise.all([
      listLocalTasks({ includeArchived: true }),
      listLocalArtifacts(),
      listLocalReminders(),
      listLocalEvents(),
    ]);
    setSpaces([GUEST_PERSONAL_SPACE]);
    setActiveSpaceIdState(LOCAL_PERSONAL_SPACE_ID);
    setTasks(localTasks);
    setArtifacts(localArtifacts);
    setReminders(localReminders);
    setEvents(localEvents);
    setDevicePersistenceState(isDevicePersistenceEnabled());
  }, []);

  const loadAuthenticatedState = useCallback(async (rawSpaces: unknown[]) => {
    const serverSpaces: SpaceRecord[] = (Array.isArray(rawSpaces) ? rawSpaces : [])
      .map((entry) => {
        if (entry && typeof entry === "object" && "space" in entry) {
          return (entry as { space: SpaceRecord }).space;
        }
        return entry as SpaceRecord;
      })
      .filter((s): s is SpaceRecord => Boolean(s && typeof s.id === "string"));

    const nextSpaces = serverSpaces.length > 0 ? serverSpaces : [GUEST_PERSONAL_SPACE];
    setSpaces(nextSpaces);

    setActiveSpaceIdState((prev) => {
      if (nextSpaces.some((s) => s.id === prev)) return prev;
      try {
        const stored = window.localStorage.getItem(ACTIVE_SPACE_STORAGE_KEY);
        if (stored && nextSpaces.some((s) => s.id === stored)) return stored;
      } catch {
        // ignore
      }
      const personal = nextSpaces.find((s) => s.kind === "personal");
      return personal?.id ?? nextSpaces[0]!.id;
    });

    const [tasksRes, remindersRes, activityRes] = await Promise.all([
      fetch("/api/v2/tasks?includeArchived=true&limit=50", { cache: "no-store" }),
      fetch("/api/v2/reminders", { cache: "no-store" }),
      fetch("/api/v2/activity?limit=100", { cache: "no-store" }),
    ]);

    if (tasksRes.ok) {
      const data = (await tasksRes.json()) as { tasks?: TaskRecord[] };
      const fetchedTasks = Array.isArray(data.tasks) ? data.tasks : [];
      setTasks(sortTasksForToday(fetchedTasks));
    }

    if (remindersRes.ok) {
      const data = (await remindersRes.json()) as { reminders?: ReminderRecord[] };
      setReminders(Array.isArray(data.reminders) ? data.reminders : []);
    }

    if (activityRes.ok) {
      const data = (await activityRes.json()) as { events?: TaskEvent[] };
      setEvents(Array.isArray(data.events) ? data.events : []);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const timeoutId =
      typeof window !== "undefined"
        ? window.setTimeout(() => controller.abort(), 8000)
        : null;

    setLoading(true);
    try {
      const [sessionRes, capRes] = await Promise.all([
        fetch("/api/v2/auth/session", { cache: "no-store", signal: controller.signal }).catch(
          () => null
        ),
        fetch("/api/v2/capabilities", { cache: "no-store", signal: controller.signal }).catch(
          () => null
        ),
      ]);

      if (seq !== refreshSeqRef.current) return;

      if (capRes?.ok) {
        const capData = (await capRes.json().catch(() => null)) as CapabilitiesPayload | null;
        if (capData && seq === refreshSeqRef.current) {
          setCapabilities(capData);
        }
      }

      if (sessionRes?.ok) {
        const sessionData = (await sessionRes.json().catch(() => null)) as {
          authenticated?: boolean;
          user?: UserProfile | null;
          spaces?: SpaceRecord[];
        } | null;
        if (seq !== refreshSeqRef.current) return;

        if (sessionData?.authenticated && sessionData.user) {
          const prevOwner = userIdRef.current;
          setAuthenticated(true);
          setUser(sessionData.user);
          // Do not allow an earlier guest or different user's unedited stored draft to bleed across owners
          if (prevOwner && prevOwner !== sessionData.user.id && !draftTouchedByUserRef.current) {
            setComposerDraftState("");
          }
          await loadAuthenticatedState(sessionData.spaces ?? []);
        } else {
          const prevOwner = userIdRef.current;
          setAuthenticated(false);
          setUser(null);
          if (prevOwner && !draftTouchedByUserRef.current) {
            setComposerDraftState("");
          }
          await loadGuestState();
        }
      } else {
        setAuthenticated(false);
        setUser(null);
        await loadGuestState();
      }

      if (seq === refreshSeqRef.current) {
        await refreshLegacyPreview();
      }
    } finally {
      if (timeoutId !== null && typeof window !== "undefined") {
        window.clearTimeout(timeoutId);
      }
      if (seq === refreshSeqRef.current) {
        setLoading(false);
        setHydrated(true);
      }
    }
  }, [loadAuthenticatedState, loadGuestState, refreshLegacyPreview]);

  // Restore saved session draft ONCE on cold mount only if the user has not already typed or cleared
  useEffect(() => {
    if (initialDraftCheckedRef.current) return;
    initialDraftCheckedRef.current = true;
    if (typeof window === "undefined" || draftTouchedByUserRef.current) return;
    try {
      const raw = window.sessionStorage.getItem(COMPOSER_DRAFT_KEY);
      if (!raw) return;
      let restoredText = "";
      let ownerKey = "guest";
      try {
        const parsed = JSON.parse(raw) as { text?: unknown; ownerKey?: unknown };
        if (parsed && typeof parsed === "object" && typeof parsed.text === "string") {
          restoredText = parsed.text;
          ownerKey = typeof parsed.ownerKey === "string" ? parsed.ownerKey : "guest";
        } else {
          restoredText = raw;
        }
      } catch {
        restoredText = raw;
      }
      const currentOwner = userIdRef.current ?? "guest";
      if (
        restoredText &&
        (ownerKey === currentOwner || ownerKey === "guest") &&
        !draftTouchedByUserRef.current
      ) {
        setComposerDraftState((prev) => (prev ? prev : restoredText));
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    return () => {
      refreshAbortRef.current?.abort();
    };
  }, [refreshAll]);

  const toggleDevicePersistence = useCallback(async (enabled: boolean) => {
    await setDevicePersistenceEnabled(enabled);
    setDevicePersistenceState(enabled);
  }, []);

  const activeSpace = useMemo(() => {
    return (
      spaces.find((s) => s.id === activeSpaceId) ??
      spaces.find((s) => s.kind === "personal") ??
      GUEST_PERSONAL_SPACE
    );
  }, [spaces, activeSpaceId]);

  const createTasksFromProposals = useCallback(
    async (
      proposals: readonly TaskProposal[],
      rawCaptureText: string,
      targetSpaceId?: string
    ): Promise<TaskRecord[]> => {
      const chosenSpace =
        spaces.find((s) => s.id === targetSpaceId) ??
        spaces.find((s) => s.kind === "personal") ??
        activeSpace;

      if (authenticatedRef.current) {
        const res = await fetch("/api/v2/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            spaceId: chosenSpace.id,
            clientRequestId: makeLocalId("req"),
            rawCaptureText,
            items: proposals.map((p) => ({
              title: p.title,
              description: p.sourceExcerpt || p.title,
              sourceExcerpt: p.sourceExcerpt || p.title,
              mode: p.mode,
              skill: p.skill,
              requestedOutcome: p.outcome,
              dueDate: p.dueDate ?? null,
              dueReason: p.dueReason ?? null,
              timeZone: user?.timeZone ?? "Asia/Kolkata",
              outputLanguage: user?.outputLanguage ?? "en-IN",
              structuredHint: p.structuredHint,
            })),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(err?.error?.message ?? "Failed to create tasks.");
        }
        const data = (await res.json()) as { tasks: TaskRecord[] };
        await refreshAll();
        return data.tasks ?? [];
      }

      const nowIso = new Date().toISOString();
      const built = proposals.map((p) =>
        buildLocalTaskFromProposal(p, GUEST_PERSONAL_SPACE, "en-IN", nowIso)
      );
      const createdTasks = built.map((b) => b.task);
      await saveLocalTasksBatch(createdTasks);
      for (const item of built) {
        if (item.initialArtifact) {
          await saveLocalArtifact(item.initialArtifact);
        }
        await appendLocalEvent({
          id: makeLocalId("evt"),
          taskId: item.task.id,
          spaceId: GUEST_PERSONAL_SPACE.id,
          actorId: LOCAL_GUEST_ACTOR_ID,
          actorLabel: "You",
          eventType: proposals.length > 1 ? "split_created" : "task_captured",
          summary: `Created task "${item.task.title}".`,
          evidenceClass: "system",
          isPrivateSourceRedacted: false,
          createdAtIso: nowIso,
        });
      }
      await loadGuestState();
      return createdTasks;
    },
    [spaces, activeSpace, user, refreshAll, loadGuestState]
  );

  const getTaskDetail = useCallback(
    async (taskId: string): Promise<TaskDetailPayload | null> => {
      if (authenticatedRef.current) {
        const read = () => fetch(`/api/v2/tasks/${encodeURIComponent(taskId)}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        let res = await read().catch(() => null);
        if (!res || res.status >= 500) res = await read();
        if ([401, 403, 404].includes(res.status)) return null;
        if (!res.ok) throw new Error("Cannot load task.");
        const data = (await res.json()) as {
          task: TaskRecord;
          role?: "owner" | "editor" | "viewer";
          artifacts: TaskArtifact[];
          events: TaskEvent[];
          assignment?: TaskAssignment | null;
          assignments?: TaskAssignment[];
          reminders?: ReminderRecord[];
          canEdit?: boolean;
          space?: SpaceRecord | null;
        };
        const normalizedAssignments = Array.isArray(data.assignments)
          ? data.assignments
          : data.assignment
            ? [data.assignment]
            : [];
        return {
          task: data.task,
          artifacts: data.artifacts ?? [],
          events: data.events ?? [],
          assignments: normalizedAssignments,
          reminders: data.reminders ?? [],
          canEdit:
            typeof data.canEdit === "boolean"
              ? data.canEdit
              : data.role !== "viewer",
          space: data.space ?? null,
        };
      }

      const task = await getLocalTask(taskId);
      if (!task) return null;
      const [taskArtifacts, taskEvents, taskReminders] = await Promise.all([
        listLocalArtifacts(taskId),
        listLocalEvents(taskId),
        listLocalReminders(taskId),
      ]);
      return {
        task,
        artifacts: taskArtifacts,
        events: taskEvents,
        assignments: [],
        reminders: taskReminders,
        canEdit: true,
        space: GUEST_PERSONAL_SPACE,
      };
    },
    []
  );

  const updateTask = useCallback(
    async (taskId: string, patch: TaskPatchInput): Promise<TaskMutationOutcome> => {
      if (authenticatedRef.current) {
        const res = await fetch(`/api/v2/tasks/${encodeURIComponent(taskId)}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "If-Match": String(patch.expectedRevision),
          },
          body: JSON.stringify(patch),
        });
        const body = (await res.json().catch(() => null)) as
          | {
              task?: TaskRecord;
              artifacts?: TaskArtifact[];
              events?: TaskEvent[];
              error?: { code?: string; message?: string; currentTask?: TaskRecord };
            }
          | null;

        if (!res.ok || !body?.task) {
          return {
            ok: false,
            status: res.status,
            code: body?.error?.code ?? "UPDATE_FAILED",
            message: body?.error?.message ?? "Could not save task changes.",
            currentTask: body?.error?.currentTask,
          };
        }
        setTasks((prev) =>
          sortTasksForToday(prev.map((t) => (t.id === body.task!.id ? body.task! : t)))
        );
        if (body.artifacts) {
          setArtifacts((prev) => [
            ...body.artifacts!,
            ...prev.filter((a) => a.taskId !== taskId),
          ]);
        }
        return {
          ok: true,
          task: body.task,
          artifacts: body.artifacts,
          events: body.events,
        };
      }

      // Guest local repository update with exact revision check & invalidation
      const existing = await getLocalTask(taskId);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          code: "NOT_FOUND",
          message: "Task not found.",
        };
      }
      if (existing.revision !== patch.expectedRevision) {
        return {
          ok: false,
          status: 409,
          code: "REVISION_CONFLICT",
          message: `Task changed on another tab (expected v${patch.expectedRevision}, current v${existing.revision}).`,
          currentTask: existing,
        };
      }

      const nowIso = new Date().toISOString();
      let updated: TaskRecord = { ...existing };
      let taskArtifacts = await listLocalArtifacts(taskId);
      let invalidatedReview = false;

      if (patch.reopen) {
        updated = reopenTask(updated, nowIso);
        invalidatedReview = true;
      } else {
        const substantiveInputChanged =
          patch.title !== undefined ||
          patch.description !== undefined ||
          patch.dueDate !== undefined ||
          patch.outputLanguage !== undefined ||
          patch.quoteData !== undefined ||
          patch.studyData !== undefined ||
          patch.rehearsalData !== undefined ||
          patch.billData !== undefined ||
          patch.generalData !== undefined;

        if (substantiveInputChanged) {
          const mutated = mutateTaskInputs(
            updated,
            (draft) => {
              if (patch.title !== undefined) draft.title = patch.title;
              if (patch.description !== undefined) draft.description = patch.description;
              if (patch.mode !== undefined) draft.mode = patch.mode;
              if (patch.dueDate !== undefined) draft.dueDate = patch.dueDate;
              if (patch.dueReason !== undefined) draft.dueReason = patch.dueReason;
              if (patch.outputLanguage !== undefined) {
                draft.outputLanguage = patch.outputLanguage;
              }
              if (patch.nextActionLabel !== undefined) {
                draft.nextActionLabel = patch.nextActionLabel;
              }
              if (patch.quoteData !== undefined) draft.quoteData = patch.quoteData;
              if (patch.studyData !== undefined) draft.studyData = patch.studyData;
              if (patch.rehearsalData !== undefined) {
                draft.rehearsalData = patch.rehearsalData;
              }
              if (patch.billData !== undefined) draft.billData = patch.billData;
              if (patch.generalData !== undefined) draft.generalData = patch.generalData;
            },
            taskArtifacts,
            nowIso
          );
          updated = mutated.task;
          taskArtifacts = mutated.artifacts;
          if (mutated.reviewInvalidated || mutated.changed) {
            invalidatedReview = mutated.changed;
          }
        } else {
          updated = {
            ...updated,
            ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
            ...(patch.snoozedUntilDate !== undefined
              ? { snoozedUntilDate: patch.snoozedUntilDate }
              : {}),
            ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
            ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
            ...(patch.nextActionLabel !== undefined
              ? { nextActionLabel: patch.nextActionLabel }
              : {}),
            updatedAtIso: nowIso,
          };
        }

        if (patch.acceptCurrentRevision) {
          updated = {
            ...updated,
            approvedRevision: updated.revision,
            updatedAtIso: nowIso,
          };
          taskArtifacts = taskArtifacts.map((a) =>
            a.revision === updated.revision
              ? { ...a, reviewStatus: "accepted" as const }
              : a
          );
          for (const a of taskArtifacts) {
            await saveLocalArtifact(a);
          }
          await appendLocalEvent({
            id: makeLocalId("evt"),
            taskId,
            spaceId: updated.spaceId,
            actorId: LOCAL_GUEST_ACTOR_ID,
            actorLabel: "You",
            eventType: "artifact_accepted",
            summary: `Accepted draft revision v${updated.revision}.`,
            evidenceClass: "accepted_artifact",
            isPrivateSourceRedacted: false,
            createdAtIso: nowIso,
          });
        }

        if (patch.transitionTo && patch.transitionTo !== updated.state) {
          try {
            updated = transitionTask(updated, patch.transitionTo, {
              explicitOwnerAction: patch.explicitOwnerAction,
              completionBasis: patch.completionBasis,
              nowIso,
            });
          } catch (err) {
            return {
              ok: false,
              status: 400,
              code: "ILLEGAL_STATE_TRANSITION",
              message: err instanceof Error ? err.message : "State transition not allowed.",
            };
          }
        }
      }

      if (invalidatedReview) {
        taskArtifacts = markStaleArtifacts(taskArtifacts, taskId, updated.revision);
        for (const a of taskArtifacts) {
          await saveLocalArtifact(a);
        }
        await appendLocalEvent({
          id: makeLocalId("evt"),
          taskId,
          spaceId: updated.spaceId,
          actorId: LOCAL_GUEST_ACTOR_ID,
          actorLabel: "You",
          eventType: "review_invalidated",
          summary: `Updated task to v${updated.revision}; prior review requires re-confirmation.`,
          evidenceClass: "system",
          isPrivateSourceRedacted: false,
          createdAtIso: nowIso,
        });
      }

      await saveLocalTask(updated);
      const refreshedEvents = await listLocalEvents(taskId);
      await loadGuestState();
      return {
        ok: true,
        task: updated,
        artifacts: taskArtifacts,
        events: refreshedEvents,
      };
    },
    [loadGuestState]
  );

  const runTaskSkill = useCallback(
    async (taskId: string, input: RunSkillInput = {}): Promise<TaskMutationOutcome> => {
      if (authenticatedRef.current) {
        const res = await fetch(`/api/v2/tasks/${encodeURIComponent(taskId)}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const body = (await res.json().catch(() => null)) as
          | {
              task?: TaskRecord;
              artifacts?: TaskArtifact[];
              events?: TaskEvent[];
              error?: { code?: string; message?: string };
            }
          | null;
        if (!res.ok || !body?.task) {
          return {
            ok: false,
            status: res.status,
            code: body?.error?.code ?? "RUN_FAILED",
            message: body?.error?.message ?? "Skill run failed.",
          };
        }
        await refreshAll();
        return {
          ok: true,
          task: body.task,
          artifacts: body.artifacts,
          events: body.events,
        };
      }

      const existing = await getLocalTask(taskId);
      if (!existing) {
        return { ok: false, status: 404, code: "NOT_FOUND", message: "Task not found." };
      }
      const nowIso = new Date().toISOString();
      if (input.expectedRevision !== undefined && input.expectedRevision !== existing.revision) {
        return { ok: false, status: 409, code: "REVISION_CONFLICT", message: "This plan changed. Review the latest version.", currentTask: existing };
      }
      const existingArts = await listLocalArtifacts(taskId);
      const mutated = mutateTaskInputs(
        existing,
        (draft) => {
          if (input.mode) draft.mode = input.mode;
          if (input.quoteData) draft.quoteData = input.quoteData;
          if (input.studyData) draft.studyData = input.studyData;
          if (input.rehearsalData) draft.rehearsalData = input.rehearsalData;
          if (input.generalData) draft.generalData = input.generalData;
        },
        existingArts,
        nowIso
      );
      const updated: TaskRecord = mutated.task;

      let newArtifact: TaskArtifact | null = null;
      if (updated.skill === "quote" && updated.quoteData) {
        const { artifact, computation } = buildQuoteArtifact(updated, updated.quoteData, nowIso);
        newArtifact = artifact;
        updated.state =
          computation.validationErrors.length > 0 || !computation.isTaxSpecified
            ? "needs_input"
            : "review";
        updated.nextActionLabel =
          updated.quoteData.taxMode === "unspecified"
            ? "Confirm tax (0% or GST %) before finalizing quotation"
            : "Review quotation totals and accept draft";
      } else if (updated.studyData && (updated.skill === "study_start" || (updated.mode === "help_start" && updated.generalData && input.studyData))) {
        newArtifact = buildStudyMarkdownArtifact(updated, updated.studyData, nowIso);
        updated.state = "review";
      } else if (updated.skill === "rehearsal" && updated.rehearsalData) {
        newArtifact = buildRehearsalArtifact(updated, updated.rehearsalData, nowIso);
        updated.state = updated.rehearsalData.turns.length > 0 ? "review" : "needs_input";
      } else if (updated.skill === "bill_dispute" && input.billLetterMarkdown) {
        const md = input.billLetterMarkdown;
        newArtifact = {
          id: makeLocalId("art"),
          taskId: updated.id,
          revision: updated.revision,
          kind: "bill_letter",
          title: input.billEmailSubject || `${updated.title}: Dispute Draft`,
          contentMarkdown: md,
          emailSubject: input.billEmailSubject,
          emailBody: input.billEmailBody,
          contentDigest: computeContentDigest(md),
          language: updated.outputLanguage,
          validationPassed: true,
          validationNotes: ["Draft ready. Nothing has been sent."],
          reviewStatus: "pending",
          createdAtIso: nowIso,
        };
        updated.state = "review";
      } else if (updated.generalData) {
        updated.nextActionLabel = updated.generalData.steps.find(s => !s.done)?.text || "Review the result";
        newArtifact = buildGeneralArtifact(updated, updated.generalData, nowIso);
        updated.state = "review";
      }

      const prevArtifacts = markStaleArtifacts(mutated.artifacts, taskId, updated.revision);
      for (const old of prevArtifacts) {
        await saveLocalArtifact(old);
      }
      if (newArtifact) {
        await saveLocalArtifact(newArtifact);
      }
      await saveLocalTask(updated);
      await appendLocalEvent({
        id: makeLocalId("evt"),
        taskId: updated.id,
        spaceId: updated.spaceId,
        actorId: LOCAL_GUEST_ACTOR_ID,
        actorLabel: "You",
        eventType: "artifact_prepared",
        summary: `Prepared draft revision v${updated.revision}.`,
        evidenceClass: "system",
        isPrivateSourceRedacted: false,
        createdAtIso: nowIso,
      });

      const allArtifacts = await listLocalArtifacts(taskId);
      const allEvents = await listLocalEvents(taskId);
      await loadGuestState();
      return {
        ok: true,
        task: updated,
        artifacts: allArtifacts,
        events: allEvents,
      };
    },
    [refreshAll, loadGuestState]
  );

  const deleteTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      if (authenticatedRef.current) {
        const res = await fetch(`/api/v2/tasks/${encodeURIComponent(taskId)}`, {
          method: "DELETE",
        });
        if (!res.ok) return false;
        await refreshAll();
        return true;
      }
      await deleteLocalTask(taskId);
      await loadGuestState();
      return true;
    },
    [refreshAll, loadGuestState]
  );

  const deleteArtifact = useCallback(
    async (artifactId: string) => {
      if (!authenticatedRef.current) {
        await deleteLocalArtifact(artifactId);
        await loadGuestState();
      }
    },
    [loadGuestState]
  );

  const createReminder = useCallback(
    async (input: CreateReminderInput): Promise<ReminderRecord | null> => {
      if (authenticatedRef.current) {
        const res = await fetch("/api/v2/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taskId: input.taskId,
            scheduleKind: input.scheduleKind ?? "once",
            localDateIso: input.localDateIso,
            localTimeHm: input.localTimeHm ?? "09:00",
            timeZone: input.timeZone ?? user?.timeZone ?? "Asia/Kolkata",
            channel: input.channel ?? "in_app",
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { reminder?: ReminderRecord };
        await refreshAll();
        return data.reminder ?? null;
      }

      const nowIso = new Date().toISOString();
      const timeHm = input.localTimeHm ?? "09:00";
      const task = await getLocalTask(input.taskId);
      if (!task || task.archived || task.state === "completed" || task.state === "cancelled") return null;
      const duplicate = (await listLocalReminders(input.taskId)).find(rem =>
        rem.status !== "cancelled" && rem.localDateIso === input.localDateIso &&
        rem.localTimeHm === timeHm && rem.timeZone === (input.timeZone ?? "Asia/Kolkata") &&
        rem.scheduleKind === (input.scheduleKind ?? "once") && rem.channel === (input.channel ?? "in_app")
      );
      if (duplicate) return duplicate;
      const reminder: ReminderRecord = {
        id: makeLocalId("rem"),
        taskId: input.taskId,
        taskTitle: input.taskTitle,
        spaceId: LOCAL_PERSONAL_SPACE_ID,
        ownerId: LOCAL_GUEST_ACTOR_ID,
        scheduleKind: input.scheduleKind ?? "once",
        localDateIso: input.localDateIso,
        localTimeHm: timeHm,
        timeZone: input.timeZone ?? "Asia/Kolkata",
        channel: input.channel ?? "in_app",
        status: "scheduled",
        nextFireAtIso: reminderInstant(input.localDateIso, timeHm, input.timeZone || "Asia/Kolkata"),
        lastFiredAtIso: null,
        occurrenceKey: `${input.taskId}:${input.localDateIso}:${timeHm}`,
        createdAtIso: nowIso,
      };
      await saveLocalReminder(reminder);
      await appendLocalEvent({
        id: makeLocalId("evt"),
        taskId: input.taskId,
        spaceId: LOCAL_PERSONAL_SPACE_ID,
        actorId: LOCAL_GUEST_ACTOR_ID,
        actorLabel: "You",
        eventType: "reminder_scheduled",
        summary: `Scheduled follow-up check-in for ${input.localDateIso}.`,
        evidenceClass: "system",
        isPrivateSourceRedacted: false,
        createdAtIso: nowIso,
      });
      await loadGuestState();
      return reminder;
    },
    [user, refreshAll, loadGuestState]
  );

  const updateReminderStatus = useCallback(
    async (
      reminderId: string,
      status: ReminderRecord["status"]
    ): Promise<ReminderRecord | null> => {
      if (authenticatedRef.current) {
        const res = await fetch(`/api/v2/reminders/${encodeURIComponent(reminderId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { reminder?: ReminderRecord };
        await refreshAll();
        return data.reminder ?? null;
      }
      const existing = reminders.find((r) => r.id === reminderId);
      if (!existing) return null;
      const next: ReminderRecord = { ...existing, status };
      await saveLocalReminder(next);
      await loadGuestState();
      return next;
    },
    [reminders, refreshAll, loadGuestState]
  );

  const deleteReminder = useCallback(
    async (reminderId: string) => {
      if (authenticatedRef.current) {
        await fetch(`/api/v2/reminders/${encodeURIComponent(reminderId)}`, {
          method: "DELETE",
        });
        await refreshAll();
        return;
      }
      await deleteLocalReminder(reminderId);
      await loadGuestState();
    },
    [refreshAll, loadGuestState]
  );

  const importLegacyCases = useCallback(
    async (selectedIds?: string[]): Promise<LegacyImportResult> => {
      const result = await importLegacyCasesToTasks(
        selectedIds ? { selectedCaseIds: selectedIds } : undefined
      );
      if (authenticatedRef.current && result.importedTasks.length > 0) {
        const bundle = await exportGuestBundleForImport(
          result.importedTasks.map((t) => t.id)
        );
        await fetch("/api/v2/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "import_guest",
            tasks: bundle.tasks,
            artifacts: bundle.artifacts,
          }),
        });
      }
      await refreshAll();
      return result;
    },
    [refreshAll]
  );

  const signInOrRegister = useCallback(
    async (payload: {
      action: "signin" | "register";
      email: string;
      displayName?: string;
      password?: string;
      locale?: IndicLangCode;
      outputLanguage?: IndicLangCode;
      timeZone?: string;
    }) => {
      // Check for unsaved local guest tasks BEFORE switching to account so user can explicitly choose to import
      const guestBundle = await exportGuestBundleForImport();

      const res = await fetch("/api/v2/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as
        | {
            user?: UserProfile;
            error?: { message?: string };
          }
        | null;

      if (!res.ok || !body?.user) {
        return {
          ok: false,
          error: body?.error?.message ?? "Sign in failed.",
        };
      }

      if (guestBundle.tasks.length > 0) {
        setGuestImportCandidate(guestBundle);
      }

      await refreshAll();
      return { ok: true, user: body.user };
    },
    [refreshAll]
  );

  const signOut = useCallback(async () => {
    await fetch("/api/v2/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setGuestImportCandidate(null);
    draftTouchedByUserRef.current = false;
    setComposerDraftState("");
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(COMPOSER_DRAFT_KEY);
      } catch {
        // ignore
      }
    }
    await refreshAll();
  }, [refreshAll]);

  const importSelectedGuestTasks = useCallback(
    async (selectedTaskIds: string[]) => {
      if (selectedTaskIds.length === 0) {
        setGuestImportCandidate(null);
        return { ok: true, count: 0 };
      }
      const bundle = await exportGuestBundleForImport(selectedTaskIds);
      if (bundle.tasks.length === 0) {
        setGuestImportCandidate(null);
        return { ok: true, count: 0 };
      }
      const res = await fetch("/api/v2/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import_guest",
          tasks: bundle.tasks,
          artifacts: bundle.artifacts,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return {
          ok: false,
          count: 0,
          error: err?.error?.message ?? "Failed to import guest tasks.",
        };
      }
      setGuestImportCandidate(null);
      await refreshAll();
      return { ok: true, count: bundle.tasks.length };
    },
    [refreshAll]
  );

  const dismissGuestImport = useCallback(() => {
    setGuestImportCandidate(null);
  }, []);

  const clearGuestData = useCallback(async () => {
    await clearLocalV2Data();
    await loadGuestState();
  }, [loadGuestState]);

  const value: V2WorkspaceContextValue = {
    hydrated,
    loading,
    authenticated,
    user,
    spaces,
    activeSpaceId: activeSpace.id,
    activeSpace,
    setActiveSpaceId,
    composerDraft,
    setComposerDraft,
    pendingAttachment,
    setPendingAttachment,
    devicePersistence,
    toggleDevicePersistence,
    tasks,
    artifacts,
    reminders,
    events,
    capabilities,
    legacyPreview,
    guestImportCandidate,
    refreshAll,
    createTasksFromProposals,
    getTaskDetail,
    updateTask,
    runTaskSkill,
    deleteTask,
    deleteArtifact,
    createReminder,
    updateReminderStatus,
    deleteReminder,
    importLegacyCases,
    refreshLegacyPreview,
    signInOrRegister,
    signOut,
    importSelectedGuestTasks,
    dismissGuestImport,
    clearGuestData,
  };

  return (
    <V2WorkspaceContext.Provider value={value}>
      {children}
    </V2WorkspaceContext.Provider>
  );
}

export function useNiptaaraV2(): V2WorkspaceContextValue {
  const ctx = useContext(V2WorkspaceContext);
  if (!ctx) {
    throw new Error("useNiptaaraV2 must be used inside V2WorkspaceProvider.");
  }
  return ctx;
}
