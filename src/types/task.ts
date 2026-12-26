import type {
  AuditResult,
  DiscrepancyFlag,
  ExecutionPacket,
  ExtractedDoc,
  IndicLangCode,
  RoutingVerdict,
  StatutoryRuleMatch,
} from "@/types/case";

export type OperatingMode = "do_for_me" | "do_with_me" | "help_start";

export type TaskSkill =
  | "quote"
  | "study_start"
  | "bill_dispute"
  | "rehearsal"
  | "general"
  | "checklist";

export type TaskState =
  | "captured"
  | "planning"
  | "working"
  | "needs_input"
  | "review"
  | "action_pending"
  | "uncertain"
  | "performed"
  | "waiting"
  | "failed"
  | "completed"
  | "cancelled";

export type CompletionBasis =
  | "accepted_artifact"
  | "user_confirmed"
  | "provider_receipt"
  | "recipient_confirmed";

export type RequestedOutcome =
  | "accepted_artifact"
  | "external_handoff"
  | "practice_summary"
  | "started_progress"
  | "delegated_completion"
  | "simple_done";

export type SpaceKind = "personal" | "family" | "study" | "work";
export type SpaceRole = "owner" | "editor" | "viewer";

export interface UserProfile {
  id: string;
  displayName: string;
  email: string;
  locale: IndicLangCode;
  outputLanguage: IndicLangCode;
  timeZone: string;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  audioAutoPlay: boolean;
  createdAtIso: string;
}

export interface SpaceRecord {
  id: string;
  kind: SpaceKind;
  name: string;
  ownerId: string;
  createdAtIso: string;
}

export interface SpaceMembership {
  id: string;
  spaceId: string;
  userId: string;
  displayName: string;
  email: string;
  role: SpaceRole;
  joinedAtIso: string;
}

export interface SpaceInvitation {
  id: string;
  spaceId: string;
  spaceName: string;
  spaceKind: SpaceKind;
  token: string;
  intendedEmail: string;
  intendedName: string;
  role: SpaceRole;
  inviterId: string;
  inviterName: string;
  expiresAtIso: string;
  consumedAtIso: string | null;
  revokedAtIso: string | null;
  taskAssignmentId?: string | null;
  createdAtIso: string;
}

export type AssignmentStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "counter_proposed"
  | "review_requested"
  | "confirmed"
  | "cancelled";

export interface TaskAssignment {
  id: string;
  taskId: string;
  sourceTaskId: string | null;
  spaceId: string;
  requesterId: string;
  requesterName: string;
  assigneeEmail: string;
  assigneeUserId: string | null;
  assigneeName: string;
  status: AssignmentStatus;
  proposedDueDate: string | null;
  counterDueDate: string | null;
  counterNote: string | null;
  sharedFields: string[];
  updatedAtIso: string;
}

export interface CaptureRecord {
  id: string;
  ownerId: string;
  rawText: string;
  locale: IndicLangCode;
  timeZone: string;
  retentionMode: "ephemeral" | "device" | "account";
  createdAtIso: string;
}

export interface TaskProposal {
  id: string;
  title: string;
  mode: OperatingMode;
  skill: TaskSkill;
  outcome: RequestedOutcome;
  dueDate: string | null;
  dueReason: string | null;
  /** Unicode code-point offsets [start, end] within source text */
  sourceSpan: [number, number];
  sourceExcerpt: string;
  missingFields: string[];
  nextQuestion: string | null;
  duplicateOfTitle?: string | null;
  selected?: boolean;
  structuredHint?: Record<string, unknown>;
}

export interface InterpretCaptureResult {
  source: string;
  referenceDateIso: string;
  timeZone: string;
  proposals: TaskProposal[];
  overflowRemainderText: string | null;
  ambiguousDateQuestion: string | null;
  usedProvider: "sarvam-105b" | "deterministic_local";
  requestId: string;
}

export interface QuoteLineItem {
  id: string;
  description: string;
  quantity: number;
  unitRatePaise: number;
  unitLabel?: string;
}

