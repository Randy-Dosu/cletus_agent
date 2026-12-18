"use client";
import { useId, useState } from "react";
import { usePrefs } from "@/components/Prefs";
type Project = { id: string; name: string };
export default function SaveToProject({ question, answer, sources }: { question: string; answer: string; sources: Array<{ title: string; finalUrl: string }> }) {
  const { lang } = usePrefs(); const es = lang === "es"; const selectId = useId();
  const [open, setOpen] = useState(false); const [projects, setProjects] = useState<Project[]>([]); const [id, setId] = useState("");
  const [status, setStatus] = useState(""); const [busy, setBusy] = useState(false);
  async function choose() {
    setOpen(true); setStatus("");
    try { const res = await fetch("/api/projects"); const data = await res.json(); if (!res.ok) throw new Error(data?.error?.message || "Could not load projects"); setProjects(data.projects || []); }
    catch (err) { setStatus(err instanceof Error ? err.message : "Could not load projects"); }
  }
  async function save() {
    if (!id || busy) return; setBusy(true); setStatus("");
    const references = sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.finalUrl}`).join("\n");
    const header = `Research: ${question.slice(0, 2000)}\n\n`;
    const footer = `\n\nSources:\n${references}`;
    if (header.length + footer.length >= 16000) { setStatus(es ? "Las fuentes son demasiado largas para guardar." : "Source links are too long to save."); setBusy(false); return; }
    const available = 16000 - header.length - footer.length;
    const content = header + (answer.length > available ? answer.slice(0, Math.max(0, available - 20)) + "\n[Answer shortened]" : answer) + footer;
    try { const res = await fetch(`/api/projects/${encodeURIComponent(id)}/workspace`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "note", content }) }); const data = await res.json(); if (!res.ok) throw new Error(data?.error?.message || "Could not save research"); setStatus(es ? "Guardado en el proyecto." : "Saved to project."); }
    catch (err) { setStatus(err instanceof Error ? err.message : "Could not save research"); } finally { setBusy(false); }
  }
  return <div className="research-save">{!open ? <button type="button" className="btn btn-sm" onClick={choose}>{es ? "Guardar en un proyecto" : "Save to project"}</button> : <><label htmlFor={selectId}>{es ? "Elegir proyecto" : "Choose a project"}</label><select id={selectId} value={id} onChange={(e) => setId(e.target.value)}><option value="">{es ? "Selecciona…" : "Select…"}</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button type="button" className="btn btn-sm" disabled={!id || busy} onClick={save}>{es ? "Guardar" : "Save"}</button><p className="tiny muted">{es ? "La respuesta y sus fuentes serán visibles para los miembros del proyecto." : "The answer and its sources will be visible to project members."} <a href="/app/projects">{es ? "Crear proyecto" : "Create a project"}</a></p></>}{status && <p role="status" className="small">{status}</p>}</div>;
}
