"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Sign-in failed");
      return;
    }
    if (data.mfaRequired) {
      router.push("/login/mfa");
      return;
    }
    router.push("/app");
    router.refresh();
  }

  return (
    <main className="container narrow" style={{ paddingTop: 48 }}>
      <div className="card">
        <h1 style={{ fontSize: "1.5rem" }}>Sign in to Cletus</h1>
        <p className="muted small">Separate owner and trusted-user accounts. Sessions are server-side and revocable.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="small muted mt-2">
          New workspace? <a href="/register">Create the owner account</a>.
        </p>
      </div>
    </main>
  );
}
