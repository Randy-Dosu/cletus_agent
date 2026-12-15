"use client";
import { useCallback, useEffect, useState } from "react";

interface MemItem {
  id: string;
  category: string;
  content: string;
  source: string;
  confidence: number;
  status: string;
  expiresAt?: string | null;
  createdAt: string;
}

const CATEGORIES = ["preference", "fact", "commitment", "decision", "person", "project", "other"];

export default function MemoryPage() {
  const [items, setItems] = useState<MemItem[] | null>(null);
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("preference");
  const [expiresAt, setExpiresAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/memory?archived=1");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setItems(data.items);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, category, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not save");
      return;
    }
    setContent("");
    setExpiresAt("");
    load();
  }

  async function setStatus(id: string, status: string) {
    await fetch(`/api/memory/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    load();
  }

  async function saveEdit(id: string) {
    await fetch(`/api/memory/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: editContent }) });
    setEditId(null);
    load();
  }

  async function remove(id: string) {
    if (!confirm("Delete this memory item permanently?")) return;
    await fetch(`/api/memory/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Memory</div>
          <h1 className="page-title">Personal memory</h1>
          <div className="page-sub">You control every memory item: review, correct, expire, export or delete. Personal memory is private to you.</div>
        </div>
        <a className="btn btn-sm" href="/api/memory?export=1" target="_blank" rel="noreferrer">Export JSON</a>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <h3>Add a memory</h3>
        <form onSubmit={add}>
          <div className="row">
            <div className="field" style={{ width: 160 }}><label htmlFor="m-cat">Category</label>
              <select id="m-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="field" style={{ width: 200 }}><label htmlFor="m-exp">Expires (optional)</label>
              <input id="m-exp" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
          </div>
          <div className="field"><label htmlFor="m-content">What should Cletus remember?</label>
            <textarea id="m-content" value={content} onChange={(e) => setContent(e.target.value)} required placeholder="e.g. I prefer concise bullet-point updates in English." />
          </div>
          <button className="btn btn-primary" disabled={busy}>Save memory</button>
        </form>
      </div>

      <div className="card">
        <h3>Stored memory</h3>
        {!items ? <p className="muted">Loading…</p> : items.length === 0 ? <p className="muted small">No memory items yet.</p> : (
          <table>
            <thead><tr><th>Memory</th><th>Category</th><th>Status</th><th>Source</th><th></th></tr></thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.id}>
                  <td style={{ maxWidth: 440 }}>
                    {editId === m.id ? (
                      <div className="row">
                        <input value={editContent} onChange={(e) => setEditContent(e.target.value)} />
                        <button className="btn btn-sm btn-primary" onClick={() => saveEdit(m.id)}>Save</button>
                        <button className="btn btn-sm" onClick={() => setEditId(null)}>Cancel</button>
                      </div>
                    ) : (
                      <span>{m.content}</span>
                    )}
                    {m.expiresAt && <div className="tiny muted">expires {new Date(m.expiresAt).toLocaleDateString()}</div>}
                  </td>
                  <td><span className="badge">{m.category}</span></td>
                  <td><span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "proposed" ? "badge-warn" : ""}`}>{m.status}</span></td>
                  <td className="tiny muted">{m.source}</td>
                  <td className="right nowrap">
                    {m.status !== "active" && <button className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>Approve</button>}{" "}
                    {m.status === "active" && <button className="btn btn-sm" onClick={() => setStatus(m.id, "archived")}>Archive</button>}{" "}
                    <button className="btn btn-sm" onClick={() => { setEditId(m.id); setEditContent(m.content); }}>Edit</button>{" "}
                    <button className="btn btn-sm btn-danger" onClick={() => remove(m.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
