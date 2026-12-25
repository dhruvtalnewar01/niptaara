"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import CaseLedgerTable from "@/components/cases/CaseLedgerTable";
import { deleteCase, listCases } from "@/lib/storage/case-store";
import type { NiptaaraCaseRecord } from "@/types/case";

export default function CasesPage() {
  const [cases, setCases] = useState<NiptaaraCaseRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadStoredCases = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await listCases();
      setCases(items);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStoredCases();
  }, [loadStoredCases]);

  const handleDeleteCase = async (id: string) => {
    await deleteCase(id);
    setCases((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-7 sm:px-6 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <span className="glass-badge badge-emerald px-2.5 py-0.5 font-mono text-[11px] font-semibold">
            Local Browser IndexedDB Ledger
          </span>
          <h1 className="text-[clamp(1.75rem,2.6vw,2.3rem)] font-bold tracking-[-0.03em] text-[#0F172A] leading-[1.12]">
            Saved Case Ledger
          </h1>
          <p className="text-sm text-[#475569]">
            Browser-persisted dispute cases, Prism routing verdicts, factual
            audit trails, and exportable escalation drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStoredCases()}
            className="glass-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0F4C81]" strokeWidth={1.75} />
            <span>Refresh</span>
          </button>
          <Link
            href="/workspace"
            className="glass-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            <span>Start New Case</span>
          </Link>
        </div>
      </header>

      <CaseLedgerTable
        cases={cases}
        isLoading={isLoading}
        onDeleteCase={handleDeleteCase}
      />
    </div>
  );
}
