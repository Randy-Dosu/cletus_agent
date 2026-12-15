"use client";
import { useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { AuthLangSwitch, AuthShell, AuthTitle } from "@/components/AuthShell";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";

function InviteForm() {
  return (
    <AuthShell maxWidth={440}>
      <InviteInner />
    </AuthShell>
  );
}

function InviteInner() {
  const router = useRouter();
  const params = useParams<{ token: string }>();
  const { t, lang } = usePrefs();
  const [form, setForm] = useState({ displayName: "", password: "", language: "en", timezone: "UTC" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/accept-invite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, token: params.token }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || pageLabel("Could not accept invitation", lang));
      return;
    }
    router.push("/login");
  }

  return (
    <>
      <AuthTitle>{pageLabel("Accept invitation", lang)}</AuthTitle>
      <p className="auth-sub">
        {pageLabel("You were invited as a trusted user. You will have your own account and only see data explicitly shared with you.", lang)}
      </p>
      <form onSubmit={submit}>
        <div className="field"><label htmlFor="name">{t("settings.displayName")}</label><input id="name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required /></div>
        <div className="field"><label htmlFor="password">{t("auth.password")} ({lang === "es" ? "mín. 8 caracteres" : "min 8 characters"})</label><input id="password" type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field grow">
            <label htmlFor="lang">{t("common.language")}</label>
            <select id="lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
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
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? pageLabel("Joining…", lang) : pageLabel("Join workspace", lang)}</button>
      </form>
      <div className="auth-meta-row">
        <a href="/login" className="btn-link">{t("auth.title")}</a>
        <AuthLangSwitch />
      </div>
    </>
  );
}

export default function AcceptInvitePage() {
  return <InviteForm />;
}
