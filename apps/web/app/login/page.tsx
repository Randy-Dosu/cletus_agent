"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { AuthLangSwitch, AuthShell, AuthTitle } from "@/components/AuthShell";
import { usePrefs } from "@/components/Prefs";

function LoginForm() {
  return (
    <AuthShell>
      <LoginInner />
    </AuthShell>
  );
}

function LoginInner() {
  const router = useRouter();
  const { t } = usePrefs();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotHelp, setForgotHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [justRegistered] = useState(() => (typeof window !== "undefined" ? new URLSearchParams(window.location.search).has("registered") : false));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Errors keep the email filled so the person can correct the password and retry.
        setError(data?.error?.message || (t("auth.continue") + " — error"));
        setBusy(false);
        return;
      }
      if (data.mfaRequired) {
        router.push("/login/mfa");
        return;
      }
      router.push("/app/assistant");
      router.refresh();
    } catch {
      setError(navigator.onLine ? "The service did not respond. Try again." : t("chat.offlineBody"));
      setBusy(false);
    }
  }

  return (
    <>
      <AuthTitle>{t("auth.title")}</AuthTitle>
      <p className="auth-sub">{t("auth.sub")}</p>
      <form onSubmit={submit} noValidate={false}>
        {justRegistered && !error && <div className="banner banner-ok" role="status" style={{ marginBottom: 12 }}>{t("auth.registered")}</div>}
        <div className="field">
          <label htmlFor="email">{t("auth.email")}</label>
          <input id="email" type="email" autoComplete="username" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="password">{t("auth.password")}</label>
          <div className="input-wrap">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="btn-link input-affix"
              onClick={() => setShowPassword((s) => !s)}
              aria-pressed={showPassword}
              aria-label={showPassword ? t("common.hide") : t("common.show")}
            >
              {showPassword ? <><EyeOff width={16} height={16} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 4 }} />{t("common.hide")}</> : <><Eye width={16} height={16} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 4 }} />{t("common.show")}</>}
            </button>
          </div>
        </div>
        {error && <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? t("auth.continuing") : t("auth.continue")}
        </button>
      </form>
      <div className="auth-meta-row">
        <button type="button" className="btn-link" onClick={() => setForgotHelp((v) => !v)} aria-expanded={forgotHelp}>
          {t("auth.forgot")}
        </button>
        <AuthLangSwitch />
      </div>
      {forgotHelp && <p className="auth-hint" role="note">{t("auth.forgotHelp")}</p>}
      <p className="auth-hint">{t("auth.nextStepHint")}</p>
      <p className="auth-foot" style={{ marginTop: 18 }}>
        {t("auth.newWorkspace")} <a href="/register">{t("auth.createOwner")}</a>
      </p>
    </>
  );
}

export default function LoginPage() {
  return <LoginForm />;
}
