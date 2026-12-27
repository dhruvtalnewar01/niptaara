import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Pool } from "pg";
import {
  acceptSpaceInvite,
  createServerReminder,
  createServerTasksBatch,
  createSpace,
  createSpaceInvite,
  getServerTaskAuthorized,
  getSpaceDetailAuthorized,
  listServerTasks,
  registerOrSignInUser,
  removeSpaceMember,
  resolveAuthorizedReminderForDraft,
  saveFollowUpDraftCacheEntry,
  StoreApiError,
  updateServerTask,
} from "../src/lib/server/store";
import { closePostgresPoolForTests } from "../src/lib/server/postgres-store";
import {
  createSignedSessionToken,
  verifySignedSessionToken,
} from "../src/lib/server/auth";

const execFileAsync = promisify(execFile);
const settleSocket = () => new Promise((r) => setTimeout(r, 90));

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error("       ", err instanceof Error ? err.message : err);
  }
}

async function main() {
  let embeddedDb: PGlite | null = null;
  let embeddedServer: PGLiteSocketServer | null = null;
  let tempDataDir: string | null = null;

  // This suite restores a backup. Never inherit the application database as the test target.
  let databaseUrl = process.env.NIPTAARA_TEST_DATABASE_URL?.trim();
  if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
  if (!databaseUrl) {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "niptaara-pglite-"));
    embeddedDb = new PGlite(tempDataDir);
    await embeddedDb.waitReady;
    const port = 5440 + Math.floor(Math.random() * 400);
    embeddedServer = new PGLiteSocketServer({
      db: embeddedDb,
      host: "127.0.0.1",
      port,
    });
    await embeddedServer.start();
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
    process.env.DATABASE_URL = databaseUrl;
    process.env.PGSSLMODE = "disable";
    process.env.PGPOOL_MAX = "1";
    console.log(`Started isolated PostgreSQL 16 wire-protocol test server on 127.0.0.1:${port}`);
  }
  process.env.NIPTAARA_DURABLE_STORE_ENABLED = "true";

  console.log("Running Phase 4 PostgreSQL Durability & Production Session Suite...\n");

  try {
    let ownerId = "";
    let memberId = "";
    let spaceId = "";
    let taskId = "";
    let reminderId = "";

    await test("1. Migrations apply cleanly and are idempotent on repeated execution", async () => {
      const { stdout: out1 } = await execFileAsync(process.execPath, ["scripts/migrate-postgres.mjs"], {
        env: process.env,
        encoding: "utf8",
      });
      await settleSocket();
      assert.ok(out1.includes("Migrations complete."), `Expected migrations complete, got: ${out1}`);

      const { stdout: out2 } = await execFileAsync(process.execPath, ["scripts/migrate-postgres.mjs"], {
        env: process.env,
        encoding: "utf8",
      });
      await settleSocket();
      assert.ok(out2.includes("SKIP 001_niptaara_v2.sql"));
      assert.ok(out2.includes("SKIP 002_niptaara_durable_runtime.sql"));
    });

    await test("2. Account signup, shared space, tasks, and relational tables persist in PostgreSQL", async () => {
      const ownerRes = await registerOrSignInUser({
        email: "owner.pg@example.com",
        displayName: "Aarav Owner",
        password: "Password123!",
      });
      ownerId = ownerRes.user.id;

      const memberRes = await registerOrSignInUser({
        email: "member.pg@example.com",
        displayName: "Meera Member",
        password: "Password123!",
      });
      memberId = memberRes.user.id;

      const createdSpace = await createSpace(ownerId, {
        name: "Studio Design Space",
        kind: "work",
      });
      spaceId = createdSpace.space.id;

      const batch = await createServerTasksBatch(ownerId, {
        spaceId,
        clientRequestId: "pg-batch-1",
        rawCaptureText: "Send Mira quotation for 3 posters at Rs. 1,250 each.",
        items: [
          {
            title: "Prepare poster quotation for Mira",
            description: "3 posters at Rs. 1,250 each with Rs. 250 off.",
            mode: "do_for_me",
            skill: "quote",
            requestedOutcome: "accepted_artifact",
            dueDate: "2026-12-30",
            dueReason: "Client requested before year end",
            timeZone: "Asia/Kolkata",
          },
        ],
      });
      assert.equal(batch.tasks.length, 1);
      taskId = batch.tasks[0]!.id;

      // Verify normalized PostgreSQL tables actually contain the rows
      await closePostgresPoolForTests();
      await settleSocket();
      const pool = new Pool({ connectionString: databaseUrl, max: 1 });
      try {
        const untouched = await pool.query(
          "SELECT p.xmin <> t.xmin AS preserved FROM profiles p CROSS JOIN tasks t WHERE p.id = $1 AND t.id = $2",
          [memberId, taskId]
        );
        assert.equal(untouched.rows[0].preserved, true, "Creating a task must not rewrite another profile");
        const profilesCount = await pool.query("SELECT COUNT(*)::int AS c FROM profiles");
        const tasksCount = await pool.query("SELECT COUNT(*)::int AS c FROM tasks WHERE id = $1", [taskId]);
        assert.ok(profilesCount.rows[0].c >= 2, "Expected at least 2 profiles in relational table");
        assert.equal(tasksCount.rows[0].c, 1, "Expected created task in relational tasks table");
      } finally {
        await pool.end();
        await settleSocket();
      }
    });

    await test("3. Cross-instance read after pool close & separate Node process confirms true DB persistence", async () => {
      await closePostgresPoolForTests();
      await settleSocket();
      const probeScript = `
        import { listServerTasks } from "./src/lib/server/store";
        const tasks = await listServerTasks(${JSON.stringify(ownerId)});
        console.log(JSON.stringify({ count: tasks.length, ids: tasks.map(t => t.id) }));
      `;
      const { stdout: subOut } = await execFileAsync(
        process.execPath,
        ["--import", "tsx", "-e", probeScript],
        {
          env: process.env,
          encoding: "utf8",
        }
      );
      await settleSocket();
      const parsed = JSON.parse(subOut.trim()) as { count: number; ids: string[] };
      assert.ok(parsed.ids.includes(taskId), "Separate Node process must read task from PostgreSQL");
    });

    await test("4. Compare-and-set revision check rejects stale update with 409 REVISION_CONFLICT", async () => {
      const first = await updateServerTask(ownerId, taskId, {
        expectedRevision: 1,
        title: "Prepare poster quotation for Mira (Rev 2)",
      });
      assert.equal(first.task.revision, 2);

      await assert.rejects(
        () =>
          updateServerTask(ownerId, taskId, {
            expectedRevision: 1, // stale!
            title: "Stale overwrite attempt",
          }),
        (err: unknown) => {
          assert.ok(err instanceof StoreApiError);
          assert.equal(err.status, 409);
          assert.equal(err.code, "REVISION_CONFLICT");
          return true;
        }
      );
    });

    await test("5. Single-use invitation token accepts once and rejects replay; member removal revokes access immediately", async () => {
      const inv = await createSpaceInvite(ownerId, spaceId, {
        intendedEmail: "member.pg@example.com",
        intendedName: "Meera Member",
        role: "editor",
      });

      const accepted = await acceptSpaceInvite(memberId, inv.token);
      assert.equal(accepted.space.id, spaceId);

      // Replay MUST fail with 409 INVITE_ALREADY_USED
      await assert.rejects(
        () => acceptSpaceInvite(memberId, inv.token),
        (err: unknown) => err instanceof StoreApiError && err.status === 409
      );

      // Member can read task while in space
      const detail = await getServerTaskAuthorized(memberId, taskId);
      assert.equal(detail.task.id, taskId);

      // Owner removes member -> access revoked immediately
      await removeSpaceMember(ownerId, spaceId, memberId);

      await assert.rejects(
        () => getServerTaskAuthorized(memberId, taskId),
        (err: unknown) => err instanceof StoreApiError && err.status === 404
      );
      await assert.rejects(
        () => getSpaceDetailAuthorized(memberId, spaceId),
        (err: unknown) => err instanceof StoreApiError && err.status === 404
      );
    });

    await test("6. Duplicate follow-up draft cache persists across pool restarts in PostgreSQL", async () => {
      const rem = await createServerReminder(ownerId, {
        taskId,
        scheduleKind: "once",
        localDateIso: "2026-12-30",
        localTimeHm: "10:00",
        timeZone: "Asia/Kolkata",
        channel: "in_app",
      });
      reminderId = rem.id;

      const scopeBefore = await resolveAuthorizedReminderForDraft(ownerId, reminderId);
      assert.equal(scopeBefore.cachedPayload, null);

      await saveFollowUpDraftCacheEntry(ownerId, {
        cacheKey: scopeBefore.cacheKey,
        taskId,
        reminderId,
        contentRevision: scopeBefore.task.revision,
        occurrenceKey: rem.occurrenceKey,
        payload: { decision: "DRAFT_READY", subject: "Checking in on Mira poster quote" },
        draftPreview: "Checking in on Mira poster quote",
      });

      await closePostgresPoolForTests();
      await settleSocket();
      const scopeAfter = await resolveAuthorizedReminderForDraft(ownerId, reminderId);
      assert.ok(scopeAfter.cachedPayload, "Follow-up draft cache must persist in PostgreSQL");
      assert.equal(scopeAfter.cachedPayload?.decision, "DRAFT_READY");
    });

    await test("7. Backup, dry-run restore, and live restore round-trip cleanly", async () => {
      await closePostgresPoolForTests();
      await settleSocket();
      const backupFile = path.join(os.tmpdir(), `niptaara-pg-backup-${Date.now()}.json`);
      try {
        const { stdout: bOut } = await execFileAsync(
          process.execPath,
          ["scripts/backup-restore-postgres.mjs", "backup", backupFile],
          { env: process.env, encoding: "utf8" }
        );
        await settleSocket();
        assert.ok(bOut.includes("BACKUP_OK"));

        const { stdout: dOut } = await execFileAsync(
          process.execPath,
          ["scripts/backup-restore-postgres.mjs", "restore", backupFile, "--dry-run"],
          { env: process.env, encoding: "utf8" }
        );
        await settleSocket();
        assert.ok(dOut.includes("DRY_RUN_OK"));

        const { stdout: rOut } = await execFileAsync(
          process.execPath,
          ["scripts/backup-restore-postgres.mjs", "restore", backupFile],
          { env: process.env, encoding: "utf8" }
        );
        await settleSocket();
        assert.ok(rOut.includes("RESTORE_OK"));

        await closePostgresPoolForTests();
        await settleSocket();
        const tasksAfterRestore = await listServerTasks(ownerId);
        assert.ok(tasksAfterRestore.some((t) => t.id === taskId));
      } finally {
        fs.rmSync(backupFile, { force: true });
      }
    });

    await test("8. DB outage fails closed with 503 STORAGE_UNAVAILABLE (no /tmp fallback) and recovers intact", async () => {
      const savedUrl = process.env.DATABASE_URL!;
      await closePostgresPoolForTests();
      await settleSocket();
      process.env.DATABASE_URL = "postgresql://postgres:test@127.0.0.1:59999/niptaara_down";
      try {
        await assert.rejects(
          () => listServerTasks(ownerId),
          (err: unknown) => {
            assert.ok(err instanceof StoreApiError);
            assert.equal(err.status, 503);
            assert.equal(err.code, "STORAGE_UNAVAILABLE");
            return true;
          }
        );
      } finally {
        await closePostgresPoolForTests();
        await settleSocket();
        process.env.DATABASE_URL = savedUrl;
      }

      // Recovery verifies previously saved data was never wiped
      const tasksRecovered = await listServerTasks(ownerId);
      assert.ok(tasksRecovered.some((t) => t.id === taskId));
    });

    await test("9. Production session signing refuses missing/dev fallback secret and works with 32-char secret", async () => {
      const prevReq = process.env.NIPTAARA_REQUIRE_SESSION_SECRET;
      const prevSec = process.env.NIPTAARA_SESSION_SECRET;
      try {
        process.env.NIPTAARA_REQUIRE_SESSION_SECRET = "true";
        delete process.env.NIPTAARA_SESSION_SECRET;
        assert.throws(
          () => createSignedSessionToken({ id: ownerId, email: "owner.pg@example.com" }),
          (err: unknown) => err instanceof StoreApiError && err.code === "SESSION_SECRET_MISSING"
        );

        process.env.NIPTAARA_SESSION_SECRET = crypto.randomBytes(32).toString("hex");
        const token = createSignedSessionToken({ id: ownerId, email: "owner.pg@example.com" });
        const verified = verifySignedSessionToken(token);
        assert.equal(verified?.sub, ownerId);
      } finally {
        if (prevReq === undefined) delete process.env.NIPTAARA_REQUIRE_SESSION_SECRET;
        else process.env.NIPTAARA_REQUIRE_SESSION_SECRET = prevReq;
        if (prevSec === undefined) delete process.env.NIPTAARA_SESSION_SECRET;
        else process.env.NIPTAARA_SESSION_SECRET = prevSec;
      }
    });

    await closePostgresPoolForTests();
    console.log(`\nPhase 4 PostgreSQL durability suite complete: ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await closePostgresPoolForTests().catch(() => {});
    if (embeddedServer) {
      await embeddedServer.stop().catch(() => {});
    }
    if (embeddedDb) {
      await embeddedDb.close().catch(() => {});
    }
    if (tempDataDir) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
