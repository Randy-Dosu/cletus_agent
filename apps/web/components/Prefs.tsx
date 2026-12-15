"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isLang, translate, type Lang, type TranslationKey } from "@/lib/i18n";

type Theme = "system" | "light" | "dark";

interface PrefsValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  /** Polite screen-reader announcement for status changes and new replies. */
  announce: (message: string) => void;
  /** Whether browser SpeechRecognition is available (dictation). */
  speechSupported: boolean | null;
  /** Read-aloud setting (off by default). */
  readAloud: boolean;
  setReadAloud: (v: boolean) => void;
  /** Spoken language: en, es or auto. */
  spokenLang: "en" | "es" | "auto";
  setSpokenLang: (v: "en" | "es" | "auto") => void;
}

const PrefsContext = createContext<PrefsValue | null>(null);

function readStored<T extends string>(key: string, allowed: (v: string) => boolean, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw && allowed(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readStored<Lang>("cletus.lang", isLang, "en"));
  const [theme, setThemeState] = useState<Theme>(() => readStored<Theme>("cletus.theme", (v) => v === "system" || v === "light" || v === "dark", "system"));
  const [announcement, setAnnouncement] = useState("");
  const [speechSupported, setSpeechSupported] = useState<boolean | null>(null);
  const [readAloud, setReadAloudState] = useState(false);
  const [spokenLang, setSpokenLangState] = useState<"en" | "es" | "auto">("auto");
  const announceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      setReadAloudState(window.localStorage.getItem("cletus.readAloud") === "1");
      const sl = window.localStorage.getItem("cletus.spokenLang");
      if (sl === "en" || sl === "es" || sl === "auto") setSpokenLangState(sl);
    } catch {
      /* storage unavailable */
    }
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem("cletus.lang", lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  useEffect(() => {
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("cletus.theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  const applyProfileLang = useCallback((remote: string) => {
    // First visit in this browser: honour the saved account language (the sidebar switch overrides it).
    try {
      if (!window.localStorage.getItem("cletus.lang") && isLang(remote)) setLangState(remote);
    } catch {
      /* ignore */
    }
  }, []);

  // Expose for layouts that know the signed-in user's saved language.
  useEffect(() => {
    (window as unknown as { __cletusApplyProfileLang?: (l: string) => void }).__cletusApplyProfileLang = applyProfileLang;
    return () => {
      delete (window as unknown as { __cletusApplyProfileLang?: (l: string) => void }).__cletusApplyProfileLang;
    };
  }, [applyProfileLang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem("cletus.lang", l);
    } catch {
      /* ignore */
    }
  }, []);

  const setTheme = useCallback((tm: Theme) => setThemeState(tm), []);
  const setReadAloud = useCallback((v: boolean) => {
    setReadAloudState(v);
    try {
      window.localStorage.setItem("cletus.readAloud", v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);
  const setSpokenLang = useCallback((v: "en" | "es" | "auto") => {
    setSpokenLangState(v);
    try {
      window.localStorage.setItem("cletus.spokenLang", v);
    } catch {
      /* ignore */
    }
  }, []);

  const announce = useCallback((message: string) => {
    setAnnouncement("");
    if (announceTimer.current) clearTimeout(announceTimer.current);
    announceTimer.current = setTimeout(() => setAnnouncement(message), 30);
  }, []);

  const t = useCallback((key: TranslationKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);

  const value = useMemo<PrefsValue>(
    () => ({ lang, setLang, theme, setTheme, t, announce, speechSupported, readAloud, setReadAloud, spokenLang, setSpokenLang }),
    [lang, setLang, theme, setTheme, t, announce, speechSupported, readAloud, setReadAloud, spokenLang, setSpokenLang],
  );

  return (
    <PrefsContext.Provider value={value}>
      {children}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
    </PrefsContext.Provider>
  );
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePrefs must be used inside PrefsProvider");
  return ctx;
}
