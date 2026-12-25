import React from "react";
import { readFile } from "node:fs/promises";
import path from "node:path";
import BenchmarkDashboard, {
  type EvalSnapshotPayload,
} from "@/components/evals/BenchmarkDashboard";
import bundledSnapshot from "../../../../data/eval-snapshot.json";

export const dynamic = "force-dynamic";

async function loadEvalSnapshot(): Promise<EvalSnapshotPayload | null> {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "data", "eval-snapshot.json"),
      "utf8"
    );
    return JSON.parse(raw) as EvalSnapshotPayload;
  } catch {
    return (bundledSnapshot as EvalSnapshotPayload) ?? null;
  }
}

export default async function EvalsPage() {
  const initialSnapshot = await loadEvalSnapshot();

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 space-y-6">
      <header>
        <h1 className="text-[clamp(1.65rem,2.4vw,2.15rem)] font-bold tracking-[-0.025em] text-[#0F172A] leading-[1.15]">
          Verification &amp; Language Benchmarks
        </h1>
        <p className="mt-1 text-sm text-[#334155]">
          30-case deterministic routing/diff benchmark and live 10-language
          Mayura + Bulbul v4 Flash API verification.
        </p>
      </header>

      <BenchmarkDashboard initialSnapshot={initialSnapshot} />
    </div>
  );
}
