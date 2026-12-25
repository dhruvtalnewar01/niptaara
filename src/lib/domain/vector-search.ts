import fs from "node:fs";
import path from "node:path";
import type {
  DocumentCategory,
  RegulatoryAuthority,
  StatutoryRuleMatch,
  StatutoryRuleVector,
} from "@/types/case";

const CATEGORY_AUTHORITY_BOOST = 0.06;

const CATEGORY_TO_AUTHORITY: Record<DocumentCategory, RegulatoryAuthority | null> = {
  telecom_bill: "TRAI",
  bank_statement: "RBI",
  insurance_claim: "IRDAI",
  notice: "CPA_2019",
  utility_bill: "CPA_2019",
  other: null,
};

let cachedRuleVectors: StatutoryRuleVector[] | null = null;

function isValidRuleVector(item: unknown): item is StatutoryRuleVector {
  if (!item || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.ruleId === "string" &&
    typeof r.authority === "string" &&
    typeof r.title === "string" &&
    typeof r.clauseText === "string" &&
    Array.isArray(r.requiredFields) &&
    Array.isArray(r.evidenceChecklist) &&
    typeof r.escalationWindowDays === "number" &&
    Array.isArray(r.embedding) &&
    r.embedding.length > 0
  );
}

function loadRuleVectors(): StatutoryRuleVector[] {
  if (cachedRuleVectors && cachedRuleVectors.length > 0) {
    return cachedRuleVectors;
  }

  const filePath = path.resolve(process.cwd(), "data", "rules_vectors.json");
  if (!fs.existsSync(filePath)) {
    return [];
  }

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const valid = parsed.filter(isValidRuleVector);
    if (valid.length > 0) {
      cachedRuleVectors = valid;
    }
    return valid;
  } catch {
    return [];
  }
}

function computeCosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normASq = 0;
  let normBSq = 0;

  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) {
      return 0;
    }
    dot += va * vb;
    normASq += va * va;
    normBSq += vb * vb;
  }

  const denom = Math.sqrt(normASq) * Math.sqrt(normBSq);
  if (denom <= 0 || !Number.isFinite(denom)) {
    return 0;
  }

  return dot / denom;
}

/**
 * Computes cosine similarity against static pre-embedded statutory clauses
 * in `data/rules_vectors.json` with a gentle authority prior boost.
 */
export function searchRulesByEmbedding(
  queryEmbedding: number[],
  topK = 3,
  categoryHint?: DocumentCategory
): StatutoryRuleMatch[] {
  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) {
    return [];
  }

  const limit = Math.max(1, Math.floor(topK));
  const vectors = loadRuleVectors();
  if (vectors.length === 0) {
    return [];
  }

  const preferredAuthority = categoryHint
    ? CATEGORY_TO_AUTHORITY[categoryHint]
    : null;

  const scored: StatutoryRuleMatch[] = vectors.map((rule) => {
    const cosine = computeCosineSimilarity(queryEmbedding, rule.embedding);
    const boost =
      preferredAuthority && rule.authority === preferredAuthority
        ? CATEGORY_AUTHORITY_BOOST
        : 0;
    const adjustedScore = Math.min(1, Math.max(-1, cosine + boost));

    return {
      ruleId: rule.ruleId,
      authority: rule.authority,
      title: rule.title,
      clauseText: rule.clauseText,
      requiredFields: rule.requiredFields,
      evidenceChecklist: rule.evidenceChecklist,
      similarityScore: Number(adjustedScore.toFixed(6)),
    };
  });

  scored.sort((a, b) => b.similarityScore - a.similarityScore);
  return scored.slice(0, limit);
}
