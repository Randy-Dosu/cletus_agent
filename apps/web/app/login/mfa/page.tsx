"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function MfaLoginPage() {
  const router = useRouter();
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
    router.push("/app");
    router.refresh();
  }

  return (
    <main className="container narrow" style={{ paddingTop: 48 }}>
      <div className="card">
        <h1 style={{ fontSize: "1.5rem" }}>Two-factor verification</h1>
        <p className="muted small">Enter the 6-digit code from your authenticator app, or a recovery code.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="code">Authentication code</label>
            <input id="code" inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </div>
          {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Verifying…" : "Verify"}</button>
        </form>
      </div>
    </main>
  );
}
