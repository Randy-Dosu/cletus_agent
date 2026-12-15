"use client";
import Link from "next/link";
import { Lock, ShieldCheck, Volume2 } from "lucide-react";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { pageLabel } from "@/lib/page-labels";
import { BrandMark } from "@/components/BrandMark";

function Landing() {
  const { t, lang } = usePrefs();
  return (
    <main className="public-hero container" style={{ maxWidth: 1120, margin: "0 auto" }}>
      <header className="row between" style={{ paddingTop: 12, marginBottom: 48 }}>
        <span className="brand-row" style={{ padding: 0 }}>
          <BrandMark />
          <span className="brand-name">Cletus</span>
        </span>
        <nav className="row" style={{ gap: 8 }} aria-label={lang === "es" ? "Sitio" : "Site"}>
          <Link href="/security" className="btn btn-ghost btn-sm">{pageLabel("Security", lang)}</Link>
          <Link href="/privacy" className="btn btn-ghost btn-sm">{pageLabel("Privacy", lang)}</Link>
          <Link href="/login" className="btn btn-primary btn-sm">{t("public.signIn")}</Link>
        </nav>
      </header>

      <section style={{ maxWidth: 720 }}>
        <p className="phase" style={{ marginBottom: 10 }}>{pageLabel("Private assistant", lang)}</p>
        <h1 style={{ fontSize: "clamp(2rem, 5vw, 3rem)", lineHeight: 1.1, letterSpacing: "-0.02em", margin: "0 0 14px" }}>
          {t("public.tagline")}
        </h1>
        <p className="muted" style={{ fontSize: 18, marginBottom: 24 }}>
          {t("auth.sub")}
        </p>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <Link href="/login" className="btn btn-primary btn-lg">{t("public.signIn")}</Link>
          <Link href="/app" className="btn btn-lg">{t("public.openWorkspace")}</Link>
        </div>
      </section>

      <section className="grid grid-3" style={{ marginTop: 56 }}>
        <div className="card">
          <Lock aria-hidden="true" style={{ color: "var(--primary)", marginBottom: 8 }} />
          <h3>{pageLabel("Private by default", lang)}</h3>
          <p className="muted small mb-0">
            {pageLabel("Private content pauses for a plain-language question that shows the exact text, the AI provider and when the request expires. Passwords and keys are never sent.", lang)}
          </p>
        </div>
        <div className="card">
          <ShieldCheck aria-hidden="true" style={{ color: "var(--ok)", marginBottom: 8 }} />
          <h3>{pageLabel("You stay in control", lang)}</h3>
          <p className="muted small mb-0">
            {pageLabel("Every task shows its plan and can be stopped. Actions on your calendar or email ask first. Activity records what left, what was blocked and what you approved.", lang)}
          </p>
        </div>
        <div className="card">
          <Volume2 aria-hidden="true" style={{ color: "var(--warn)", marginBottom: 8 }} />
          <h3>{pageLabel("Works quietly", lang)}</h3>
          <p className="muted small mb-0">
            {pageLabel("Quiet hours, a monthly budget ceiling and English and Spanish throughout. Alerts are short, generic on lock screens and never include private text.", lang)}
          </p>
        </div>
      </section>
    </main>
  );
}

export default function LandingPage() {
  return (
    <PrefsProvider>
      <Landing />
    </PrefsProvider>
  );
}
