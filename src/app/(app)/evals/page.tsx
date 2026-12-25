"use client";

import React from "react";
import BenchmarkDashboard from "@/components/evals/BenchmarkDashboard";

export default function EvalsPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 space-y-6">
      <header>
        <h1 className="text-[clamp(1.65rem,2.4vw,2.15rem)] font-bold tracking-[-0.025em] text-[#0F172A] leading-[1.15]">
          Verification &amp; Language Benchmarks
        </h1>
        <p className="mt-1 text-sm text-[#334155]">
          Live reproducible evaluation over 30 stratified consumer dispute cases
          and 10 Indian native-script speech pipelines.
        </p>
      </header>

      <BenchmarkDashboard />
    </div>
  );
}
