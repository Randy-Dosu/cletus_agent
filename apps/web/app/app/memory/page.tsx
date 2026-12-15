"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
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
  const { lang } = usePrefs();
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
      setError(data?.error?.message || pageLabel("Could not save", lang));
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
    if (!confirm(pageLabel("Delete this memory item permanently?", lang))) return;
    await fetch(`/api/memory/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Memory", lang)}</div>
          <h1 className="page-title">{pageLabel("Personal memory", lang)}</h1>
          <div className="page-sub">{pageLabel("You control every memory item: review, correct, expire, export or delete. Personal memory is private to you.", lang)}</div>
        </div>
        <a className="btn btn-sm" href="/api/memory?export=1" target="_blank" rel="noreferrer">{pageLabel("Export JSON", lang)}</a>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <h3>{pageLabel("Add a memory", lang)}</h3>
        <form onSubmit={add}>
          <div className="row">
            <div className="field" style={{ width: 160 }}><label htmlFor="m-cat">{pageLabel("Category", lang)}</label>
              <select id="m-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{uiLabel(c, lang)}</option>)}
              </select>
            </div>
            <div className="field" style={{ width: 200 }}><label htmlFor="m-exp">{pageLabel("Expires (optional)", lang)}</label>
              <input id="m-exp" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
          </div>
          <div className="field"><label htmlFor="m-content">{pageLabel("What should Cletus remember?", lang)}</label>
            <textarea id="m-content" value={content} onChange={(e) => setContent(e.target.value)} required placeholder={pageLabel("e.g. I prefer concise bullet-point updates in English.", lang)} />
          </div>
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Save memory", lang)}</button>
        </form>
      </div>

      <div className="card">
        <h3>{pageLabel("Stored memory", lang)}</h3>
        {!items ? <p className="muted">{pageLabel("Loading…", lang)}</p> : items.length === 0 ? <p className="muted small">{pageLabel("No memory items yet.", lang)}</p> : (
          <table>
            <thead><tr><th>{pageLabel("Memory", lang)}</th><th>{pageLabel("Category", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Source", lang)}</th><th></th></tr></thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.id}>
                  <td style={{ maxWidth: 440 }}>
                    {editId === m.id ? (
                      <div className="row">
                        <input value={editContent} onChange={(e) => setEditContent(e.target.value)} />
                        <button className="btn btn-sm btn-primary" onClick={() => saveEdit(m.id)}>{pageLabel("Save", lang)}</button>
                        <button className="btn btn-sm" onClick={() => setEditId(null)}>{pageLabel("Cancel", lang)}</button>
                      </div>
                    ) : (
                      <span>{m.content}</span>
                    )}
                    {m.expiresAt && <div className="tiny muted">{pageLabel("expires", lang)}{" "}{new Date(m.expiresAt).toLocaleDateString()}</div>}
                  </td>
                  <td><span className="badge">{uiLabel(m.category, lang)}</span></td>
                  <td><span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "proposed" ? "badge-warn" : ""}`}>{uiLabel(m.status, lang)}</span></td>
                  <td className="tiny muted">{uiLabel(m.source, lang)}</td>
                  <td className="right nowrap">
                    {m.status !== "active" && <button className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>{pageLabel("Approve", lang)}</button>}{" "}
                    {m.status === "active" && <button className="btn btn-sm" onClick={() => setStatus(m.id, "archived")}>{pageLabel("Archive", lang)}</button>}{" "}
                    <button className="btn btn-sm" onClick={() => { setEditId(m.id); setEditContent(m.content); }}>{pageLabel("Edit", lang)}</button>{" "}
                    <button className="btn btn-sm btn-danger" onClick={() => remove(m.id)}>{pageLabel("Delete", lang)}</button>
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
