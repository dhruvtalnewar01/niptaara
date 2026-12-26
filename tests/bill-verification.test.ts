import assert from "node:assert/strict";
import {
  buildMinimizedRetrievalQuery,
  clearBillVerifyCacheForTests,
  runDeterministicBillAudit,
  verifyBillDisputePipeline,
} from "../src/lib/sarvam/bill-verification-service";
import type { ExecutionPacket, ExtractedDoc, StatutoryRuleMatch } from "../src/types/case";

const SAMPLE_DOC: ExtractedDoc = {
  providerName: "Airtel Broadband",
  documentType: "telecom_bill",
  accountOrPolicyId: "AIR-BB-8829104",
  invoiceOrRefNo: "INV-2026-12-9042",
  billedAmountInr: 4299,
  dueDateIso: "2027-01-05",
  billingPeriod: "01 Dec 2026 to 31 Dec 2026",
  customerName: "Aarav Sharma",
  lineItems: [
    { description: "Fiber Infinity Monthly Plan", amountInr: 999 },
    { description: "International Roaming Data Pack (Unrequested)", amountInr: 2400 },
    { description: "Value-Added Service Add-On", amountInr: 244.07 },
  ],
  escalationEmails: ["nodal.officer@airtel.in"],
  rawProvenancePages: [1],
};

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  clearBillVerifyCacheForTests();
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
  console.log("Running Phase 3 Bill Verification Pipeline (Retrieve -> Prism -> Execute -> Audit) Suite...\n");

  await test("Minimized retrieval query strips emails and long IDs", async () => {
    const q = buildMinimizedRetrievalQuery(
      SAMPLE_DOC,
      "My email is aarav@example.com account 9876543210 ref AIR-998877 dispute roaming charge."
    );
    assert.ok(!q.includes("aarav@example.com"));
    assert.ok(!q.includes("9876543210"));
    assert.ok(q.includes("telecom_bill"));
    assert.ok(q.includes("Airtel Broadband"));
  });

  await test("Local hard block on conflicting total ALWAYS prevails even if Prism says AUTO_READY", async () => {
    let executeCalled = false;
    const res = await verifyBillDisputePipeline({
      principalKey: "test:1",
      extractedDoc: SAMPLE_DOC,
      userClaimText: "My bill total is Rs. 5,299 and I want a refund.",
      hasLiveKey: true,
      deps: {
        retrieve: async () => ({ rules: [], queryUsed: "q", latencyMs: 1 }),
        prismGate: async () => ({
          verdict: "AUTO_READY",
          decisions: [],
          missingFields: [],
          evidenceCompleteProb: 0.99,
          executionRiskScore: 1,
          escalationTier: "nodal_officer",
          readyForDispatchProb: 0.99,
          latencyMs: 1,
        }),
        executePacket: async () => {
          executeCalled = true;
          throw new Error("Should not execute on blocking conflict");
        },
      },
    });
    assert.equal(res.verdict, "HUMAN_ESCALATION_HOLD");
    assert.ok(res.discrepancyFlags.some((f) => f.code === "AMOUNT_MISMATCH"));
    assert.equal(executeCalled, false);
    assert.equal(res.executionPacket, null);
  });

  await test("Prism materially holds an ambiguous/risky case even with zero local diff flags", async () => {
    let executeCalled = false;
    const res = await verifyBillDisputePipeline({
      principalKey: "test:2",
      extractedDoc: SAMPLE_DOC,
      userClaimText: "Please check my bill.",
      hasLiveKey: true,
      deps: {
        retrieve: async () => ({ rules: [], queryUsed: "q", latencyMs: 1 }),
        prismGate: async () => ({
          verdict: "CLARIFY_REQUIRED",
          decisions: [
            {
              questionId: "evidence_complete",
              label: "Evidence Completeness",
              type: "noul",
              value: "No",
              probability: 0.42,
            },
          ],
          missingFields: [],
          evidenceCompleteProb: 0.42,
          executionRiskScore: 3,
          escalationTier: "customer_support",
          readyForDispatchProb: 0.45,
          latencyMs: 1,
        }),
        executePacket: async () => {
          executeCalled = true;
          throw new Error("Should not draft on CLARIFY_REQUIRED");
        },
      },
    });
    assert.equal(res.discrepancyFlags.length, 0);
    assert.equal(res.verdict, "CLARIFY_REQUIRED");
    assert.equal(executeCalled, false);
  });

  await test("Audit rejects an unsupported hallucinated amount and flips verdict to HUMAN_ESCALATION_HOLD", async () => {
    const res = await verifyBillDisputePipeline({
      principalKey: "test:3",
      extractedDoc: SAMPLE_DOC,
      userClaimText: "My bill total is Rs. 4,299. I dispute the Rs. 2,400 roaming charge.",
      hasLiveKey: true,
      deps: {
        retrieve: async () => ({
          rules: [
            {
              ruleId: "TRAI-TCCR-2012-01",
              authority: "TRAI",
              title: "Complaint Centre Docket",
              clauseText: "Providers must register billing disputes.",
              requiredFields: [],
              evidenceChecklist: [],
              similarityScore: 0.84,
            },
          ],
          queryUsed: "q",
          latencyMs: 1,
        }),
        prismGate: async () => ({
          verdict: "AUTO_READY",
          decisions: [],
          missingFields: [],
          evidenceCompleteProb: 0.95,
          executionRiskScore: 1.4,
          escalationTier: "nodal_officer",
          readyForDispatchProb: 0.94,
          latencyMs: 1,
        }),
        executePacket: async () => ({
          packet: {
            emailSubject: "Dispute for Account AIR-BB-8829104",
            recipientGuidance: "Send to nodal.officer@airtel.in",
            emailBody:
              "My bill INV-2026-12-9042 has total Rs. 4,299 and I also claim Rs. 9,876 penalty under FAKE-REF-9999.",
            portalFields: [],
            escalationSchedule: [],
          },
          latencyMs: 1,
        }),
        auditPacket: async ({ extractedDoc, packet, matchedRules }) => {
          const detChecks = runDeterministicBillAudit(packet, extractedDoc, matchedRules);
          return {
            passed: detChecks.every((c) => c.verified),
            modelUsed: "deepseekv4.1-flash-1017",
            checks: detChecks,
            latencyMs: 1,
          };
        },
      },
    });
    assert.equal(res.auditResult?.passed, false);
    assert.equal(res.verdict, "HUMAN_ESCALATION_HOLD");
    assert.ok(res.auditResult?.checks.some((c) => !c.verified && c.claim.includes("9,876")));
    assert.ok(res.auditResult?.checks.some((c) => !c.verified && c.claim.includes("FAKE-REF-9999")));
  });

  await test("Clean verified bill passes all 4 stages and caches duplicate verification", async () => {
    let retrieveCalls = 0;
    const deps = {
      retrieve: async () => {
        retrieveCalls += 1;
        return {
          rules: [
            {
              ruleId: "TRAI-TCCR-2012-01",
              authority: "TRAI" as const,
              title: "Complaint Centre Docket",
              clauseText: "Providers must register billing disputes.",
              requiredFields: [],
              evidenceChecklist: [],
              similarityScore: 0.86,
            },
          ],
          queryUsed: "q",
          latencyMs: 1,
        };
      },
      prismGate: async () => ({
        verdict: "AUTO_READY" as const,
        decisions: [],
        missingFields: [],
        evidenceCompleteProb: 0.96,
        executionRiskScore: 1.2,
        escalationTier: "nodal_officer",
        readyForDispatchProb: 0.95,
        latencyMs: 1,
      }),
      executePacket: async () => ({
        packet: {
          emailSubject: "Billing Dispute: Airtel Broadband (AIR-BB-8829104)",
          recipientGuidance: "nodal.officer@airtel.in",
          emailBody:
            "Regarding invoice INV-2026-12-9042 for account AIR-BB-8829104 (total Rs. 4,299), please reverse the unrequested Rs. 2,400 roaming pack under TRAI-TCCR-2012-01.",
          portalFields: [],
          escalationSchedule: [],
        },
        latencyMs: 1,
      }),
      auditPacket: async ({
        extractedDoc,
        packet,
        matchedRules,
      }: {
        extractedDoc: ExtractedDoc;
        packet: ExecutionPacket;
        matchedRules: StatutoryRuleMatch[];
      }) => {
        const detChecks = runDeterministicBillAudit(packet, extractedDoc, matchedRules);
        return {
          passed: detChecks.every((c) => c.verified),
          modelUsed: "deepseekv4.1-flash-1017",
          checks: detChecks,
          latencyMs: 1,
        };
      },
    };

    const first = await verifyBillDisputePipeline({
      principalKey: "test:4",
      taskId: "t_bill_1",
      taskRevision: 1,
      extractedDoc: SAMPLE_DOC,
      userClaimText: "My bill total is Rs. 4,299. I dispute Rs. 2,400 roaming.",
      hasLiveKey: true,
      deps,
    });
    assert.equal(first.verdict, "AUTO_READY");
    assert.equal(first.auditResult?.passed, true);
    assert.equal(first.matchedRules.length, 1);
    assert.equal(first.providerTrace.cached, false);

    const second = await verifyBillDisputePipeline({
      principalKey: "test:4",
      taskId: "t_bill_1",
      taskRevision: 1,
      extractedDoc: SAMPLE_DOC,
      userClaimText: "My bill total is Rs. 4,299. I dispute Rs. 2,400 roaming.",
      hasLiveKey: true,
      deps,
    });
    assert.equal(second.providerTrace.cached, true);
    assert.equal(retrieveCalls, 1);
  });

  await test("Provider failure degrades safely without inventing passed audit", async () => {
    const res = await verifyBillDisputePipeline({
      principalKey: "test:5",
      extractedDoc: SAMPLE_DOC,
      userClaimText: "My bill total is Rs. 4,299.",
      hasLiveKey: true,
      deps: {
        retrieve: async () => {
          throw new Error("503 upstream down");
        },
        prismGate: async () => {
          throw new Error("503 upstream down");
        },
      },
    });
    assert.equal(res.verdict, "CLARIFY_REQUIRED");
    assert.equal(res.executionPacket, null);
    assert.equal(res.auditResult, null);
    assert.equal(res.providerTrace.degradedReason, "retrieval_unavailable");
  });

  console.log(`\nPhase 3 bill verification suite complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

void main();
