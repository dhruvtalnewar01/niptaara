"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { IndicLangCode } from "@/types/case";

interface LanguageContextValue {
  languageCode: IndicLangCode;
  setLanguageCode: (code: IndicLangCode) => void;
}

const STORAGE_KEY = "niptaara_preferred_language";
const VALID_LANGS = new Set<IndicLangCode>([
  "hi-IN",
  "mr-IN",
  "ta-IN",
  "te-IN",
  "kn-IN",
  "ml-IN",
  "bn-IN",
  "gu-IN",
  "pa-IN",
  "od-IN",
  "en-IN",
]);

const LanguageContext = createContext<LanguageContextValue>({
  languageCode: "en-IN",
  setLanguageCode: () => {},
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [languageCode, setLanguageCodeState] = useState<IndicLangCode>("en-IN");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as IndicLangCode | null;
      if (saved && VALID_LANGS.has(saved)) {
        setLanguageCodeState(saved);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setLanguageCode = (code: IndicLangCode) => {
    setLanguageCodeState(code);
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // Ignore storage access restrictions
    }
  };

  return (
    <LanguageContext.Provider value={{ languageCode, setLanguageCode }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useNiptaaraLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
