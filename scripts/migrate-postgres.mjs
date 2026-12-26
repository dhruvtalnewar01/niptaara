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
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    console.error("FAIL: DATABASE_URL is not set.");
    process.exit(1);
  }

  const sslMode = process.env.PGSSLMODE?.trim().toLowerCase();
  const useSsl =
    sslMode === "require" ||
    sslMode === "verify-full" ||
    (!connectionString.includes("localhost") &&
      !connectionString.includes("127.0.0.1") &&
      sslMode !== "disable");

  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 10_000,
  });

  try {
    const migrationsDir = path.resolve(process.cwd(), "db", "migrations");
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await pool.query("SELECT version FROM schema_migrations");
    const applied = new Set(appliedRes.rows.map((r) => String(r.version)));

    for (const file of files) {
      const version = file.replace(/\.sql$/i, "");
      if (applied.has(version)) {
        console.log(`SKIP ${file} (already applied)`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await pool.query(sql);
      await pool.query(
        "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
        [version]
      );
      console.log(`APPLIED ${file}`);
    }

    const tablesRes = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    console.log(
      `Migrations complete. Public tables (${tablesRes.rows.length}): ${tablesRes.rows
        .map((r) => r.tablename)
        .join(", ")}`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
