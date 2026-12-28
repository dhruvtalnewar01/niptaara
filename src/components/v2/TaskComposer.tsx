"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  FileText,
  Lock,
  Paperclip,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useNiptaaraLanguage } from "@/components/layout/LanguageContext";
import { t } from "@/lib/i18n/messages";
import { useNiptaaraV2 } from "@/components/v2/V2WorkspaceProvider";
import { VoiceCaptureBar } from "@/components/v2/VoiceCaptureBar";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4.0 MB

interface ExamplePrompt {
  id: string;
  label: string;
  subtitle: string;
  tagColor: string;
  text: string;
}

const EXAMPLE_PROMPTS: readonly ExamplePrompt[] = [
  {
    id: "start",
    label: "I only have five minutes",
    subtitle: "An errand, a presentation, a call and a community event",
    tagColor: "bg-[#1749C6]",
    text: "Collect a parcel. Prepare a presentation on rainwater harvesting. Call Dad. Plan a school fair.",
  },
  {
    id: "daily",
    label: "Make time for everyday things",
    subtitle: "Family, groceries, a trip and a walk",
    tagColor: "bg-[#047857]",
    text: "Call Mum tomorrow. Buy milk, rice and eggs. Pack for my trip. Go for a walk tonight.",
  },
  {
    id: "home",
    label: "Get a few things off my mind",
    subtitle: "Repairs, paperwork, writing and a new skill",
    tagColor: "bg-[#2563EB]",
    text: "Book a plumber. Renew my passport. Write a newsletter. Practice guitar for ten minutes.",
  },
  {
    id: "j1-backlog",
    label: "Plan a busy day",
    subtitle: "Presentation tomorrow + Mira quote + bill + internship + dentist",
    tagColor: "bg-[#2563EB]",
    text: "Kal presentation deni hai. Mira ko quotation bhejna hai, bill check karna hai, internship apply karni hai aur dentist ka appointment lena hai.",
  },
  {
    id: "j2-study",
    label: "Start a stuck assignment",
    subtitle: "5-slide outline + first 5-minute action",
    tagColor: "bg-[#059669]",
    text: "Tomorrow I need to present on rainwater harvesting. I haven't started.",
  },
  {
    id: "j3-quote",
    label: "Work out a client quote",
    subtitle: "3 posters at ₹1,250 each, ₹250 off order",
    tagColor: "bg-[#0D9488]",
    text: "Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order.",
  },
  {
    id: "j4-bill",
    label: "Investigate a broadband bill",
    subtitle: "Check line charges, draft complaint & track reply",
    tagColor: "bg-[#D97706]",
    text: "Check my Airtel broadband bill total ₹4,299. I want to dispute ₹2,400 roaming and ₹244.07 add-on charges.",
  },
  {
    id: "j5-rehearsal",
    label: "Practise a difficult conversation",
    subtitle: "3-turn rehearsal for an interview or customer call",
    tagColor: "bg-[#E11D48]",
    text: "Practise a customer call to explain a revised project timeline and confirm the next milestone.",
  },
  {
    id: "j6-share",
    label: "Delegate one task privately",
    subtitle: "Share meeting agenda with Riya while keeping bank call private",
    tagColor: "bg-[#7C3AED]",
    text: "Ask Riya to prepare our meeting agenda and remind me to call the bank.",
  },
];

export interface TaskComposerProps {
  onSubmitCapture?: (text: string) => void;
  submitLabel?: string;
  submitting?: boolean;
  compact?: boolean;
}

