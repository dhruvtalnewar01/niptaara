import type {
  ApprovalManifest,
  CompletionBasis,
  TaskArtifact,
  TaskRecord,
  TaskSkill,
  TaskState,
} from "@/types/task";

/**
 * PRD §05 12-state machine legal transitions.
 * Special guards:
 * - `captured -> completed` is allowed ONLY for `checklist` tasks via explicit owner action.
 * - `completed -> captured` and `cancelled -> captured` are allowed ONLY via `reopenTask`.
 */
export const LEGAL_TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  captured: ["planning", "cancelled"],
  planning: ["working", "needs_input", "failed", "cancelled"],
  working: ["needs_input", "review", "failed", "cancelled"],
  needs_input: ["planning", "cancelled"],
  review: ["planning", "action_pending", "waiting", "completed", "cancelled"],
  action_pending: ["performed", "uncertain", "failed"],
  uncertain: ["performed", "failed"],
  performed: ["waiting", "completed"],
  waiting: ["planning", "review", "completed", "cancelled"],
  failed: ["planning", "cancelled"],
  completed: ["captured"],
  cancelled: ["captured"],
};

export interface TransitionContext {
  skill?: TaskSkill;
  explicitOwnerAction?: boolean;
  viaReopen?: boolean;
  activeRevisionMatches?: boolean;
  hasFreshValidatedArtifact?: boolean;
  hasPersistentAttemptAndConsent?: boolean;
  completionBasis?: CompletionBasis | null;
}

export interface TransitionOptions {
  explicitOwnerAction?: boolean;
  completionBasis?: CompletionBasis | null;
  nextActionLabel?: string;
  activeRevisionMatches?: boolean;
  hasFreshValidatedArtifact?: boolean;
  hasPersistentAttemptAndConsent?: boolean;
  nowIso?: string;
}

export class TaskStateError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TaskStateError";
    this.code = code;
  }
}

export class ApprovalValidationError extends Error {
  readonly code:
    | "APPROVAL_INVALID_INPUT"
    | "APPROVAL_ALREADY_CONSUMED"
    | "APPROVAL_ACTOR_MISMATCH"
    | "APPROVAL_STALE_REVISION"
    | "APPROVAL_DIGEST_MISMATCH"
    | "APPROVAL_EXPIRED";

  constructor(
    code:
      | "APPROVAL_INVALID_INPUT"
      | "APPROVAL_ALREADY_CONSUMED"
      | "APPROVAL_ACTOR_MISMATCH"
      | "APPROVAL_STALE_REVISION"
      | "APPROVAL_DIGEST_MISMATCH"
      | "APPROVAL_EXPIRED",
    message: string
  ) {
    super(message);
    this.name = "ApprovalValidationError";
    this.code = code;
  }
}

export function canTransitionTaskState(
  from: TaskState,
  to: TaskState,
  context: TransitionContext = {}
): boolean {
  if (from === to) {
    return false;
  }

  // Checklist fast-path: captured -> completed on explicit owner action
  if (from === "captured" && to === "completed") {
    return context.skill === "checklist" && context.explicitOwnerAction === true;
  }

  // Reopen guard: completed/cancelled -> captured ONLY via reopenTask
  if ((from === "completed" || from === "cancelled") && to === "captured") {
    return context.viaReopen === true;
  }

  const permitted = LEGAL_TRANSITIONS[from];
  if (!permitted.includes(to)) {
    return false;
  }

  if (from === "working" && to === "review" && context.activeRevisionMatches === false) {
    return false;
  }

  if (to === "review" && context.hasFreshValidatedArtifact === false) {
    return false;
  }

  if (
    from === "review" &&
    to === "action_pending" &&
    context.hasPersistentAttemptAndConsent === false
  ) {
    return false;
  }

  if (to === "completed" && context.completionBasis === null) {
    return false;
  }

  return true;
}

export function defaultNextActionForState(state: TaskState, skill: TaskSkill): string {
  switch (state) {
    case "captured":
      return skill === "checklist" ? "Mark done when finished" : "Prepare first draft";
    case "planning":
      return "Preparing plan";
    case "working":
      return "Preparing draft";
    case "needs_input":
      return "Answer one question to continue";
    case "review":
      return "Review and confirm draft";
    case "action_pending":
      return "Confirm handoff status";
    case "uncertain":
      return "Verify whether handoff went through";
    case "performed":
      return "Record confirmation or next follow-up";
    case "waiting":
      return "Waiting for reply";
    case "failed":
      return "Retry safe step";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
  }
}

