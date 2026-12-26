#!/usr/bin/env node
/**
 * Portable hero and landing-layout lock check.
 * Verifies the four approved landing files against exact SHA-256 checksums
 * recorded at baseline commit 27e3266 (normalized to LF line endings).
 * Runs offline in any clean clone without private planning directories.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const APPROVED_CHECKSUMS = {
  "src/components/landing/HeroLanding.tsx":
    "c6578222a11878a81d51a3e8f4fcdac211e44396fedf210d34a3d2369ebc6ac5",
  "src/app/layout.tsx":
    "e30e7102d1e394a06aecd1e39dc5a5b0ff0b08bf318cb47712bce2d91ec190c4",
  "src/app/(landing)/landing.css":
    "6ff73a55b7f35fb6534e6fd1124682eefebeae31f428135f92c8b9efc4ad8607",
  "src/app/(landing)/page.tsx":
    "a11e9bb9b0e15103062628a0a083387e60581440cfd950f61228bf832264cc75",
};

const root = process.cwd();
let failures = 0;

for (const [relPath, expectedHash] of Object.entries(APPROVED_CHECKSUMS)) {
  const fullPath = path.join(root, relPath);
  if (!fs.existsSync(fullPath)) {
    console.error(`FAIL missing ${relPath}`);
    failures += 1;
    continue;
  }
  const normalized = fs.readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
  const actualHash = crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
  if (actualHash !== expectedHash) {
    console.error(`FAIL checksum mismatch for ${relPath}`);
    console.error(`  expected: ${expectedHash}`);
    console.error(`  actual:   ${actualHash}`);
    failures += 1;
  } else {
    console.log(`PASS ${relPath}`);
  }
}

if (failures > 0) {
  process.exit(1);
}
console.log("All 4 locked hero files match approved baseline checksums.");
