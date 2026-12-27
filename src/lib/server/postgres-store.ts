import { isDeepStrictEqual } from "node:util";
import crypto from "node:crypto";
import { Pool, type PoolClient } from "pg";
import type { RuntimeStoreSchema } from "@/lib/server/store";

const GLOBAL_POOL_KEY = "__niptaaraPgPoolState";

interface GlobalPoolState {
  pool: Pool;
  dsnHash: string;
}

function hashDsn(dsn: string): string {
  return crypto.createHash("sha256").update(dsn, "utf8").digest("hex").slice(0, 16);
}

function getPool(connectionString: string): Pool {
  const g = globalThis as unknown as Record<string, GlobalPoolState | undefined>;
  const dsnHash = hashDsn(connectionString);
  if (g[GLOBAL_POOL_KEY] && g[GLOBAL_POOL_KEY]!.dsnHash === dsnHash) {
    return g[GLOBAL_POOL_KEY]!.pool;
  }
  if (g[GLOBAL_POOL_KEY]) {
    void g[GLOBAL_POOL_KEY]!.pool.end().catch(() => {});
  }

  const endpoint = new URL(connectionString);
  const local = ["localhost", "127.0.0.1", "[::1]", "db"].includes(endpoint.hostname);
  const tls = !local || ["require", "verify-full"].includes(process.env.PGSSLMODE || "");
  // pg parses SSL query options after the constructor settings.
  if (tls) endpoint.searchParams.set("sslmode", "verify-full");

  const pool = new Pool({
    connectionString: endpoint.toString(),
    max: Number(process.env.PGPOOL_MAX || 3),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: tls ? { rejectUnauthorized: true } : undefined,
  });

  g[GLOBAL_POOL_KEY] = { pool, dsnHash };
  return pool;
}

export async function closePostgresPoolForTests(): Promise<void> {
  const g = globalThis as unknown as Record<string, GlobalPoolState | undefined>;
  if (g[GLOBAL_POOL_KEY]) {
    const pool = g[GLOBAL_POOL_KEY]!.pool;
    delete g[GLOBAL_POOL_KEY];
    await pool.end();
  }
}

export function isPostgresModeConfigured(): {
  usePostgres: boolean;
  strictDurable: boolean;
  hasDatabaseUrl: boolean;
} {
  const flag = process.env.NIPTAARA_DURABLE_STORE_ENABLED?.trim().toLowerCase();
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
  const strictDurable = flag === "true";
  const explicitlyDisabled = flag === "false";
  const usePostgres = strictDurable || (hasDatabaseUrl && !explicitlyDisabled);
  return { usePostgres, strictDurable, hasDatabaseUrl };
}

function normalizeDateOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

