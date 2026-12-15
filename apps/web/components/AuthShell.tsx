"use client";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { BrandMark } from "@/components/BrandMark";

function LangSwitch() {
  const { lang, setLang } = usePrefs();
  return (
    <span className="lang-switch" role="group" aria-label="Language / Idioma">
      <button type="button" className="lang-btn" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
      <span aria-hidden="true">·</span>
      <button type="button" className="lang-btn" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button>
    </span>
  );
}

export function AuthLangSwitch() {
  return <LangSwitch />;
}

/**
 * Centred card on the page background for sign-in, MFA, registration and invitation screens
 * (design spec p.10: brand mark + title, subtitle, fields, primary full-width button,
 * forgot-password link and language switch, hint about the next step).
 */
export function AuthShell({ children, maxWidth = 400 }: { children: React.ReactNode; maxWidth?: number }) {
  return (
    <PrefsProvider>
      <main className="auth-screen">
        <div className="auth-card" style={{ maxWidth }}>
          {children}
        </div>
        <p className="auth-foot">
          <a href="/privacy">Privacy</a> · <a href="/security">Security</a> · <a href="/status">Status</a>
        </p>
      </main>
    </PrefsProvider>
  );
}

export function AuthTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-title-row">
      <BrandMark />
      <h1 className="auth-title">{children}</h1>
    </div>
  );
}
