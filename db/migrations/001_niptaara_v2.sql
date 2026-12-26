-- Niptaara 2.0 · Resolution 05 · Managed Postgres / Supabase Schema Migration
-- Enforces PRD §05 storage contract: opaque IDs, UTC timestamps, date-only deadlines
-- paired with IANA time zones, optimistic integer revisions, and strict RBAC constraints.

BEGIN;

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en-IN',
  output_language TEXT NOT NULL DEFAULT 'en-IN',
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  quiet_hours_start TEXT,
  quiet_hours_end TEXT,
  audio_auto_play BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('personal', 'family', 'study', 'work')),
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Each user has at most one personal space
CREATE UNIQUE INDEX IF NOT EXISTS idx_spaces_unique_personal_owner
  ON spaces (owner_id)
  WHERE kind = 'personal';

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (space_id, user_id)
);

-- Exactly one owner membership per space
CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships_single_owner_per_space
  ON memberships (space_id)
  WHERE role = 'owner';

CREATE INDEX IF NOT EXISTS idx_memberships_user
  ON memberships (user_id, space_id);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  token_digest TEXT NOT NULL UNIQUE,
  intended_email TEXT NOT NULL,
  intended_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  inviter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  task_assignment_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invitations_space_email
  ON invitations (space_id, lower(intended_email));

CREATE TABLE IF NOT EXISTS captures (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  raw_text TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en-IN',
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  retention_mode TEXT NOT NULL CHECK (retention_mode IN ('ephemeral', 'device', 'account')),
  object_key TEXT,
  source_kind TEXT NOT NULL DEFAULT 'text' CHECK (source_kind IN ('text', 'voice', 'document')),
  extracted_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_captures_owner_created
  ON captures (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  space_kind TEXT NOT NULL CHECK (space_kind IN ('personal', 'family', 'study', 'work')),
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  owner_label TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL CHECK (mode IN ('do_for_me', 'do_with_me', 'help_start')),
  skill TEXT NOT NULL CHECK (skill IN ('quote', 'study_start', 'bill_dispute', 'rehearsal', 'general', 'checklist')),
  requested_outcome TEXT NOT NULL CHECK (
    requested_outcome IN (
      'accepted_artifact',
      'external_handoff',
      'practice_summary',
      'started_progress',
      'delegated_completion',
      'simple_done'
    )
  ),
  state TEXT NOT NULL CHECK (
    state IN (
      'captured',
      'planning',
      'working',
      'needs_input',
      'review',
      'action_pending',
      'uncertain',
      'performed',
      'waiting',
      'failed',
      'completed',
      'cancelled'
    )
  ),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  approved_revision INTEGER,
  completion_basis TEXT CHECK (
    completion_basis IS NULL OR completion_basis IN (
      'accepted_artifact',
      'user_confirmed',
      'provider_receipt',
      'recipient_confirmed'
    )
  ),
  -- Store date-only deadlines as DATE + IANA time_zone, never midnight UTC
  due_date DATE,
  due_reason TEXT,
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  snoozed_until_date DATE,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  output_language TEXT NOT NULL DEFAULT 'en-IN',
  next_action_label TEXT NOT NULL DEFAULT '',
  parent_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  source_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  is_legacy_imported BOOLEAN NOT NULL DEFAULT FALSE,
  skill_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_space_state_due
  ON tasks (space_id, state, due_date);

CREATE INDEX IF NOT EXISTS idx_tasks_creator_updated
  ON tasks (creator_id, updated_at DESC);

-- Private origin mapping readable strictly by source_owner_id (never exposed on shared tasks)
CREATE TABLE IF NOT EXISTS task_sources (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  capture_id TEXT REFERENCES captures(id) ON DELETE SET NULL,
  source_owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_span_start INTEGER NOT NULL CHECK (source_span_start >= 0),
  source_span_end INTEGER NOT NULL CHECK (source_span_end >= source_span_start),
  source_excerpt TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id)
);

CREATE INDEX IF NOT EXISTS idx_task_sources_owner
  ON task_sources (source_owner_id, task_id);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  source_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  requester_name TEXT NOT NULL,
  assignee_email TEXT NOT NULL,
  assignee_user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  assignee_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'pending',
      'accepted',
      'declined',
      'counter_proposed',
      'review_requested',
      'confirmed',
      'cancelled'
    )
  ),
  proposed_due_date DATE,
  counter_due_date DATE,
  counter_note TEXT,
  shared_fields TEXT[] NOT NULL DEFAULT ARRAY['title']::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one active accepted assignee per task in Release R
CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_single_accepted_per_task
  ON assignments (task_id)
  WHERE status = 'accepted';

CREATE INDEX IF NOT EXISTS idx_assignments_space_assignee
  ON assignments (space_id, assignee_user_id, status);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  kind TEXT NOT NULL CHECK (
    kind IN (
      'quote_document',
      'study_outline',
      'bill_letter',
      'rehearsal_script',
      'general_draft',
      'dubbed_media'
    )
  ),
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  content_html TEXT,
  email_subject TEXT,
  email_body TEXT,
  object_key TEXT,
  content_digest TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en-IN',
  computed_total_paise BIGINT,
  validation_passed BOOLEAN NOT NULL DEFAULT FALSE,
  validation_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    review_status IN ('pending', 'accepted', 'stale', 'rejected')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_artifacts_task_revision
  ON artifacts (task_id, revision DESC);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  reviewer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected', 'stale')),
  review_reason TEXT,
  source_matches JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reviews_task_revision
  ON reviews (task_id, revision DESC);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  task_revision INTEGER NOT NULL CHECK (task_revision >= 1),
  artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  action_kind TEXT NOT NULL CHECK (
    action_kind IN ('mailto_handoff', 'download_final', 'share_task', 'schedule_cowork')
  ),
  content_digest TEXT NOT NULL,
  destination TEXT NOT NULL,
  audience_label TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, task_id, task_revision, action_kind, destination)
);

CREATE TABLE IF NOT EXISTS action_attempts (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES approvals(id) ON DELETE RESTRICT,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'performed', 'uncertain', 'failed')),
  provider_receipt_ref TEXT,
  safe_error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  capability TEXT NOT NULL,
  input_revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (
    status IN ('queued', 'running', 'completed', 'partial_failure', 'failed', 'cancelled', 'dead_letter')
  ),
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_expires_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  estimated_units INTEGER NOT NULL DEFAULT 0,
  actual_units INTEGER NOT NULL DEFAULT 0,
  external_ref TEXT,
  output_ref JSONB,
  safe_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jobs_status_next_run
  ON jobs (status, next_run_at);

CREATE INDEX IF NOT EXISTS idx_jobs_owner
  ON jobs (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  task_title TEXT NOT NULL,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  schedule_kind TEXT NOT NULL CHECK (schedule_kind IN ('once', 'weekly')),
  local_date DATE NOT NULL,
  local_time_hm TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'local_ics', 'cowork_draft')),
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'due', 'paused', 'completed', 'cancelled')),
  next_fire_at TIMESTAMPTZ NOT NULL,
  last_fired_at TIMESTAMPTZ,
  occurrence_key TEXT NOT NULL,
  external_job_id TEXT,
  last_draft_preview TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, occurrence_key)
);

CREATE INDEX IF NOT EXISTS idx_reminders_status_next_fire
  ON reminders (status, next_fire_at);

CREATE INDEX IF NOT EXISTS idx_reminders_owner
  ON reminders (owner_id, status);

-- Append-only redacted activity log (never stores raw prompts, transcripts, or audio)
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_class TEXT NOT NULL CHECK (
    evidence_class IN (
      'system',
      'accepted_artifact',
      'user_confirmed',
      'provider_receipt',
      'recipient_confirmed'
    )
  ),
  is_private_source_redacted BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_task_time
  ON events (task_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_space_time
  ON events (space_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  usage_day DATE NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  estimated_units INTEGER NOT NULL DEFAULT 0,
  settled_units INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'settled', 'released', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_principal_day
  ON usage (principal_id, usage_day, capability);

COMMIT;