export interface QuoteInputData {
  clientName: string;
  clientEmail?: string;
  currency: "INR";
  items: QuoteLineItem[];
  orderDiscountPaise: number;
  discountMode?: "fixed_order" | "percent" | "per_unit";
  discountValue?: number | null;
  taxMode: "unspecified" | "confirmed_zero" | "gst_percent";
  gstPercent?: number | null;
  notes?: string;
  validUntilDate?: string | null;
}

export interface QuoteComputation {
  subtotalPaise: number;
  discountPaise: number;
  netBeforeTaxPaise: number;
  taxPaise: number | null;
  grandTotalPaise: number;
  isTaxSpecified: boolean;
  canFinalizeAsZeroTax: boolean;
  validationErrors: string[];
}

export interface StudyOutlineItem {
  id: string;
  heading: string;
  prompt: string;
  needsVerification?: boolean;
}

export interface StudyStartData {
  topic: string;
  format: "slides" | "essay" | "notes";
  targetCount: number;
  firstTinyAction: string;
  outlineItems: StudyOutlineItem[];
  learnerNotes: string;
  timerDurationSec: number;
  timerElapsedMs: number;
  timerStartedAtMs: number | null;
  firstStepConfirmed: boolean;
}

export interface RehearsalTurn {
  turnNumber: number;
  prompt: string;
  userResponse: string;
  responseMedium: "voice" | "text";
  specificImprovement: string;
  timestampIso: string;
}

export interface RehearsalData {
  scenario: "interview" | "customer_call" | "difficult_call";
  goal: string;
  practiceLanguage: IndicLangCode;
  maxTurns: number;
  turns: RehearsalTurn[];
  savedOpeningLine: string;
  keyImprovement: string;
  nextStep: string;
}

export interface BillReplyRecord {
  rawReplyText: string;
  ticketRef: string | null;
  promisedDateIso: string | null;
  quotedEvidence: string;
  confirmedByUser: boolean;
  recordedAtIso: string;
}

export interface BillSkillData {
  extractedDoc: ExtractedDoc | null;
  sourceFileName: string;
  userClaimText: string;
  userClarifications: Record<string, string>;
  discrepancyFlags: DiscrepancyFlag[];
  matchedRules: StatutoryRuleMatch[];
  verdict: RoutingVerdict | null;
  executionPacket: ExecutionPacket | null;
  auditResult: AuditResult | null;
  replyRecord: BillReplyRecord | null;
  resolutionState:
    | "prepared"
    | "filed_user_reported"
    | "waiting_reply"
    | "reply_received"
    | "resolved";
  followUpDateIso: string | null;
  suspectFraud: boolean;
  legacyCaseId?: string | null;
}

export interface GeneralSkillData {
  subKind: "general" | "appointment" | "job_application" | "meeting_agenda";
  desiredOutcome: string;
  mainObstacle: string;
  backgroundNotes: string;
  steps: Array<{ id: string; text: string; done: boolean }>;
  availabilityQuestion?: string;
}

