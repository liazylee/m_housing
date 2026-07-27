"use client";

import { useEffect, useState } from "react";
import { messages, type Lang } from "@/lib/i18n";

// Language state for pages outside page.tsx's I18nContext (login/register).
// Shares the same localStorage key as the main workbench.
export function useLang() {
  const [lang, setLang] = useState<Lang>("en");

  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored === "en" || stored === "zh") setLang(stored);
  }, []);

  function toggle() {
    const next: Lang = lang === "en" ? "zh" : "en";
    setLang(next);
    window.localStorage.setItem("lang", next);
  }

  return { lang, t: messages[lang], toggle };
}