export function TaskComposer({
  onSubmitCapture,
  submitLabel,
  submitting = false,
  compact = false,
}: TaskComposerProps) {
  const router = useRouter();
  const { languageCode } = useNiptaaraLanguage();
  const {
    composerDraft,
    setComposerDraft,
    pendingAttachment,
    setPendingAttachment,
    activeSpace,
  } = useNiptaaraV2();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composingRef = useRef(false);
  const submitLockRef = useRef(false);
  const picker = useRef<HTMLDivElement>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // An uncontrolled field keeps keystrokes made while the JS bundle downloads.
  // Adopt that value on the first commit, then mirror external edits before paint.
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const field = textareaRef.current;
    if (!field) return;
    if (!mounted.current) {
      mounted.current = true;
      window.dispatchEvent(new Event("niptaara:ready"));
      if (field.value && field.value !== composerDraft) {
        setComposerDraft(field.value);
        return;
      }
    }
    if (!composingRef.current && field.value !== composerDraft) field.value = composerDraft;
  }, [composerDraft, setComposerDraft]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
    ];
    if (!allowed.includes(file.type) && !/\.(pdf|png|jpe?g|webp)$/i.test(file.name)) {
      setFileError("Please attach a PDF, PNG, or JPEG file.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setFileError(
        `File is ${(file.size / (1024 * 1024)).toFixed(2)} MB. Maximum upload size is 4.0 MB.`
      );
      e.target.value = "";
      return;
    }

    setPendingAttachment({
      file,
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type || "application/pdf",
    });
    e.target.value = "";
  };

  React.useEffect(() => {
    if (!examplesOpen) return;
    const menu = picker.current?.querySelector<HTMLElement>('[role="menu"]');
    if (menu && menu.getBoundingClientRect().bottom > window.innerHeight - 80) {
      menu.scrollIntoView({block:"center", behavior:"instant"});
    }
    function outside(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) setExamplesOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setExamplesOpen(false);
        picker.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [examplesOpen]);

  const handleSort = () => {
    if (submitLockRef.current || submitting) return;
    const rawCurrent = textareaRef.current?.value ?? composerDraft;
    const trimmed = rawCurrent.trim();
    if (!trimmed && !pendingAttachment) return;
    if (rawCurrent !== composerDraft) {
      setComposerDraft(rawCurrent);
    }
    if (onSubmitCapture) {
      onSubmitCapture(trimmed || `Inspect attached document ${pendingAttachment?.name ?? ""}`);
      return;
    }
    submitLockRef.current = true;
    router.push("/assistant");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composingRef.current) return;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSort();
    }
  };

  const isPrivateSpace = activeSpace.kind === "personal";

  return (
    <section
      aria-label="Task composer"
      className="v2-composer v2-accent-sapphire"
    >
      {!compact && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h1 className="v2-page-title">{t(languageCode, "composerHeading")}</h1>
          <span
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#64748B]"
            title={
              isPrivateSpace
                ? "New notes start private in your Personal space."
                : `Notes start private in Personal. You choose what to share to ${activeSpace.name}.`
            }
          >
            {isPrivateSpace ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Users className="h-3.5 w-3.5" />
            )}
            <span>{t(languageCode, "privateBadge")}</span>
          </span>
        </div>
      )}

      <label htmlFor="niptaara-task-composer-input" className="sr-only">
        {t(languageCode, "composerHeading")}
      </label>
      <textarea
        ref={textareaRef}
        onFocus={() => { if (!onSubmitCapture) router.prefetch("/assistant"); }}
        id="niptaara-task-composer-input"
        defaultValue={composerDraft}
        onInput={(e) => setComposerDraft(e.currentTarget.value)}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          setComposerDraft(e.currentTarget.value);
        }}
        onKeyDown={handleKeyDown}
        rows={compact ? 3 : 4}
        placeholder={t(languageCode, "composerPlaceholder")}
        className="w-full resize-y border-0 bg-transparent p-0 text-[16px] leading-relaxed text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
      />

      {/* Pending attachment preview */}
      {pendingAttachment && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#BFDBFE] bg-[#EFF6FF]/80 px-3.5 py-2.5 text-[13px]">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            <span className="truncate font-semibold text-[#0F172A]">
              {pendingAttachment.name}
            </span>
            <span className="text-[#475569] shrink-0">
              ({(pendingAttachment.sizeBytes / 1024).toFixed(0)} KB)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-[#475569]">
              Read only when you run extraction.
            </span>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label="Remove attached file"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-[#475569] hover:bg-white hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {fileError && (
        <div
          role="alert"
          className="mt-2 flex items-center gap-2 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[13px] text-[#B91C1C]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{fileError}</span>
        </div>
      )}

      {/* Voice capture strip */}
      <div className="mt-3 border-t border-[#E2E8F0]/80 pt-3">
        <VoiceCaptureBar
          locale={languageCode}
          currentText={composerDraft}
          onTranscript={(transcript) => {
            const next = composerDraft.trim()
              ? `${composerDraft.trim()} ${transcript}`
              : transcript;
            setComposerDraft(next);
          }}
          onAppendText={(combined) => setComposerDraft(combined)}
        />
      </div>

      {/* Bottom Action Bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E2E8F0]/80 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="v2-btn-secondary"
          >
            <Paperclip className="h-4 w-4 text-[#0D9488]" />
            <span>{t(languageCode, "attachFile")}</span>
          </button>

          {/* Try an Example Picker */}
          <div ref={picker} className="sm:relative">
            <button
              type="button"
              onClick={() => setExamplesOpen((prev) => !prev)}
              aria-expanded={examplesOpen}
              className="v2-btn-secondary"
            >
              <Sparkles className="h-4 w-4 text-[#7C3AED]" />
              <span>{t(languageCode, "tryExample")}</span>
              <ChevronDown className="h-3.5 w-3.5 text-[#475569]" />
            </button>

            {examplesOpen && (
              <div
                role="menu"
                className="v2-panel absolute left-0 top-full z-30 w-full sm:top-[calc(100%+8px)] sm:w-[300px] max-h-[48vh] overflow-y-auto p-2 shadow-xl"
              >
                <div className="px-2.5 py-1.5 text-[12px] font-medium text-[#475569]">
                  Fills the text box. Nothing is sent until you click Sort.
                </div>
                {EXAMPLE_PROMPTS.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setComposerDraft(ex.text);
                      setExamplesOpen(false);
                    }}
                    className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-all hover:bg-[#EFF6FF]/80 hover:translate-x-0.5"
                  >
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${ex.tagColor}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-[#0F172A]">
                        {ex.label}
                      </span>
                      <span className="block text-[12px] text-[#475569]">{ex.subtitle}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {composerDraft.trim().length > 0 && (
            <button
              type="button"
              onClick={() => setComposerDraft("")}
              className="inline-flex min-h-[44px] items-center rounded-[10px] px-2.5 text-[13px] font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            >
              Clear
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleSort}
          disabled={submitting || (!composerDraft.trim() && !pendingAttachment)}
          className="v2-btn-primary"
        >
          <span>{submitLabel ?? t(languageCode, "sortMyTasks")}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
