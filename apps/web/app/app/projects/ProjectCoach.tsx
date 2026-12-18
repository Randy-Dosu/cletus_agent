"use client";
import { useEffect, useState } from "react";
import { ChatAnswer } from "@/components/ChatAnswer";
import { usePrefs } from "@/components/Prefs";

type Note = { id: string; content: string; createdAt: string };
type Message = { role: "user" | "assistant"; content: string };

export default function ProjectCoach({ projectId, onTaskAdded }: { projectId: string; onTaskAdded: () => void }) {
  const { lang } = usePrefs();
  const es = lang === "es";
  const [projectKind, setProjectKind] = useState("general");
  const [repoUrl, setRepoUrl] = useState("");
  const [includeRepository, setIncludeRepository] = useState(false);
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [task, setTask] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/workspace`;

  async function load() {
    const res = await fetch(endpoint); const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || "Could not load project workspace");
    setNotes(data.notes || []); setCanEdit(Boolean(data.canEdit)); setProjectKind(data.project?.projectKind || "general"); setRepoUrl(data.project?.githubRepoUrl || "");
  }
  useEffect(() => { load().catch((err) => setError(err.message)); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(action: string, payload: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || "Could not complete request");
      return data;
    } catch (err) { setError(err instanceof Error ? err.message : "Could not complete request"); return null; }
    finally { setBusy(false); }
  }
  async function ask(e: React.FormEvent) {
    e.preventDefault(); const text = question.trim(); if (!text) return;
    const result = await send("supervise", { content: text, history: messages.slice(-8).map((m) => ({ ...m, content: m.content.slice(0, 4000) })), language: lang, includeRepository });
    if (result) { setMessages((old) => [...old, { role: "user", content: text }, { role: "assistant", content: result.answer }]); setQuestion(""); }
  }
  async function configure(e: React.FormEvent) {
    e.preventDefault(); setNotice("");
    const result = await send("configure", { kind: projectKind, repoUrl });
    if (result) setNotice(es ? "Configuración guardada." : "Project settings saved.");
  }
  async function addTask(e: React.FormEvent) {
    e.preventDefault(); const result = await send("task", { title: task.trim() });
    if (result) { setTask(""); onTaskAdded(); }
  }
  async function addNote(e: React.FormEvent) {
    e.preventDefault(); const result = await send("note", { content: note.trim() });
    if (result) { setNote(""); await load().catch((err) => setError(err.message)); }
  }
  return <div className="project-coach-grid">
    <section className="card project-coach">
      <div className="phase">{es ? "TU SUPERVISOR DE IA" : "YOUR AI SUPERVISOR"}</div>
      <h3>{es ? "Piensa y planifica con Cletus" : "Think and plan with Cletus"}</h3>
      <p className="muted small">{es ? "Pide ayuda con el alcance, los hitos, los riesgos o comentarios sobre tu trabajo." : "Ask for help shaping your idea, setting milestones, managing risks or reviewing your work."}</p>
      {messages.length > 0 && <div className="project-chat" aria-live="polite">{messages.map((m, i) => <div key={i} className={`project-message project-message-${m.role}`}><strong>{m.role === "user" ? (es ? "Tú" : "You") : "Cletus"}</strong><ChatAnswer content={m.content} /></div>)}</div>}
      <form onSubmit={ask}>{projectKind === "software" && <><label className="project-repo-toggle"><input type="checkbox" checked={includeRepository} onChange={(e) => setIncludeRepository(e.target.checked)} /> {es ? "Incluir una revisión de GitHub" : "Include a GitHub review"}</label><p className="tiny muted">{es ? "En cada solicitud marcada, se leen actividad reciente y una muestra limitada de archivos para enviarlas al proveedor de IA. No hay seguimiento continuo." : "When checked, recent activity and a limited file sample are read and sent to your AI provider with each request. There is no continuous monitoring."}</p><button type="button" className="btn btn-sm" onClick={() => { setQuestion("Review the repository, assess recent progress and risks, and suggest the next concrete steps. State exactly which files were reviewed and what you could not verify."); setIncludeRepository(true); }}>{es ? "Preparar revisión" : "Prepare repository review"}</button></>}<label htmlFor="project-question">{es ? "Pregunta a tu supervisor" : "Ask your supervisor"}</label><textarea id="project-question" required maxLength={8000} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={es ? "¿Qué debería hacer primero?" : "Help me break this project into milestones…"} /><p className="tiny muted">{es ? "El contexto del proyecto puede enviarse al proveedor de IA. La conversación no se guarda al salir." : "Project context may be sent to your AI provider. This conversation is not saved when you leave."}</p><button className="btn btn-primary" disabled={busy || !question.trim()}>{busy ? (es ? "Procesando…" : "Working…") : (es ? "Pedir ayuda" : "Ask supervisor")}</button></form>
    </section>
    <div className="project-side">
      <section className="card"><h3>{es ? "Tipo y repositorio" : "Project type & repository"}</h3>{canEdit ? <form onSubmit={configure}><label htmlFor="coach-project-kind">{es ? "Tipo de proyecto" : "Project type"}</label><select id="coach-project-kind" value={projectKind} onChange={(e) => { setProjectKind(e.target.value); setIncludeRepository(false); }}><option value="general">{es ? "General" : "General"}</option><option value="software">{es ? "Ingeniería de software" : "Software engineering"}</option></select>{projectKind === "software" && <><label htmlFor="coach-repo">{es ? "URL del repositorio de GitHub" : "GitHub repository URL"}</label><input id="coach-repo" type="url" required value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repository" /><p className="tiny muted">{es ? "Para repositorios privados, conecta tu GitHub en Integraciones. Solo el propietario de la conexión puede usarla para una revisión." : "For private repositories, connect your GitHub in Integrations. Only the connection owner can use it for a review."} <a href="/app/integrations">{es ? "Abrir Integraciones" : "Open Integrations"}</a></p></>}<button className="btn" disabled={busy}>{es ? "Guardar configuración" : "Save settings"}</button>{notice && <p role="status" className="small">{notice}</p>}</form> : <p className="small muted">{projectKind === "software" ? repoUrl || "No repository" : (es ? "Proyecto general" : "General project")}</p>}</section>
      {canEdit && <section className="card"><h3>{es ? "Añadir una tarea" : "Add a task"}</h3><form onSubmit={addTask}><label htmlFor="project-task">{es ? "Próximo paso" : "Next step"}</label><input id="project-task" required maxLength={200} value={task} onChange={(e) => setTask(e.target.value)} placeholder={es ? "Ej. entrevistar a usuarios" : "e.g. Interview potential users"} /><button className="btn" disabled={busy || !task.trim()}>{es ? "Añadir tarea" : "Add task"}</button></form></section>}
      <section className="card"><h3>{es ? "Notas e investigación" : "Notes & research"}</h3><p className="small muted">{es ? "Visible para los miembros de este proyecto. Verifica las fuentes antes de usarlas." : "Visible to project members. Verify research and sources before relying on them."}</p>
        {notes.length === 0 ? <p className="small muted">{es ? "Aún no hay notas." : "No project notes yet. Save an idea here or send a research answer to this project."}</p> : notes.map((n) => <details key={n.id} className="project-note"><summary>{n.content.split("\n")[0].slice(0, 100)}</summary><pre>{n.content}</pre></details>)}
        {canEdit && <form onSubmit={addNote}><label htmlFor="project-note">{es ? "Nueva nota" : "Add a project note"}</label><textarea id="project-note" rows={3} maxLength={16000} required value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn" disabled={busy || !note.trim()}>{es ? "Guardar nota" : "Save note"}</button></form>}
      </section>
    </div>
    {error && <div className="banner banner-danger project-coach-error" role="alert">{error}</div>}
  </div>;
}
