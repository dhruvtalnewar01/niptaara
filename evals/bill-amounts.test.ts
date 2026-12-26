import assert from "node:assert/strict";
import { test } from "node:test";
import fixtures from "./cases.json";
import { verifyCrossModalDiscrepancies } from "../src/lib/domain/diff-verifier";
import type { ExtractedDoc } from "../src/types/case";

const bill: ExtractedDoc = {
  ...(fixtures[0].extractedDoc as ExtractedDoc),
  billedAmountInr: 4299,
  lineItems: [
    { description: "Plan", amountInr: 999 },
    { description: "Roaming", amountInr: 2400 },
    { description: "VAS", amountInr: 244.07 },
    { description: "Tax", amountInr: 655.93 },
  ],
};

// A partial dispute may need its own review even when the total agrees.
const checks: [string, boolean][] = [
  ["My bill total is Rs. 4,299.", false],
  ["My bill total is Rs. 5,299.", true],
  ["My bill total is Rs. 999.", true],
  ["I dispute the Rs. 999 plan charge.", false],
  ["My bill total is Rs. 4,299. I dispute Rs. 3,120.18 including tax.", false],
  ["मेरा कुल बिल ₹५२९९ है।", true],
  ["मेरा कुल बिल 5299 रुपये है।", true],
  ["My total is Rs. 4,300.", true],
  ["My total is Rs. 4,299. Last month it was Rs. 1,178.82.", false],
];

for (const [text, expectedMismatch] of checks) {
  test(text, () => {
    const flags = verifyCrossModalDiscrepancies(bill, text);
    assert.equal(flags.some(flag => flag.code === "AMOUNT_MISMATCH"), expectedMismatch);
  });
}
