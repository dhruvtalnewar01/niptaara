import fs from "node:fs";
import path from "node:path";
import { runLanguageSmokeChecks } from "../evals/check-languages";
import { runDeterministicEvals } from "../evals/run-evals";
import type {
  EvalCaseResult,
  EvalSummary,
  LanguageHealthResult,
} from "../src/types/case";

export interface EvalSnapshotFile {
  executedAtIso: string;
  deterministicSummary: EvalSummary;
  caseResults: EvalCaseResult[];
  languageSummary: EvalSummary;
  languageResults: LanguageHealthResult[];
}

async function main(): Promise<void> {
  console.log("Running 30-case deterministic evals and live 10-language smoke suite...");
  const [det, langs] = await Promise.all([
    runDeterministicEvals(),
    runLanguageSmokeChecks(),
  ]);

  const passing = langs.filter(
    (r) => r.translateOk && r.nativeScriptValid && r.ttsOk && r.mp3HeaderValid
  ).length;
  const nowIso = new Date().toISOString();

  const snapshot: EvalSnapshotFile = {
    executedAtIso: nowIso,
    deterministicSummary: {
      ...det.summary,
      executedAtIso: nowIso,
      mode: "deterministic",
      languagesPassing: passing,
      totalLanguages: langs.length,
    },
    caseResults: det.results,
    languageSummary: {
      executedAtIso: nowIso,
      mode: "languages",
      totalCases: 0,
      fieldFidelityF1: 0,
      verdictAccuracy: 0,
      falseAutoSendRate: 0,
      contradictionCatchRate: 0,
      languagesPassing: passing,
      totalLanguages: langs.length,
    },
    languageResults: langs,
  };

  const outPath = path.resolve(process.cwd(), "data", "eval-snapshot.json");
  fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(
    `Saved verified eval snapshot to ${outPath} (F1=${det.summary.fieldFidelityF1}, Langs=${passing}/${langs.length})`
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
