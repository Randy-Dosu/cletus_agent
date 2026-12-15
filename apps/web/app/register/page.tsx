"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthLangSwitch, AuthShell, AuthTitle } from "@/components/AuthShell";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import type { RegisterOwnerInput } from "@cletus/core";
import { buildRegistrationPayload } from "@/lib/registration";

function RegisterForm() {
  return (
    <AuthShell maxWidth={440}>
      <RegisterInner />
    </AuthShell>
  );
}

function RegisterInner() {
  const router = useRouter();
  const { t, lang } = usePrefs();
  const [form, setForm] = useState<RegisterOwnerInput>({ displayName: "", email: "", password: "", language: "en", timezone: "UTC" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildRegistrationPayload(form)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || pageLabel("Could not create account", lang));
        return;
      }
      router.push("/login?registered=1");
    } catch {
      setError(pageLabel("The service did not respond. Try again.", lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AuthTitle>{t("auth.createOwner")}</AuthTitle>
      <p className="auth-sub">
        {pageLabel("The first account owns the workspace. Invited trusted users join through an invitation link instead.", lang)}
      </p>
      <form onSubmit={submit}>
        <div className="field"><label htmlFor="name">{t("settings.displayName")}</label><input id="name" autoComplete="name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required /></div>
        <div className="field"><label htmlFor="email">{t("auth.email")}</label><input id="email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
        <div className="field"><label htmlFor="password">{t("auth.password")} ({lang === "es" ? "mín. 8 caracteres" : "min 8 characters"})</label><input id="password" type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field grow">
            <label htmlFor="lang">{t("common.language")}</label>
            <select id="lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value === "es" ? "es" : "en" })}>
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </div>
          <div className="field grow">
            <label htmlFor="tz">{t("settings.timezone")}</label>
            <input id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          </div>
        </div>
        {error && <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? pageLabel("Creating…", lang) : t("auth.createOwner")}</button>
      </form>
      <div className="auth-meta-row">
        <a href="/login" className="btn-link">{t("auth.title")}</a>
        <AuthLangSwitch />
      </div>
    </>
  );
}

export default function RegisterPage() {
  return <RegisterForm />;
}
