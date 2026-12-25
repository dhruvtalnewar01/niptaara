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
    <div className="mx-auto max-w-[1200px] px-4 py-7 sm:px-6 space-y-6">
      <header className="space-y-1.5">
        <span className="glass-badge badge-iris px-2.5 py-0.5 font-mono text-[11px] font-semibold">
          Reproducible Verification Suite
        </span>
        <h1 className="text-[clamp(1.75rem,2.6vw,2.3rem)] font-bold tracking-[-0.03em] text-[#0F172A] leading-[1.12]">
          Verification &amp; Language Benchmarks
        </h1>
        <p className="text-sm text-[#475569]">
          30-case deterministic routing/diff benchmark and live 10-language
          Mayura + Bulbul v4 Flash API verification.
        </p>
      </header>

      <BenchmarkDashboard initialSnapshot={initialSnapshot} />
    </div>
  );
}
