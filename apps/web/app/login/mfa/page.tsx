"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthLangSwitch, AuthShell, AuthTitle } from "@/components/AuthShell";
import { usePrefs } from "@/components/Prefs";

function MfaForm() {
  return (
    <AuthShell>
      <MfaInner />
    </AuthShell>
  );
}

function MfaInner() {
  const router = useRouter();
  const { t } = usePrefs();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/mfa/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Verification failed");
      return;
    }
    router.push("/app/assistant");
    router.refresh();
  }

  return (
    <>
      <AuthTitle>{t("auth.mfaTitle")}</AuthTitle>
      <p className="auth-sub">{t("auth.mfaSub")}</p>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="code">{t("auth.mfaCode")}</label>
          <input
            id="code"
            inputMode="text"
            autoComplete="one-time-code"
            autoFocus
            placeholder="123456"
            style={{ fontSize: 18, letterSpacing: "0.12em" }}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
        </div>
        {error && <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? t("auth.verifying") : t("auth.verify")}</button>
      </form>
      <div className="auth-meta-row">
        <a href="/login" className="btn-link">{t("common.back")}</a>
        <AuthLangSwitch />
      </div>
    </>
  );
}

export default function MfaLoginPage() {
  return <MfaForm />;
}