async function syncNormalizedRelationalTables(
  client: PoolClient,
  store: RuntimeStoreSchema,
  before: RuntimeStoreSchema
): Promise<void> {
  // A reminder or quota change must not rewrite unrelated accounts and tasks.
  function changed<T>(entries: Record<string, T>, previous: Record<string, T>): T[] {
    return Object.keys(entries)
      .filter((key) => !isDeepStrictEqual(entries[key], previous[key]))
      .map((key) => entries[key]);
  }

  // Upsert profiles
  const users = changed(store.users, before.users);
  for (const entry of users) {
    const p = entry.profile;
    await client.query(
      `INSERT INTO profiles (
         id, email, display_name, locale, output_language, time_zone,
         quiet_hours_start, quiet_hours_end, audio_auto_play,
         password_salt, password_hash, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         display_name = EXCLUDED.display_name,
         locale = EXCLUDED.locale,
         output_language = EXCLUDED.output_language,
         time_zone = EXCLUDED.time_zone,
         quiet_hours_start = EXCLUDED.quiet_hours_start,
         quiet_hours_end = EXCLUDED.quiet_hours_end,
         audio_auto_play = EXCLUDED.audio_auto_play,
         password_salt = EXCLUDED.password_salt,
         password_hash = EXCLUDED.password_hash,
         updated_at = NOW()`,
      [
        p.id,
        p.email,
        p.displayName,
        p.locale,
        p.outputLanguage,
        p.timeZone,
        p.quietHoursStart,
        p.quietHoursEnd,
        p.audioAutoPlay,
        entry.passwordSalt,
        entry.passwordHash,
        p.createdAtIso,
      ]
    );
  }

  // Upsert spaces
  const spaces = changed(store.spaces, before.spaces);
  for (const s of spaces) {
    await client.query(
      `INSERT INTO spaces (id, kind, name, owner_id, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         kind = EXCLUDED.kind,
         name = EXCLUDED.name,
         owner_id = EXCLUDED.owner_id`,
      [s.id, s.kind, s.name, s.ownerId, s.createdAtIso]
    );
  }

  // Sync memberships (including revocations / removals)
  const removedIds = Object.keys(before.memberships).filter((id) => !store.memberships[id]);
  for (const m of changed(store.memberships, before.memberships)) {
    await client.query(
      `INSERT INTO memberships (id, space_id, user_id, role, joined_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         role = EXCLUDED.role`,
      [m.id, m.spaceId, m.userId, m.role, m.joinedAtIso]
    );
  }
  if (removedIds.length) {
    await client.query("DELETE FROM memberships WHERE id = ANY($1::text[])", [removedIds]);
  }

  // Sync invitations
  for (const inv of changed(store.invitations, before.invitations)) {
    const tokenDigest = crypto.createHash("sha256").update(inv.token, "utf8").digest("hex");
    await client.query(
      `INSERT INTO invitations (
         id, space_id, token_digest, intended_email, intended_name, role,
         inviter_id, task_assignment_id, expires_at, consumed_at, revoked_at, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET
         consumed_at = EXCLUDED.consumed_at,
         revoked_at = EXCLUDED.revoked_at`,
      [
        inv.id,
        inv.spaceId,
        tokenDigest,
        inv.intendedEmail,
        inv.intendedName,
        inv.role === "viewer" ? "viewer" : "editor",
        inv.inviterId,
        inv.taskAssignmentId ?? null,
        inv.expiresAtIso,
        inv.consumedAtIso,
        inv.revokedAtIso,
        inv.createdAtIso,
      ]
    );
  }

  // Sync tasks (two-pass for self-referential parent_task_id / source_task_id)
  const tasks = changed(store.tasks, before.tasks);
  for (const task of tasks) {
    await client.query(
      `INSERT INTO tasks (
         id, space_id, space_kind, creator_id, owner_label, title, description,
         mode, skill, requested_outcome, state, revision, approved_revision,
         completion_basis, due_date, due_reason, time_zone, snoozed_until_date,
         archived, pinned, output_language, next_action_label,
         is_legacy_imported, skill_payload, created_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,
         $8,$9,$10,$11,$12,$13,
         $14,$15,$16,$17,$18,
         $19,$20,$21,$22,
         $23,$24::jsonb,$25,$26
       )
       ON CONFLICT (id) DO UPDATE SET
         space_id = EXCLUDED.space_id,
         space_kind = EXCLUDED.space_kind,
         owner_label = EXCLUDED.owner_label,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         mode = EXCLUDED.mode,
         skill = EXCLUDED.skill,
         requested_outcome = EXCLUDED.requested_outcome,
         state = EXCLUDED.state,
         revision = EXCLUDED.revision,
         approved_revision = EXCLUDED.approved_revision,
         completion_basis = EXCLUDED.completion_basis,
         due_date = EXCLUDED.due_date,
         due_reason = EXCLUDED.due_reason,
         time_zone = EXCLUDED.time_zone,
         snoozed_until_date = EXCLUDED.snoozed_until_date,
         archived = EXCLUDED.archived,
         pinned = EXCLUDED.pinned,
         output_language = EXCLUDED.output_language,
         next_action_label = EXCLUDED.next_action_label,
         skill_payload = EXCLUDED.skill_payload,
         updated_at = EXCLUDED.updated_at`,
      [
        task.id,
        task.spaceId,
        task.spaceKind,
        task.creatorId,
        task.ownerLabel,
        task.title,
        task.description,
        task.mode,
        task.skill,
        task.requestedOutcome,
        task.state,
        task.revision,
        task.approvedRevision ?? null,
        task.completionBasis ?? null,
        normalizeDateOnly(task.dueDate),
        task.dueReason ?? null,
        task.timeZone || "Asia/Kolkata",
        normalizeDateOnly(task.snoozedUntilDate),
        Boolean(task.archived),
        Boolean(task.pinned),
        task.outputLanguage || "en-IN",
        task.nextActionLabel || "",
        Boolean(task.isLegacyImported),
        JSON.stringify({
          quote: task.quoteData ?? null,
          study: task.studyData ?? null,
          bill: task.billData ?? null,
          rehearsal: task.rehearsalData ?? null,
          general: task.generalData ?? null,
        }),
        task.createdAtIso,
        task.updatedAtIso,
      ]
    );
  }

  // Sync reminders
  for (const rem of changed(store.reminders, before.reminders)) {
    if (!store.tasks[rem.taskId]) continue;
    await client.query(
      `INSERT INTO reminders (
         id, task_id, task_title, space_id, owner_id, schedule_kind,
         local_date, local_time_hm, time_zone, channel, status,
         next_fire_at, last_fired_at, occurrence_key, external_job_id,
         last_draft_preview, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         next_fire_at = EXCLUDED.next_fire_at,
         last_fired_at = EXCLUDED.last_fired_at,
         external_job_id = EXCLUDED.external_job_id,
         last_draft_preview = EXCLUDED.last_draft_preview`,
      [
        rem.id,
        rem.taskId,
        rem.taskTitle,
        rem.spaceId,
        rem.ownerId,
        rem.scheduleKind,
        normalizeDateOnly(rem.localDateIso) ?? new Date().toISOString().slice(0, 10),
        rem.localTimeHm,
        rem.timeZone || "Asia/Kolkata",
        rem.channel,
        rem.status,
        rem.nextFireAtIso,
        rem.lastFiredAtIso,
        rem.occurrenceKey,
        rem.externalJobId,
        rem.lastDraftPreview,
        rem.createdAtIso,
      ]
    );
  }

  // Sync follow-up draft cache
  for (const entry of changed(store.followUpDraftCache ?? {}, before.followUpDraftCache ?? {})) {
    await client.query(
      `INSERT INTO follow_up_draft_cache (
         cache_key, owner_id, task_id, reminder_id, content_revision,
         occurrence_key, payload, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       ON CONFLICT (cache_key) DO UPDATE SET
         payload = EXCLUDED.payload`,
      [
        entry.cacheKey,
        entry.ownerId,
        entry.taskId,
        entry.reminderId,
        entry.contentRevision,
        entry.occurrenceKey,
        JSON.stringify(entry.payload),
        entry.createdAtIso,
      ]
    );
  }
}

