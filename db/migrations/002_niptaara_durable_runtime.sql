-- Niptaara Day 3 · Additive Durable Runtime Schema Migration
-- Preserves all tables from 001_niptaara_v2.sql and adds:
-- 1. schema_migrations ledger for idempotent repeated execution
-- 2. password_salt / password_hash on profiles for account auth persistence
-- 3. runtime_store_state for ACID row-locked multi-instance compare-and-set transactions
-- 4. operational ledgers (batch_idempotency, guest_import_ledger, quota_reservations, dub_jobs, follow_up_draft_cache)

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS password_salt TEXT,
  ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE TABLE IF NOT EXISTS runtime_store_state (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 2,
  revision BIGINT NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS batch_idempotency (
  cache_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  task_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_import_ledger (
  cache_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  guest_task_id TEXT NOT NULL,
  imported_task_id TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quota_reservations (
  id TEXT PRIMARY KEY,
  principal_key TEXT NOT NULL,
  capability TEXT NOT NULL,
  day_iso DATE NOT NULL,
  reserved_units INTEGER NOT NULL DEFAULT 0,
  settled_units INTEGER,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'settled', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quota_res_principal_day
  ON quota_reservations (principal_key, day_iso, status);

CREATE TABLE IF NOT EXISTS dub_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS follow_up_draft_cache (
  cache_key TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  reminder_id TEXT NOT NULL,
  content_revision INTEGER NOT NULL,
  occurrence_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_followup_cache_task
  ON follow_up_draft_cache (task_id, reminder_id);

INSERT INTO schema_migrations (version)
VALUES ('002_niptaara_durable_runtime')
ON CONFLICT (version) DO NOTHING;

COMMIT;
