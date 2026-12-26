#!/usr/bin/env node
/**
 * Backup and restore utility for Niptaara PostgreSQL runtime state.
 * Usage:
 *   node scripts/backup-restore-postgres.mjs backup <output.json>
 *   node scripts/backup-restore-postgres.mjs restore <input.json> [--dry-run]
 * Never prints DATABASE_URL or user password hashes.
 */
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

async function main() {
  const [, , mode, fileArg, flag] = process.argv;
  if (!mode || !fileArg || !["backup", "restore"].includes(mode)) {
    console.error("Usage: node scripts/backup-restore-postgres.mjs <backup|restore> <file.json> [--dry-run]");
    process.exit(1);
  }

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    console.error("FAIL: DATABASE_URL is not set.");
    process.exit(1);
  }

  const targetFile = path.resolve(fileArg);
  const dryRun = flag === "--dry-run";
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });

  try {
    if (mode === "backup") {
      const res = await pool.query(
        "SELECT schema_version, revision, payload, updated_at FROM runtime_store_state WHERE id = 'primary'"
      );
      if (res.rows.length === 0) {
        console.error("FAIL: No primary runtime_store_state row found.");
        process.exit(1);
      }
      const row = res.rows[0];
      const envelope = {
        exportedAtIso: new Date().toISOString(),
        schemaVersion: Number(row.schema_version),
        revision: Number(row.revision),
        updatedAtIso: new Date(row.updated_at).toISOString(),
        payload: row.payload,
      };
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, JSON.stringify(envelope, null, 2), "utf8");
      const usersCount = Object.keys(row.payload?.users ?? {}).length;
      const tasksCount = Object.keys(row.payload?.tasks ?? {}).length;
      console.log(
        `BACKUP_OK file=${path.basename(targetFile)} revision=${envelope.revision} users=${usersCount} tasks=${tasksCount}`
      );
      return;
    }

    const raw = JSON.parse(fs.readFileSync(targetFile, "utf8"));
    if (!raw || typeof raw !== "object" || !raw.payload || typeof raw.payload !== "object") {
      console.error("FAIL: Invalid backup JSON structure.");
      process.exit(1);
    }
    const usersCount = Object.keys(raw.payload.users ?? {}).length;
    const spacesCount = Object.keys(raw.payload.spaces ?? {}).length;
    const tasksCount = Object.keys(raw.payload.tasks ?? {}).length;
    const remindersCount = Object.keys(raw.payload.reminders ?? {}).length;

    if (dryRun) {
      console.log(
        `DRY_RUN_OK users=${usersCount} spaces=${spacesCount} tasks=${tasksCount} reminders=${remindersCount}`
      );
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO runtime_store_state (id, schema_version, revision, payload, updated_at)
         VALUES ('primary', $1, $2, $3::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
         SET schema_version = EXCLUDED.schema_version,
             revision = runtime_store_state.revision + 1,
             payload = EXCLUDED.payload,
             updated_at = NOW()`,
        [Number(raw.schemaVersion || 2), Number(raw.revision || 1), JSON.stringify(raw.payload)]
      );
      await client.query("COMMIT");
      console.log(
        `RESTORE_OK users=${usersCount} spaces=${spacesCount} tasks=${tasksCount} reminders=${remindersCount}`
      );
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Operation failed:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
