import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { interpretCaptureDeterministic } from "../src/lib/tasks/splitter";
import {
  buildQuoteArtifact,
  computeQuoteTotals,
  parseQuotePrompt,
} from "../src/lib/tasks/quote-engine";
import {
  buildInitialStudyData,
  buildStudyMarkdownArtifact,
  pauseStudyTimer,
  startStudyTimer,
} from "../src/lib/tasks/guided-skills";
import { mutateTaskInputs } from "../src/lib/tasks/state-machine";
import {
  getUserProfileById,
  resetRuntimeStorePathForTests,
  StoreApiError,
} from "../src/lib/server/store";
import type { TaskRecord } from "../src/types/task";

const REF_DATE = "2026-12-26"; // Saturday

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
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
  console.log("Running Niptaara Domain Accuracy & Persistence Regression Suite...\n");

  await test("J1 · 5-task Hinglish split extracts Mira, exact titles, and dates", () => {
    const input =
      "Kal Mira ko quotation bhejna hai for 2 posters at 1500 each plus 500 delivery, Friday tak rainwater harvesting ki 5-slide presentation shuru karni hai, broadband bill check karna hai jisme 499 extra laga hai, Monday ko dentist book karna hai, aur internship ke liye apply karna hai.";
    const res = interpretCaptureDeterministic(input, { referenceDateIso: REF_DATE });
    assert.equal(res.proposals.length, 5, `Expected 5 tasks, got ${res.proposals.length}`);

    const quote = res.proposals[0]!;
    assert.equal(quote.skill, "quote");
    assert.equal(quote.dueDate, "2026-12-27");
    assert.equal((quote.structuredHint as { clientName?: string } | undefined)?.clientName, "Mira");
    assert.ok(quote.title.includes("Mira"), `Expected Mira in title, got "${quote.title}"`);
    assert.ok(!/bhejna hai/i.test(quote.title), `Client name leaked verb: "${quote.title}"`);

    const study = res.proposals[1]!;
    assert.equal(study.skill, "study_start");
    assert.equal(study.dueDate, "2027-01-01");

    const bill = res.proposals[2]!;
    assert.equal(bill.skill, "bill_dispute");

    const dentist = res.proposals[3]!;
    assert.equal(dentist.dueDate, "2026-12-28");
  });

  await test("CAP-01 · Completed and negated clauses do not become open tasks", () => {
    const input =
      "I already sent the quote. Do not call Ravi. Pay electricity bill tomorrow.";
    const res = interpretCaptureDeterministic(input, { referenceDateIso: REF_DATE });
    assert.equal(
      res.proposals.length,
      1,
      `Expected only 1 active task, got ${res.proposals.length}: ${res.proposals.map((p) => p.title).join(" | ")}`
    );
    assert.match(res.proposals[0]!.title, /electricity bill/i);
    assert.equal(res.proposals[0]!.dueDate, "2026-12-27");
  });

  await test("CAP-02 · Hindi multi-task split with Devanagari action verbs & dates", () => {
    const input = "मुझे आज बिल भरना है और कल रिज्यूमे भेजना है।";
    const res = interpretCaptureDeterministic(input, { referenceDateIso: REF_DATE });
    assert.equal(
      res.proposals.length,
      2,
      `Expected 2 Hindi tasks, got ${res.proposals.length}: ${res.proposals.map((p) => p.title).join(" | ")}`
    );
    assert.equal(res.proposals[0]!.dueDate, "2026-12-26");
    assert.equal(res.proposals[1]!.dueDate, "2026-12-27");
  });

  await test("CAP-02 · Marathi multi-task split with उद्या date", () => {
    const input = "उद्या प्रियाला कोटेशन पाठवायचा आहे आणि आज वीज बिल तपासायचे आहे.";
    const res = interpretCaptureDeterministic(input, { referenceDateIso: REF_DATE });
    assert.ok(res.proposals.length >= 1);
    assert.equal(res.proposals[0]!.dueDate, "2026-12-27");
  });

  await test("CAP-02 · Tamil split with நாளை date", () => {
    const input = "நாளை வரை மின் கட்டணம் செலுத்த வேண்டும்.";
    const res = interpretCaptureDeterministic(input, { referenceDateIso: REF_DATE });
    assert.equal(res.proposals.length, 1);
    assert.equal(res.proposals[0]!.dueDate, "2026-12-27");
  });

  await test("CAP-02 · Explicit calendar date (31 December 2026) and next Monday", () => {
    const res = interpretCaptureDeterministic(
      "File tax notice by 31 December 2026, and call landlord next Monday.",
      { referenceDateIso: REF_DATE }
    );
    assert.equal(res.proposals.length, 2);
    assert.equal(res.proposals[0]!.dueDate, "2026-12-31");
    assert.equal(res.proposals[1]!.dueDate, "2026-12-28");
  });

  await test("FIN-01 · Decimal quantity (1.5 hours at ₹800 per hour = ₹1,200)", () => {
    const parsed = parseQuotePrompt("Quote Priya 1.5 hours at ₹800 per hour.");
    assert.equal(parsed.clientName, "Priya");
    assert.equal(parsed.items?.length, 1);
    assert.equal(parsed.items?.[0]?.quantity, 1.5);
    assert.equal(parsed.items?.[0]?.unitRatePaise, 80_000);

    const totals = computeQuoteTotals({
      clientName: parsed.clientName ?? "Priya",
      currency: "INR",
      items: parsed.items ?? [],
      orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
      taxMode: "confirmed_zero",
      gstPercent: null,
    });
    assert.equal(totals.subtotalPaise, 120_000);
    assert.equal(totals.grandTotalPaise, 120_000);
    assert.equal(totals.validationErrors.length, 0);
  });

  await test("FIN-02 · Percentage discount (10% off ₹1,000 = ₹900)", () => {
    const parsed = parseQuotePrompt("Quote Rohan ₹1,000 for 1 audit with 10% off.");
    assert.equal(parsed.clientName, "Rohan");
    const totals = computeQuoteTotals({
      clientName: "Rohan",
      currency: "INR",
      items: parsed.items ?? [],
      orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
      taxMode: "confirmed_zero",
      gstPercent: null,
    });
    assert.equal(totals.subtotalPaise, 100_000);
    assert.equal(totals.discountPaise, 10_000);
    assert.equal(totals.netBeforeTaxPaise, 90_000);
  });

  await test("FIN-02 · Per-unit discount (2 banners at ₹2,500 each, ₹100 off each = ₹4,800)", () => {
    const parsed = parseQuotePrompt(
      "Quote Asha 2 banners at ₹2,500 each, ₹100 off each."
    );
    assert.equal(parsed.clientName, "Asha");
    const totals = computeQuoteTotals({
      clientName: "Asha",
      currency: "INR",
      items: parsed.items ?? [],
      orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
      taxMode: "confirmed_zero",
      gstPercent: null,
    });
    assert.equal(totals.subtotalPaise, 500_000);
    assert.equal(totals.discountPaise, 20_000);
    assert.equal(totals.netBeforeTaxPaise, 480_000);
  });

  await test("FIN-02 · Whole-order discount (2 posters at ₹1,500 + ₹750 delivery - ₹250 off = ₹3,500)", () => {
    const parsed = parseQuotePrompt(
      "Quote Mira 2 posters at ₹1,500 each plus ₹750 delivery, ₹250 off the whole order."
    );
    assert.equal(parsed.clientName, "Mira");
    const totals = computeQuoteTotals({
      clientName: "Mira",
      currency: "INR",
      items: parsed.items ?? [],
      orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
      taxMode: "confirmed_zero",
      gstPercent: null,
    });
    assert.equal(totals.subtotalPaise, 375_000);
    assert.equal(totals.discountPaise, 25_000);
    assert.equal(totals.netBeforeTaxPaise, 350_000);
  });

  await test("VOI-02 · Voice transcript with self-correction ('Three posters at ₹1,200 each. Actually four.')", () => {
    const transcript =
      "Prepare a quote for Mira. Three posters at twelve hundred rupees each. Actually four. Apply ₹200 off the whole order.";
    const split = interpretCaptureDeterministic(transcript, { referenceDateIso: REF_DATE });
    assert.equal(
      split.proposals.length,
      1,
      `Expected 1 merged quote task, got ${split.proposals.length}: ${split.proposals.map((p) => p.title).join(" | ")}`
    );
    const quoteTask = split.proposals[0]!;
    assert.equal(quoteTask.skill, "quote");
    const parsed = parseQuotePrompt(quoteTask.sourceExcerpt);
    assert.equal(parsed.clientName, "Mira");
    assert.equal(parsed.items?.[0]?.quantity, 4);
    assert.equal(parsed.items?.[0]?.unitRatePaise, 120_000);
    assert.equal(parsed.orderDiscountPaise, 20_000);

    const totals = computeQuoteTotals({
      clientName: "Mira",
      currency: "INR",
      items: parsed.items ?? [],
      orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
      taxMode: "confirmed_zero",
      gstPercent: null,
    });
    assert.equal(totals.subtotalPaise, 480_000);
    assert.equal(totals.discountPaise, 20_000);
    assert.equal(totals.netBeforeTaxPaise, 460_000);

    // Also confirm GST 18% rounds cleanly in buildQuoteArtifact
    const gstQuote = buildQuoteArtifact(
      {
        id: "t_1",
        revision: 1,
        title: quoteTask.title,
        outputLanguage: "en-IN",
      } as TaskRecord,
      {
        clientName: "Mira",
        currency: "INR",
        items: parsed.items ?? [],
        orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
        taxMode: "gst_percent",
        gstPercent: 18,
      }
    );
    assert.equal(gstQuote.computation.taxPaise, 82_800);
    assert.equal(gstQuote.computation.grandTotalPaise, 542_800);
  });

  await test("STU-01 · Topic-specific first step and timer pause never invalidates revision or artifacts", () => {
    const rainStudy = buildInitialStudyData(
      "Start my 5-slide rainwater harvesting presentation",
      "Start rainwater harvesting presentation"
    );
    assert.match(rainStudy.firstTinyAction, /neighbourhood/i);

    const nnStudy = buildInitialStudyData(
      "Start my 5-slide presentation on neural networks",
      "Start neural networks presentation"
    );
    assert.ok(
      !/neighbourhood/i.test(nnStudy.firstTinyAction),
      `Neural networks should not get neighbourhood prompt: "${nnStudy.firstTinyAction}"`
    );
    assert.match(nnStudy.firstTinyAction, /neural networks/i);

    const fakeTask: TaskRecord = {
      id: "task_study_1",
      spaceId: "space_1",
      spaceKind: "personal",
      creatorId: "u_1",
      ownerLabel: "You",
      title: "Start neural networks presentation",
      description: "Start my 5-slide presentation on neural networks",
      sourceExcerpt: "Start my 5-slide presentation on neural networks",
      captureId: null,
      mode: "help_start",
      skill: "study_start",
      requestedOutcome: "started_progress",
      state: "review",
      revision: 2,
      approvedRevision: 2,
      completionBasis: null,
      dueDate: null,
      dueReason: null,
      timeZone: "Asia/Kolkata",
      snoozedUntilDate: null,
      archived: false,
      pinned: false,
      outputLanguage: "en-IN",
      nextActionLabel: nnStudy.firstTinyAction,
      parentTaskId: null,
      sourceTaskId: null,
      isLegacyImported: false,
      studyData: nnStudy,
      createdAtIso: "2026-12-26T00:00:00.000Z",
      updatedAtIso: "2026-12-26T00:00:00.000Z",
    };

    const artifact = {
      ...buildStudyMarkdownArtifact(fakeTask, nnStudy),
      reviewStatus: "accepted" as const,
    };

    // Start & pause timer — must NOT increment revision or mark artifact stale!
    const started = startStudyTimer(nnStudy, 1000);
    const paused = pauseStudyTimer(started, 6000);
    const timerMutation = mutateTaskInputs(
      fakeTask,
      (draft) => {
        draft.studyData = paused;
      },
      [artifact]
    );
    assert.equal(timerMutation.changed, false);
    assert.equal(timerMutation.task.revision, 2);
    assert.equal(timerMutation.task.approvedRevision, 2);
    assert.equal(timerMutation.task.studyData?.timerElapsedMs, 5000);
    assert.equal(timerMutation.artifacts[0]?.reviewStatus, "accepted");

    // Editing learnerNotes MUST increment revision and stale prior artifact!
    const contentMutation = mutateTaskInputs(
      timerMutation.task,
      (draft) => {
        draft.studyData = {
          ...paused,
          learnerNotes: "Perceptron weights and activation functions.",
        };
      },
      timerMutation.artifacts
    );
    assert.equal(contentMutation.changed, true);
    assert.equal(contentMutation.task.revision, 3);
    assert.equal(contentMutation.task.approvedRevision, null);
    assert.equal(contentMutation.artifacts[0]?.reviewStatus, "stale");
  });

  await test("STO-01 · Corrupt store.json raises 503 STORAGE_READ_ERROR instead of wiping user data", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "niptaara-store-test-"));
    const corruptPath = path.join(tmpDir, "store.json");
    fs.writeFileSync(corruptPath, "{ corrupted json without closing brace", "utf8");

    const prevEnv = process.env.NIPTAARA_STORE_PATH;
    process.env.NIPTAARA_STORE_PATH = corruptPath;
    resetRuntimeStorePathForTests();

    try {
      await assert.rejects(
        () => getUserProfileById("usr_any"),
        (err: unknown) =>
          err instanceof StoreApiError &&
          err.status === 503 &&
          err.code === "STORAGE_READ_ERROR"
      );
      // Confirm the corrupt file was NOT overwritten with an empty store!
      assert.equal(
        fs.readFileSync(corruptPath, "utf8"),
        "{ corrupted json without closing brace"
      );
    } finally {
      if (prevEnv === undefined) {
        delete process.env.NIPTAARA_STORE_PATH;
      } else {
        process.env.NIPTAARA_STORE_PATH = prevEnv;
      }
      resetRuntimeStorePathForTests();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log(`\nDomain accuracy suite complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