export function transitionTask(
  task: TaskRecord,
  to: TaskState,
  options: TransitionOptions = {}
): TaskRecord {
  const nowIso = options.nowIso ?? new Date().toISOString();
  if (to === "completed" && task.skill === "quote" &&
      (task.approvedRevision !== task.revision || !task.quoteData || task.quoteData.taxMode === "unspecified")) {
    throw new TaskStateError("APPROVAL_REQUIRED", "Approve this version before marking it sent.");
  }
  const effectiveBasis: CompletionBasis | undefined =
    to === "completed"
      ? (options.completionBasis ??
          task.completionBasis ??
          (task.skill === "checklist" && options.explicitOwnerAction
            ? "user_confirmed"
            : undefined))
      : undefined;

  if (to === "completed" && !effectiveBasis) {
    throw new TaskStateError(
      "MISSING_COMPLETION_BASIS",
      `Cannot complete task ${task.id} without an explicit completionBasis.`
    );
  }

  const allowed = canTransitionTaskState(task.state, to, {
    skill: task.skill,
    explicitOwnerAction: options.explicitOwnerAction,
    viaReopen: false,
    activeRevisionMatches: options.activeRevisionMatches,
    hasFreshValidatedArtifact: options.hasFreshValidatedArtifact,
    hasPersistentAttemptAndConsent: options.hasPersistentAttemptAndConsent,
    completionBasis: effectiveBasis,
  });

  if (!allowed) {
    if ((task.state === "completed" || task.state === "cancelled") && to === "captured") {
      throw new TaskStateError(
        "REOPEN_REQUIRED",
        `Use reopenTask() to move a ${task.state} task back to captured with a new revision.`
      );
    }
    throw new TaskStateError(
      "ILLEGAL_STATE_TRANSITION",
      `Illegal task state transition from '${task.state}' to '${to}' for skill '${task.skill}'.`
    );
  }

  return {
    ...task,
    state: to,
    completionBasis: to === "completed" ? (effectiveBasis ?? null) : task.completionBasis,
    nextActionLabel: options.nextActionLabel ?? defaultNextActionForState(to, task.skill),
    updatedAtIso: nowIso,
  };
}

export function reopenTask(
  task: TaskRecord,
  nowIso: string = new Date().toISOString()
): TaskRecord {
  if (task.state !== "completed" && task.state !== "cancelled") {
    throw new TaskStateError(
      "ILLEGAL_REOPEN",
      `Cannot reopen task from '${task.state}'; only 'completed' or 'cancelled' tasks can be reopened.`
    );
  }

  const allowed = canTransitionTaskState(task.state, "captured", {
    skill: task.skill,
    viaReopen: true,
  });
  if (!allowed) {
    throw new TaskStateError(
      "ILLEGAL_STATE_TRANSITION",
      `Reopen transition rejected from '${task.state}'.`
    );
  }

  return {
    ...task,
    state: "captured",
    revision: task.revision + 1,
    approvedRevision: null,
    completionBasis: null,
    nextActionLabel: defaultNextActionForState("captured", task.skill),
    updatedAtIso: nowIso,
  };
}

function stripTimerMetadata(
  studyData: TaskRecord["studyData"]
): Record<string, unknown> | null {
  if (!studyData) return null;
  const { timerElapsedMs: _e, timerStartedAtMs: _s, ...contentOnly } = studyData;
  void _e;
  void _s;
  return contentOnly;
}

function serializeTaskInputsForChangeCheck(task: TaskRecord): string {
  return JSON.stringify({
    title: task.title,
    description: task.description,
    mode: task.mode,
    skill: task.skill,
    requestedOutcome: task.requestedOutcome,
    dueDate: task.dueDate,
    dueReason: task.dueReason,
    outputLanguage: task.outputLanguage,
    quoteData: task.quoteData ?? null,
    studyData: stripTimerMetadata(task.studyData),
    rehearsalData: task.rehearsalData ?? null,
    billData: task.billData ?? null,
    generalData: task.generalData ?? null,
  });
}

export function markStaleArtifacts(
  artifacts: readonly TaskArtifact[],
  taskId: string,
  currentRevision: number
): TaskArtifact[] {
  return artifacts.map((artifact) => {
    if (
      artifact.taskId === taskId &&
      artifact.revision < currentRevision &&
      artifact.reviewStatus !== "rejected" &&
      artifact.reviewStatus !== "stale"
    ) {
      return {
        ...artifact,
        reviewStatus: "stale",
      };
    }
    return artifact;
  });
}

export interface MutateTaskInputsResult {
  task: TaskRecord;
  artifacts: TaskArtifact[];
  changed: boolean;
  reviewInvalidated: boolean;
}

/**
 * Applies an input mutation to a task:
 * - Increments `task.revision` if content/inputs changed
 * - Invalidates `task.approvedRevision = null`
 * - Moves `review -> planning` when content changed
 * - Marks existing artifacts for older revisions `stale`
 */
