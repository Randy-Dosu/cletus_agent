"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", language: "en", timezone: "UTC" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not create account");
      return;
    }
    router.push("/login");
  }

  return (
    <main className="container narrow" style={{ paddingTop: 48 }}>
      <div className="card">
        <h1 style={{ fontSize: "1.5rem" }}>Create owner account</h1>
        <p className="muted small">
          The first account owns the workspace. Invited trusted users join through an invitation link instead.
        </p>
        <form onSubmit={submit}>
          <div className="field"><label htmlFor="name">Display name</label><input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          <div className="field"><label htmlFor="password">Password (min 12 characters)</label><input id="password" type="password" minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
          <div className="row">
            <div className="field grow">
              <label htmlFor="lang">Language</label>
              <select id="lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                <option value="en">English</option>
                <option value="es">Español</option>
              </select>
            </div>
            <div className="field grow">
              <label htmlFor="tz">Timezone</label>
              <input id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
            </div>
          </div>
          {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
        </form>
      </div>
    </main>
  );
}
