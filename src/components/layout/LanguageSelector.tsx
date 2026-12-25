"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Languages } from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";

export function LanguageSelector() {
  const { languageCode, setLanguageCode } = useNiptaaraLanguage();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const selected =
    INDIC_LANGUAGES.find((item) => item.code === languageCode) ??
    INDIC_LANGUAGES[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleSelect = (code: IndicLangCode) => {
    setLanguageCode(code);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Select workspace language"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="glass-btn-secondary inline-flex h-9 items-center gap-2 rounded-[6px] px-2.5 sm:px-3 text-[13px] font-medium text-[#0F172A]"
      >
        <Languages
          className="relative z-[1] h-4 w-4 shrink-0 text-[#0F4C81]"
          strokeWidth={1.75}
        />
        <span className="relative z-[1] max-w-[120px] sm:max-w-none truncate">
          {selected.nativeName} · {selected.englishName}
        </span>
        <ChevronDown
          className={`relative z-[1] h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Indian language options"
          className="absolute right-0 z-50 mt-1.5 w-[248px] rounded-[6px] border border-slate-200/90 bg-white/90 p-1 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,1),0_18px_40px_-10px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,76,129,0.08)]"
        >
          <div className="max-h-[320px] overflow-y-auto space-y-0.5">
            {INDIC_LANGUAGES.map((lang) => {
              const isSelected = lang.code === selected.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(lang.code)}
                  className={`glass-nav-pill flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-[13px] ${
                    isSelected
                      ? "bg-[#EFF6FF]/90 font-semibold text-[#0F4C81]"
                      : "font-medium text-[#334155]"
                  }`}
                >
                  <span className="relative z-[1] flex items-center gap-2 truncate">
                    <span className="truncate">
                      {lang.nativeName} · {lang.englishName}
                    </span>
                  </span>
                  <span className="relative z-[1] flex shrink-0 items-center gap-1.5">
                    <span className="tabular-mono text-[11px] font-medium text-[#64748B]">
                      {lang.code}
                    </span>
                    {isSelected && (
                      <Check
                        className="h-3.5 w-3.5 text-[#0F4C81]"
                        strokeWidth={1.75}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
