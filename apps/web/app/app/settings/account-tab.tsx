"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrefs } from "@/components/Prefs";

interface Me {
  user: { id: string; email: string; displayName: string; language: string; timezone: string; role: string; mfaEnabled: boolean; deletionScheduledAt?: string | null };
}

export function AccountTab() {
  const { t, lang, setLang, theme, setTheme } = usePrefs();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState({ displayName: "", language: "en", timezone: "UTC" });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState("");
  const [disabling, setDisabling] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/me");
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.user) {
      setMe(data);
      setForm({ displayName: data.user.displayName, language: data.user.language, timezone: data.user.timezone });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    const res = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Save failed");
      return;
    }
    setMsg(t("settings.saved"));
    if (form.language === "en" || form.language === "es") setLang(form.language as "en" | "es");
    load();
  }

  async function startMfa() {
    setError(null);
    const res = await fetch("/api/auth/mfa/setup");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Could not start MFA setup");
      return;
    }
    setMfaSetup(data);
  }

  async function confirmMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/auth/mfa/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: mfaCode }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Verification failed");
      return;
    }
    setRecoveryCodes(data.recoveryCodes);
    setMfaSetup(null);
    setMfaCode("");
    load();
  }

  async function disableMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/auth/mfa/setup", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: disableCode }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Could not disable MFA");
      return;
    }
    setDisabling(false);
    setDisableCode("");
    setMsg(lang === "es" ? "MFA desactivada." : "MFA disabled.");
    load();
  }

  async function logout() {
    if (!window.confirm(t("auth.confirmSignOut"))) return;
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  if (!me) return <p className="muted">{t("common.loading")}</p>;

  return (
    <div className="col" style={{ gap: 16 }}>
      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}

      <section className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{t("settings.profileTitle")}</h3>
          <span className="badge">{me.user.role.replace("_", " ")}</span>
        </div>
        <form onSubmit={saveProfile}>
          <div className="field"><label htmlFor="dn">{t("settings.displayName")}</label><input id="dn" autoComplete="name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
          <div className="field"><label htmlFor="em">{t("auth.email")}</label><input id="em" value={me.user.email} disabled /></div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <div className="field grow">
              <label htmlFor="lang">{t("common.language")}</label>
              <select id="lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                <option value="en">English</option><option value="es">Español</option>
              </select>
            </div>
            <div className="field grow"><label htmlFor="tz">{t("settings.timezone")}</label><input id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></div>
          </div>
          <button className="btn btn-primary">{t("settings.saveProfile")}</button>
        </form>
      </section>

      <section className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{t("settings.mfaTitle")}</h3>
          <span className={`status ${me.user.mfaEnabled ? "status-ok" : "status-warn"}`}>{me.user.mfaEnabled ? t("settings.mfaOn") : t("settings.mfaOff")}</span>
        </div>
        <p className="muted small">{t("settings.mfaSub")}</p>
        {me.user.mfaEnabled ? (
          disabling ? (
            <form onSubmit={disableMfa} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <label htmlFor="mfa-disable" className="sr-only">{t("auth.mfaCode")}</label>
              <input id="mfa-disable" inputMode="text" autoComplete="one-time-code" placeholder={t("auth.mfaCode")} value={disableCode} onChange={(e) => setDisableCode(e.target.value)} style={{ width: 180 }} required />
              <button className="btn btn-danger" disabled={!disableCode.trim()}>{t("settings.mfaDisable")}</button>
              <button type="button" className="btn" onClick={() => { setDisabling(false); setDisableCode(""); }}>{t("common.cancel")}</button>
            </form>
          ) : (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setDisabling(true)}>{t("settings.mfaDisable")}</button>
          )
        ) : mfaSetup ? (
          <form onSubmit={confirmMfa}>
            <div className="banner banner-info" style={{ marginBottom: 10 }}>
              <div className="small"><strong>{lang === "es" ? "Clave secreta" : "Secret"}:</strong> <code>{mfaSetup.secret}</code></div>
              <div className="tiny" style={{ wordBreak: "break-all" }}>{mfaSetup.otpauthUri}</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <label htmlFor="mfa-confirm" className="sr-only">{t("auth.mfaCode")}</label>
              <input id="mfa-confirm" inputMode="text" autoComplete="one-time-code" placeholder={t("auth.mfaCode")} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} style={{ width: 180 }} required />
              <button className="btn btn-primary">{t("settings.mfaConfirm")}</button>
            </div>
          </form>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" onClick={startMfa}>{t("settings.mfaSetup")}</button>
        )}
        {recoveryCodes && (
          <div className="banner banner-warn" style={{ marginTop: 10 }}>
            <strong>{t("settings.mfaCodes")}</strong>
            <div className="mono small" style={{ marginTop: 6 }}>{recoveryCodes.join("  ")}</div>
          </div>
        )}
      </section>

      <section className="card">
        <h3>{lang === "es" ? "Apariencia" : "Appearance"}</h3>
        <div className="setting-row" style={{ borderBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{lang === "es" ? "Tema" : "Theme"}</span>
            <span className="setting-sub">{lang === "es" ? "Claro, oscuro o según tu sistema" : "Light, dark, or match your device"}</span>
          </div>
          <div className="setting-control">
            <div className="pill-row" role="radiogroup" aria-label={lang === "es" ? "Tema" : "Theme"}>
              {([["system", lang === "es" ? "Sistema" : "System"], ["light", lang === "es" ? "Claro" : "Light"], ["dark", lang === "es" ? "Oscuro" : "Dark"]] as const).map(([val, label]) => (
                <button key={val} type="button" role="radio" aria-checked={theme === val} className={`pill${theme === val ? " active" : ""}`} onClick={() => setTheme(val)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <h3>{lang === "es" ? "Sesión" : "Session"}</h3>
        <p className="muted small">{lang === "es" ? "Cierra sesión en este navegador. Las demás sesiones no se ven afectadas." : "Sign out on this browser. Other sessions are not affected."}</p>
        <button type="button" className="btn" onClick={logout}>{t("settings.signOut")}</button>
      </section>
    </div>
  );
}
