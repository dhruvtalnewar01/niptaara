import assert from "node:assert/strict";
import {
  clearLiveInterpretCacheForTests,
  interpretCaptureWithLiveModel,
} from "../src/lib/tasks/live-interpret";

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  clearLiveInterpretCacheForTests();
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
  console.log("Running Phase 2 Live 105B Interpret Reliability & Failure-Mode Suite...\n");

  await test("Valid base sarvam-105b output is accepted, grounded, settles quota, and deduplicates repeats", async () => {
    let calls = 0;
    let settledStatus: string | null = null;
    let settledUnits = -1;

    const source = "Kal presentation deni hai. Mira ko quotation bhejna hai for 3 posters at ₹1,250 each.";
    const caller = async () => {
      calls += 1;
      return {
        content: JSON.stringify({
          proposals: [
            {
              title: "Prepare presentation",
              mode: "help_start",
              skill: "study_start",
              outcome: "started_progress",
              dueDate: "2026-12-27",
              dueReason: "Kal",
              sourceExcerpt: "Kal presentation deni hai.",
              missingFields: [],
              nextQuestion: null,
            },
            {
              title: "Prepare Mira's quotation",
              mode: "do_for_me",
              skill: "quote",
              outcome: "accepted_artifact",
              dueDate: "2026-12-27", // model mistakenly transferred Kal; validator MUST strip!
              dueReason: null,
              sourceExcerpt: "Mira ko quotation bhejna hai for 3 posters at ₹1,250 each.",
              missingFields: null,
              nextQuestion: null,
              structuredHint: null,
            },
          ],
        }),
        finishReason: "stop",
      };
    };

    const res1 = await interpretCaptureWithLiveModel({
      text: source,
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_1",
      principalKey: "guest:127.0.0.1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: caller,
      reserveUnits: async () => "res_1",
      settleUnits: async (_id, u, st) => {
        settledUnits = u;
        settledStatus = st;
      },
    });

    assert.equal(res1.usedProvider, "sarvam-105b");
    assert.equal(res1.providerDiagnostics.reasonCode, "live_ok");
    assert.equal(res1.proposals.length, 2);
    assert.equal(res1.proposals[0]?.dueDate, "2026-12-27");
    assert.equal(res1.proposals[1]?.dueDate, null, "Transferred deadline on Mira must be stripped");
    assert.equal((res1.proposals[1]?.structuredHint as { clientName?: string })?.clientName, "Mira");
    assert.equal(settledStatus, "settled");
    assert.equal(settledUnits, 4);
    assert.equal(calls, 1);

    // Identical repeat request hits cache without a second upstream call
    const res2 = await interpretCaptureWithLiveModel({
      text: source,
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_2",
      principalKey: "guest:127.0.0.1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: caller,
    });
    assert.equal(calls, 1);
    assert.equal(res2.usedProvider, "sarvam-105b");
    assert.equal(res2.providerDiagnostics.reasonCode, "cache_hit");
  });

  await test("Empty content releases quota and falls back cleanly (reasonCode=empty_content)", async () => {
    let settledStatus: string | null = null;
    const res = await interpretCaptureWithLiveModel({
      text: "Book dentist appointment tomorrow.",
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_empty",
      principalKey: "guest:1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: async () => ({ content: null, finishReason: "length" }),
      reserveUnits: async () => "res_empty",
      settleUnits: async (_id, _u, st) => {
        settledStatus = st;
      },
    });
    assert.equal(res.usedProvider, "deterministic_local");
    assert.equal(res.providerDiagnostics.reasonCode, "empty_content");
    assert.equal(settledStatus, "released");
    assert.equal(res.proposals.length, 1);
  });

  await test("Malformed JSON releases quota and falls back cleanly (reasonCode=malformed_json)", async () => {
    let settledStatus: string | null = null;
    const res = await interpretCaptureWithLiveModel({
      text: "Book dentist appointment tomorrow.",
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_malformed",
      principalKey: "guest:1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: async () => ({ content: "{broken json without closing", finishReason: "stop" }),
      reserveUnits: async () => "res_malformed",
      settleUnits: async (_id, _u, st) => {
        settledStatus = st;
      },
    });
    assert.equal(res.usedProvider, "deterministic_local");
    assert.equal(res.providerDiagnostics.reasonCode, "malformed_json");
    assert.equal(settledStatus, "released");
  });

  await test("Schema mismatch releases quota and falls back cleanly (reasonCode=schema_mismatch)", async () => {
    let settledStatus: string | null = null;
    const res = await interpretCaptureWithLiveModel({
      text: "Book dentist appointment tomorrow.",
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_schema",
      principalKey: "guest:1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: async () => ({
        content: JSON.stringify({ proposals: [{ title: "Test", skill: "invented_skill" }] }),
        finishReason: "stop",
      }),
      reserveUnits: async () => "res_schema",
      settleUnits: async (_id, _u, st) => {
        settledStatus = st;
      },
    });
    assert.equal(res.usedProvider, "deterministic_local");
    assert.equal(res.providerDiagnostics.reasonCode, "schema_mismatch");
    assert.equal(settledStatus, "released");
  });

  await test("Hallucinated non-verbatim spans are rejected (reasonCode=span_validation_failed)", async () => {
    let settledStatus: string | null = null;
    const res = await interpretCaptureWithLiveModel({
      text: "Book dentist appointment tomorrow.",
      referenceDateIso: "2026-12-26",
      timeZone: "Asia/Kolkata",
      requestId: "req_span",
      principalKey: "guest:1",
      useLiveModel: true,
      hasLiveKey: true,
      callModel: async () => ({
        content: JSON.stringify({
          proposals: [
            {
              title: "Hallucinated task",
              mode: "do_for_me",
              skill: "general",
              outcome: "accepted_artifact",
              sourceExcerpt: "completely fabricated text not in input",
            },
          ],
        }),
      }),
      reserveUnits: async () => "res_span",
      settleUnits: async (_id, _u, st) => {
        settledStatus = st;
      },
    });
    assert.equal(res.usedProvider, "deterministic_local");
    assert.equal(res.providerDiagnostics.reasonCode, "span_validation_failed");
    assert.equal(settledStatus, "released");
  });

  await test("HTTP 429, timeout, and network disconnect release quota with exact reason codes", async () => {
    for (const [label, errObj, expectedCode] of [
      ["429", Object.assign(new Error("Too many requests"), { status: 429 }), "rate_limited"],
      ["timeout", Object.assign(new Error("Request timed out"), { name: "TimeoutError" }), "timeout"],
      ["disconnect", new Error("ECONNRESET socket hang up"), "upstream_error"],
    ] as const) {
      let settledStatus: string | null = null;
      const res = await interpretCaptureWithLiveModel({
        text: "Call Ravi tomorrow.",
        referenceDateIso: "2026-12-26",
        timeZone: "Asia/Kolkata",
        requestId: `req_${label}`,
        principalKey: "guest:1",
        useLiveModel: true,
        hasLiveKey: true,
        callModel: async () => {
          throw errObj;
        },
        reserveUnits: async () => `res_${label}`,
        settleUnits: async (_id, _u, st) => {
          settledStatus = st;
        },
      });
      assert.equal(res.usedProvider, "deterministic_local");
      assert.equal(res.providerDiagnostics.reasonCode, expectedCode);
      assert.equal(settledStatus, "released");
    }
  });

  console.log(`\nLive 105B interpret suite complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

void main();
