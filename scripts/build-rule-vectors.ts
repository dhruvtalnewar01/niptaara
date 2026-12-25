import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import type { StatutoryRule, StatutoryRuleVector } from "../src/types/case";

const EXPECTED_EMBEDDING_DIMS = 768;

function loadEnvFallback(): void {
  if (process.env.SARVAM_API_KEY?.trim()) {
    return;
  }

  const candidateFiles = [".env.local", ".env"];
  for (const fileName of candidateFiles) {
    const filePath = path.resolve(process.cwd(), fileName);
    if (!fs.existsSync(filePath)) continue;

    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const eqIndex = trimmed.indexOf("=");
      if (eqIndex <= 0) continue;

      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (!(key in process.env) || !process.env[key]?.trim()) {
        process.env[key] = value;
      }
    }

    if (process.env.SARVAM_API_KEY?.trim()) {
      return;
    }
  }
}

function assertValidRule(rule: unknown, index: number): asserts rule is StatutoryRule {
  if (!rule || typeof rule !== "object") {
    throw new Error(`Rule at index ${index} is not an object.`);
  }
  const r = rule as Record<string, unknown>;
  if (
    typeof r.ruleId !== "string" ||
    typeof r.authority !== "string" ||
    typeof r.title !== "string" ||
    typeof r.clauseText !== "string" ||
    !Array.isArray(r.requiredFields) ||
    !Array.isArray(r.evidenceChecklist) ||
    typeof r.escalationWindowDays !== "number"
  ) {
    throw new Error(`Rule at index ${index} is missing required StatutoryRule fields.`);
  }
}

async function main(): Promise<void> {
  loadEnvFallback();

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "SARVAM_API_KEY is not set in environment, .env.local, or .env."
    );
  }

  const sourcePath = path.resolve(process.cwd(), "data", "rules_source.json");
  const outputPath = path.resolve(process.cwd(), "data", "rules_vectors.json");

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }

  const parsed: unknown = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("data/rules_source.json must contain a non-empty JSON array.");
  }

  const rules: StatutoryRule[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const item: unknown = parsed[i];
    assertValidRule(item, i);
    rules.push(item);
  }

  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.sarvam.ai/v2",
  });

  const inputs = rules.map(
    (rule) => `title: ${rule.authority} ${rule.title} | text: ${rule.clauseText}`
  );

  console.log(`Embedding ${rules.length} statutory rules using embeddinggemma-2...`);

  const response = await client.embeddings.create({
    model: "embeddinggemma-2",
    input: inputs,
  });

  if (!response.data || response.data.length !== rules.length) {
    throw new Error(
      `Expected ${rules.length} embeddings, received ${response.data?.length ?? 0}.`
    );
  }

  const sortedData = [...response.data].sort((a, b) => a.index - b.index);

  const vectors: StatutoryRuleVector[] = rules.map((rule, idx) => {
    const item = sortedData[idx];
    if (!item || item.index !== idx) {
      throw new Error(`Embedding index mismatch at position ${idx}.`);
    }
    const embedding = item.embedding;
    if (embedding.length !== EXPECTED_EMBEDDING_DIMS) {
      throw new Error(
        `Rule ${rule.ruleId} returned ${embedding.length} dims (expected ${EXPECTED_EMBEDDING_DIMS}).`
      );
    }
    for (let j = 0; j < embedding.length; j += 1) {
      if (!Number.isFinite(embedding[j])) {
        throw new Error(`Non-finite embedding float in rule ${rule.ruleId} at dim ${j}.`);
      }
    }

    return {
      ...rule,
      embedding,
    };
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(vectors, null, 2)}\n`, "utf8");

  console.log(
    `Successfully wrote ${vectors.length} rule vectors (${EXPECTED_EMBEDDING_DIMS}-dim) to ${outputPath}`
  );
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Failed to build rule vectors: ${message}`);
  process.exit(1);
});