export async function withPostgresStoreTransaction<T>(params: {
  connectionString: string;
  mutating: boolean;
  createEmptyStore: () => RuntimeStoreSchema;
  fn: (store: RuntimeStoreSchema) => Promise<T> | T;
}): Promise<T> {
  const pool = getPool(params.connectionString);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    let store: RuntimeStoreSchema;
    let currentRevision = 1;

    if (params.mutating) {
      await client.query(
        `INSERT INTO runtime_store_state (id, schema_version, revision, payload, updated_at)
         VALUES ('primary', 2, 1, $1::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(params.createEmptyStore())]
      );
      const locked = await client.query(
        "SELECT revision, payload FROM runtime_store_state WHERE id = 'primary' FOR UPDATE"
      );
      const row = locked.rows[0];
      if (!row || typeof row.payload !== "object" || Array.isArray(row.payload)) {
        throw new Error("PostgreSQL runtime_store_state row is missing or malformed.");
      }
      currentRevision = Number(row.revision);
      const parsed = row.payload as Partial<RuntimeStoreSchema>;
      store = {
        ...params.createEmptyStore(),
        ...parsed,
        version: 2,
        events: Array.isArray(parsed.events) ? parsed.events : [],
        followUpDraftCache:
          parsed.followUpDraftCache && typeof parsed.followUpDraftCache === "object"
            ? parsed.followUpDraftCache
            : {},
      };
    } else {
      const res = await client.query(
        "SELECT revision, payload FROM runtime_store_state WHERE id = 'primary'"
      );
      if (res.rows.length === 0) {
        store = params.createEmptyStore();
      } else {
        const row = res.rows[0];
        if (!row || typeof row.payload !== "object" || Array.isArray(row.payload)) {
          throw new Error("PostgreSQL runtime_store_state row is malformed.");
        }
        currentRevision = Number(row.revision);
        const parsed = row.payload as Partial<RuntimeStoreSchema>;
        store = {
          ...params.createEmptyStore(),
          ...parsed,
          version: 2,
          events: Array.isArray(parsed.events) ? parsed.events : [],
          followUpDraftCache:
            parsed.followUpDraftCache && typeof parsed.followUpDraftCache === "object"
              ? parsed.followUpDraftCache
              : {},
        };
      }
    }

    const before = params.mutating ? structuredClone(store) : null;
    const result = await params.fn(store);

    if (before && !isDeepStrictEqual(before, store)) {
      const upd = await client.query(
        `UPDATE runtime_store_state
         SET payload = $1::jsonb, revision = revision + 1, updated_at = NOW()
         WHERE id = 'primary' AND revision = $2`,
        [JSON.stringify(store), currentRevision]
      );
      if (upd.rowCount !== 1) {
        throw new Error("Concurrent state update conflict detected on runtime_store_state.");
      }

      await syncNormalizedRelationalTables(client, store, before);
    }

    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
