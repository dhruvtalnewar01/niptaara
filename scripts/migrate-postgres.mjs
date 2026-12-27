#!/usr/bin/env node
/**
 * Idempotent PostgreSQL migration runner for Niptaara.
 * Applies all SQL files in db/migrations/ in lexical order and records them
 * in schema_migrations. Never prints DATABASE_URL or credentials.
 */
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

async function main() {
  const deploy = process.argv.includes("--deploy");
  if (deploy && process.env.VERCEL_ENV !== "production") return;
  const url = process.env.DATABASE_URL?.trim();
  if (deploy && (!url || process.env.NIPTAARA_DURABLE_STORE_ENABLED !== "true"
      || (process.env.NIPTAARA_SESSION_SECRET?.trim().length ?? 0) < 32)) {
    console.error("Production storage or session configuration is incomplete.");
    process.exit(1);
  }
  const connectionString = deploy ? process.env.DATABASE_URL_UNPOOLED?.trim() || url : url;
  if (!connectionString) {
    console.error("FAIL: DATABASE_URL is not set.");
    process.exit(1);
  }

  const endpoint = new URL(connectionString);
  const local = ["localhost", "127.0.0.1", "[::1]", "db"].includes(endpoint.hostname);
  const tls = !local || ["require", "verify-full"].includes(process.env.PGSSLMODE || "");
  // pg parses SSL query options after the constructor settings.
  if (tls) endpoint.searchParams.set("sslmode", "verify-full");

  const pool = new Pool({
    connectionString: endpoint.toString(),
    ssl: tls ? { rejectUnauthorized: true } : undefined,
    connectionTimeoutMillis: 10_000,
  });

  try {
    const db = await pool.connect();
    try {
      await db.query("SELECT pg_advisory_lock(73601911)");
      const migrationsDir = path.resolve(process.cwd(), "db", "migrations");
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();

      await db.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const appliedRes = await db.query("SELECT version FROM schema_migrations");
      const applied = new Set(appliedRes.rows.map((r) => String(r.version)));

      for (const file of files) {
        const version = file.replace(/\.sql$/i, "");
        if (applied.has(version)) {
          console.log(`SKIP ${file} (already applied)`);
          continue;
        }
        const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
        await db.query(sql);
        await db.query(
          "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
          [version]
        );
        console.log(`APPLIED ${file}`);
      }

      const tablesRes = await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
      );
      console.log(
        `Migrations complete. Public tables (${tablesRes.rows.length}): ${tablesRes.rows
          .map((r) => r.tablename)
          .join(", ")}`
      );
      await db.query("SELECT 1 FROM runtime_store_state LIMIT 1");
    } finally {
      db.release(true);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", /^[A-Z0-9_]{4,20}$/.test(err?.code) ? err.code : "Check database access and migration files");
  process.exit(1);
});