export interface ContentStudioDubJob {
  jobId: string;
  taskId: string;
  sourceLanguage: IndicLangCode;
  targetLanguage: IndicLangCode;
  clipDurationSec: number;
  status:
    | "draft_captions"
    | "queued"
    | "processing"
    | "completed"
    | "partial_failure"
    | "failed"
    | "blocked";
  captionsSrt: string;
  downloadAudioUrl?: string | null;
  downloadVideoUrl?: string | null;
  errorMessage?: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export type ArtifactKind =
  | "quote_document"
  | "study_outline"
  | "bill_letter"
  | "rehearsal_script"
  | "general_draft"
  | "dubbed_media";

export interface TaskArtifact {
  id: string;
  taskId: string;
  revision: number;
  kind: ArtifactKind;
  title: string;
  contentMarkdown: string;
  contentHtml?: string;
  emailSubject?: string;
  emailBody?: string;
  contentDigest: string;
  language: IndicLangCode;
  computedTotalPaise?: number | null;
  validationPassed: boolean;
  validationNotes: string[];
  reviewStatus: "pending" | "accepted" | "stale" | "rejected";
  createdAtIso: string;
}

export interface ApprovalManifest {
  id: string;
  taskId: string;
  taskRevision: number;
  artifactId: string;
  contentDigest: string;
  actionKind:
    | "mailto_handoff"
    | "download_final"
    | "share_task"
    | "schedule_cowork";
  destination: string;
  audienceLabel: string;
  actorId: string;
  createdAtIso: string;
  expiresAtIso: string;
  consumedAtIso: string | null;
}

export interface ReminderRecord {
  id: string;
  taskId: string;
  taskTitle: string;
  spaceId: string;
  ownerId: string;
  scheduleKind: "once" | "weekly";
  localDateIso: string;
  localTimeHm: string;
  timeZone: string;
  channel: "in_app" | "local_ics" | "cowork_draft";
  status: "scheduled" | "due" | "paused" | "completed" | "cancelled";
  nextFireAtIso: string;
  lastFiredAtIso: string | null;
  occurrenceKey: string;
  externalJobId?: string | null;
  lastDraftPreview?: string | null;
  createdAtIso: string;
}

export type TaskEventType =
  | "task_captured"
  | "split_created"
  | "mode_changed"
  | "artifact_prepared"
  | "artifact_accepted"
  | "review_invalidated"
  | "approval_granted"
  | "handoff_opened"
  | "filing_confirmed"
  | "reply_recorded"
  | "task_shared"
  | "assignment_responded"
  | "reminder_scheduled"
  | "task_snoozed"
  | "task_archived"
  | "task_completed"
  | "task_reopened"
  | "task_failed"
  | "legacy_imported";

export interface TaskEvent {
  id: string;
  taskId: string;
  spaceId: string;
  actorId: string;
  actorLabel: string;
  eventType: TaskEventType;
  summary: string;
  evidenceClass:
    | "system"
    | "accepted_artifact"
    | "user_confirmed"
    | "provider_receipt"
    | "recipient_confirmed";
  isPrivateSourceRedacted: boolean;
  createdAtIso: string;
}

export interface TaskRecord {
  id: string;
  spaceId: string;
  spaceKind: SpaceKind;
  creatorId: string;
  ownerLabel: string;
  title: string;
  description: string;
  sourceExcerpt: string;
  captureId: string | null;
  mode: OperatingMode;
  skill: TaskSkill;
  requestedOutcome: RequestedOutcome;
  state: TaskState;
  revision: number;
  approvedRevision: number | null;
  completionBasis: CompletionBasis | null;
  dueDate: string | null;
  dueReason: string | null;
  timeZone: string;
  snoozedUntilDate: string | null;
  archived: boolean;
  pinned: boolean;
  outputLanguage: IndicLangCode;
  nextActionLabel: string;
  parentTaskId: string | null;
  sourceTaskId: string | null;
  isLegacyImported: boolean;
  quoteData?: QuoteInputData | null;
  studyData?: StudyStartData | null;
  rehearsalData?: RehearsalData | null;
  billData?: BillSkillData | null;
  generalData?: GeneralSkillData | null;
  dubJobs?: ContentStudioDubJob[];
  assignmentId?: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export type SarvamIntegrationId =
  | "S01"
  | "S02"
  | "S03"
  | "S04"
  | "S05"
  | "S06"
  | "S07"
  | "S08"
  | "S09"
  | "S10"
  | "S11";

export interface SarvamIntegrationEntry {
  id: SarvamIntegrationId;
  name: string;
  modelOrEndpoint: string;
  status: "live_verified" | "capability_gated" | "disabled" | "blocked";
  lastVerifiedIso: string | null;
  codePath: string;
  userAction: string;
  fallbackLabel: string;
  notes: string;
}

export interface HostedVoiceAgentPublicConfig {
  enabled: boolean;
  brokerBaseUrl: string;
  orgId: string;
  workspaceId: string;
  appId: string;
  version: number;
}

export interface CapabilitiesPayload {
  authenticated: boolean;
  user: UserProfile | null;
  supportedModes: OperatingMode[];
  supportedLanguages: IndicLangCode[];
  maxUploadBytes: number;
  paidLiveEnabled: boolean;
  cloudSpacesEnabled: boolean;
  voiceAgentRelayEnabled: boolean;
  hostedVoiceAgentConfig?: HostedVoiceAgentPublicConfig | null;
  contentStudioDubbingEnabled: boolean;
  coworkScheduleEnabled: boolean;
  managedFollowUpEnabled?: boolean;
  schedulesEnabled?: boolean;
  integrations: SarvamIntegrationEntry[];
}