export function mutateTaskInputs(
  task: TaskRecord,
  mutator: (draft: TaskRecord) => TaskRecord | void,
  existingArtifacts: readonly TaskArtifact[] = [],
  nowIso: string = new Date().toISOString()
): MutateTaskInputsResult {
  const beforeFingerprint = serializeTaskInputsForChangeCheck(task);
  const draft = structuredClone(task);
  const returned = mutator(draft);
  const mutated = returned ?? draft;
  const afterFingerprint = serializeTaskInputsForChangeCheck(mutated);

  if (beforeFingerprint === afterFingerprint) {
    return {
      task: mutated,
      artifacts: [...existingArtifacts],
      changed: false,
      reviewInvalidated: false,
    };
  }

  const nextRevision = task.revision + 1;
  const wasReviewedOrInReview = task.approvedRevision !== null || mutated.state === "review";
  const nextState: TaskState = mutated.state === "review" ? "planning" : mutated.state;

  const updatedTask: TaskRecord = {
    ...mutated,
    revision: nextRevision,
    approvedRevision: null,
    state: nextState,
    nextActionLabel:
      mutated.state === "review"
        ? defaultNextActionForState("planning", mutated.skill)
        : mutated.nextActionLabel,
    updatedAtIso: nowIso,
  };

  const updatedArtifacts = markStaleArtifacts(existingArtifacts, task.id, nextRevision);

  return {
    task: updatedTask,
    artifacts: updatedArtifacts,
    changed: true,
    reviewInvalidated: wasReviewedOrInReview,
  };
}

export const DEFAULT_APPROVAL_TTL_MS = 10 * 60 * 1000;

export interface CreateApprovalManifestInput {
  id?: string;
  taskId: string;
  taskRevision: number;
  artifactId: string;
  contentDigest: string;
  actionKind: ApprovalManifest["actionKind"];
  destination: string;
  audienceLabel: string;
  actorId: string;
  nowMs?: number;
  ttlMs?: number;
}

function generateManifestId(): string {
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `appr_${globalThis.crypto.randomUUID()}`;
  }
  return `appr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createApprovalManifest(input: CreateApprovalManifestInput): ApprovalManifest {
  if (
    !input.taskId.trim() ||
    !input.artifactId.trim() ||
    !input.contentDigest.trim() ||
    !input.destination.trim() ||
    !input.audienceLabel.trim() ||
    !input.actorId.trim() ||
    !Number.isSafeInteger(input.taskRevision) ||
    input.taskRevision < 1
  ) {
    throw new ApprovalValidationError(
      "APPROVAL_INVALID_INPUT",
      "Approval manifest requires taskId, valid taskRevision, artifactId, contentDigest, destination, audienceLabel, and actorId."
    );
  }

  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? DEFAULT_APPROVAL_TTL_MS;
  if (!Number.isFinite(nowMs) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new ApprovalValidationError(
      "APPROVAL_INVALID_INPUT",
      "Approval manifest requires positive finite timestamp and TTL."
    );
  }

  return {
    id: input.id?.trim() || generateManifestId(),
    taskId: input.taskId.trim(),
    taskRevision: input.taskRevision,
    artifactId: input.artifactId.trim(),
    contentDigest: input.contentDigest.trim(),
    actionKind: input.actionKind,
    destination: input.destination.trim(),
    audienceLabel: input.audienceLabel.trim(),
    actorId: input.actorId.trim(),
    createdAtIso: new Date(nowMs).toISOString(),
    expiresAtIso: new Date(nowMs + ttlMs).toISOString(),
    consumedAtIso: null,
  };
}

export function consumeApprovalManifest(
  manifest: ApprovalManifest,
  currentTaskRevision: number,
  currentDigest: string,
  actorId: string,
  nowMs: number = Date.now()
): ApprovalManifest {
  if (manifest.consumedAtIso !== null) {
    throw new ApprovalValidationError(
      "APPROVAL_ALREADY_CONSUMED",
      `Approval manifest ${manifest.id} has already been used.`
    );
  }

  if (!actorId.trim() || manifest.actorId !== actorId.trim()) {
    throw new ApprovalValidationError(
      "APPROVAL_ACTOR_MISMATCH",
      "Approval manifest belongs to a different user."
    );
  }

  if (manifest.taskRevision !== currentTaskRevision) {
    throw new ApprovalValidationError(
      "APPROVAL_STALE_REVISION",
      `Approval manifest revision ${manifest.taskRevision} does not match active task revision ${currentTaskRevision}.`
    );
  }

  if (manifest.contentDigest !== currentDigest) {
    throw new ApprovalValidationError(
      "APPROVAL_DIGEST_MISMATCH",
      "Artifact content changed after approval was granted."
    );
  }

  const expiresAtMs = Date.parse(manifest.expiresAtIso);
  if (!Number.isFinite(expiresAtMs) || nowMs > expiresAtMs) {
    throw new ApprovalValidationError(
      "APPROVAL_EXPIRED",
      "Approval manifest has expired (10-minute approval window elapsed)."
    );
  }

  return {
    ...manifest,
    consumedAtIso: new Date(nowMs).toISOString(),
  };
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Deterministic FIPS 180-4 SHA-256 hex digest over UTF-8 bytes.
 * Runs identically in Node.js and browser environments without `node:crypto` client bundle issues.
 */
export function computeContentDigest(content: string): string {
  const bytes = new TextEncoder().encode(content);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;

  const paddedLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}
