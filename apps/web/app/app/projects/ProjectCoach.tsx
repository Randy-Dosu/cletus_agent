"use client";
import { useEffect, useRef, useState } from "react";
import { ChatAnswer } from "@/components/ChatAnswer";
import { usePrefs } from "@/components/Prefs";

type Note = { id: string; content: string; createdAt: string };
type Turn = { id: string; question: string; answer: string; createdAt: string; reviewBranch?: string | null };

export default function ProjectCoach({ projectId, onTaskAdded }: { projectId: string; onTaskAdded: () => void }) {
  const { lang } = usePrefs();
  const es = lang === "es";
  const [projectKind, setProjectKind] = useState("general");
  const [repoUrl, setRepoUrl] = useState("");
  const [monitoring, setMonitoring] = useState(false);
  const [monitorGithub, setMonitorGithub] = useState(false);
  const [reviewBranch, setReviewBranch] = useState("");
  const [includeRepository, setIncludeRepository] = useState(false);
  const [latestCheckin, setLatestCheckin] = useState<{ body: string; createdAt: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [task, setTask] = useState("");
  const [note, setNote] = useState("");
  const [document, setDocument] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refreshState, setRefreshState] = useState<"connecting" | "connected" | "retrying" | "denied">("connecting");
  const requestVersion = useRef(0);
  const active = useRef(false);
  const settingsLoaded = useRef(false);
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/workspace`;

  async function load() {
    const version = ++requestVersion.current;
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!active.current || version !== requestVersion.current) return;
      if (!res.ok) {
        if ([401, 403, 404].includes(res.status)) {
          setTurns([]); setNotes([]); setLatestCheckin(null); setCanEdit(false); setRefreshState("denied");
        } else setRefreshState("retrying");
        throw new Error(data?.error?.message || "Could not load project workspace");
      }
      setLatestCheckin(data.latestCheckin || null); setNotes(data.notes || []); setCanEdit(Boolean(data.canEdit)); setTurns(data.turns || []);
      // Only initialize editable settings once. Background refreshes must not erase a draft.
      if (!settingsLoaded.current) { settingsLoaded.current = true; setProjectKind(data.project?.projectKind || "general"); setRepoUrl(data.project?.githubRepoUrl || ""); setMonitoring(Boolean(data.project?.monitoring?.enabled)); setMonitorGithub(Boolean(data.project?.monitoring?.github)); }
      setRefreshState("connected");
    } catch (err) {
      if (active.current && version === requestVersion.current) setRefreshState((state) => state === "denied" ? state : "retrying");
      throw err;
    }
  }
  useEffect(() => {
    active.current = true; settingsLoaded.current = false;
    let pollBusy = false;
    const refresh = async () => {
      if (!active.current || pollBusy || window.document.visibilityState !== "visible") return;
      pollBusy = true;
      try { await load(); } catch { /* status is shown; retry when visible */ } finally { pollBusy = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    const onVisibility = () => { if (window.document.visibilityState === "visible") void refresh(); };
    window.document.addEventListener("visibilitychange", onVisibility);
    return () => { active.current = false; requestVersion.current++; window.clearInterval(timer); window.document.removeEventListener("visibilitychange", onVisibility); };
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(action: string, payload: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data?.error?.message || "Could not complete request") + (data?.error?.correlationId ? ` (Reference: ${data.error.correlationId})` : ""));
      return data;
    } catch (err) { setError(err instanceof Error ? err.message : "Could not complete request"); return null; }
    finally { setBusy(false); }
  }
  async function ask(e: React.FormEvent) {
    e.preventDefault(); const text = question.trim(); if (!text) return;
    const result = await send("supervise", { content: text, language: lang, includeRepository, branch: includeRepository ? reviewBranch : undefined });
    if (result?.turn) {
      // Display the saved response immediately; invalidate any older in-flight refresh.
      requestVersion.current++;
      setTurns((old) => [...old.filter((turn) => turn.id !== result.turn.id), result.turn].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).slice(-100));
      setQuestion("");
      void load().catch(() => undefined);
    }
  }
  async function configure(e: React.FormEvent) {
    e.preventDefault(); setNotice("");
    const result = await send("configure", { kind: projectKind, repoUrl });
    if (result) { setMonitoring(false); setMonitorGithub(false); setNotice(es ? "Configuración guardada; seguimiento desactivado." : "Project settings saved; daily monitoring has been turned off. Opt in again if needed."); }
  }
  async function saveMonitoring(e: React.FormEvent) {
    e.preventDefault(); setNotice("");
    const result = await send("monitoring", { enabled: monitoring, github: monitoring && monitorGithub });
    if (result) setNotice(es ? "Preferencias de seguimiento guardadas." : "Monitoring preferences saved.");
  }
  async function addTask(e: React.FormEvent) {
    e.preventDefault(); const result = await send("task", { title: task.trim() });
    if (result) { setTask(""); onTaskAdded(); }
  }
  async function addNote(e: React.FormEvent) {
    e.preventDefault(); const result = await send("note", { content: note.trim() });
    if (result) { setNote(""); await load().catch((err) => setError(err.message)); }
  }
  async function uploadDocument(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!document) return;
    const formElement = e.currentTarget; setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.append("file", document);
      const upload = await fetch("/api/files", { method: "POST", body: form });
      const uploaded = await upload.json().catch(() => ({}));
      if (!upload.ok) throw new Error(uploaded?.error?.message || "Could not upload document");
      const id = uploaded.file.id;
      const process = await fetch(`/api/files/${encodeURIComponent(id)}/process`, { method: "POST" });
      const parsed = await process.json().catch(() => ({}));
      if (!process.ok) throw new Error(parsed?.error?.message || "Could not read document; it remains in your Files library");
      const attach = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "document", fileId: id }) });
      const result = await attach.json().catch(() => ({}));
      if (!attach.ok) throw new Error(result?.error?.message || "Could not add document excerpt; the original remains in Files");
      setDocument(null); formElement.reset(); await load();
      setQuestion(`Using the project goal and the document ${document.name}, suggest next steps and ask me questions needed to guide the project. Cite the document sections you used and identify what was not reviewed.`);
      setNotice(es ? "Extracto guardado. Revisa y envía la pregunta al supervisor." : "Excerpt saved. Review and send the prepared question to your supervisor.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not add document"); }
    finally { setBusy(false); }
  }
  return <div className="project-coach-grid">
    <section className="card project-coach">
      <div className="phase">{es ? "TU SUPERVISOR DE IA" : "YOUR AI SUPERVISOR"}</div>
      <h3>{es ? "Piensa y planifica con Cletus" : "Think and plan with Cletus"}</h3>
      <p className="tiny muted" role="status">{refreshState === "connected" ? (es ? "Actualización automática cada 5 segundos mientras la página está visible." : "Updates refresh about every 5 seconds while this page is visible.") : refreshState === "denied" ? (es ? "Acceso perdido. Inicia sesión o comprueba tu acceso al proyecto." : "Project access lost. Sign in or check your project membership.") : (es ? "Conectando o reintentando…" : "Connecting or retrying; displayed information may be out of date…")}</p>
      <p className="muted small">{es ? "Pide ayuda con el alcance, los hitos, los riesgos o comentarios sobre tu trabajo." : "Ask for help shaping your idea, setting milestones, managing risks or reviewing your work."}</p>
      {turns.length > 0 && <div className="project-chat" aria-live="polite">{turns.map((turn) => <div key={turn.id}><div className="project-message project-message-user"><strong>{es ? "Miembro del proyecto" : "Project member"}</strong>{turn.reviewBranch != null && <p className="tiny muted">{es ? "Rama revisada" : "Review branch"}: {turn.reviewBranch === "" ? (es ? "predeterminada" : "default") : turn.reviewBranch}</p>}<ChatAnswer content={turn.question} /></div><div className="project-message project-message-assistant"><strong>Cletus</strong><ChatAnswer content={turn.answer} /></div></div>)}</div>}
      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      <form onSubmit={ask}>{busy && <p className="small muted" role="status">{es ? "Trabajando; una revisión de GitHub puede tardar unos momentos." : "Working; a GitHub review may take a few moments. Your question is kept if it fails."}</p>}{projectKind === "software" && <><label className="project-repo-toggle"><input type="checkbox" checked={includeRepository} onChange={(e) => setIncludeRepository(e.target.checked)} /> {es ? "Incluir una revisión de GitHub" : "Include a GitHub review"}</label>{includeRepository && <><label htmlFor="review-branch">{es ? "Rama de GitHub (opcional)" : "GitHub branch to review (optional)"}</label><input id="review-branch" value={reviewBranch} onChange={(e) => setReviewBranch(e.target.value)} maxLength={200} placeholder="feature/my-branch" /><p className="tiny muted">{es ? "En blanco usa la rama predeterminada. Solo se revisa una muestra limitada; los issues y pull requests corresponden al repositorio completo." : "Leave blank for the default branch. Only a limited file sample is reviewed; issues and pull requests are repository-wide."}</p></>}<p className="tiny muted">{es ? "En cada solicitud marcada, se leen actividad reciente y una muestra limitada de archivos para enviarlas al proveedor de IA. No hay seguimiento continuo." : "When checked, recent activity and a limited file sample are read and sent to your AI provider with each request. Daily checks are optional and configured separately."}</p><button type="button" className="btn btn-sm" onClick={() => { setQuestion("Review the repository, assess recent progress and risks, and suggest the next concrete steps. State exactly which files were reviewed and what you could not verify."); setIncludeRepository(true); }}>{es ? "Preparar revisión" : "Prepare repository review"}</button></>}<label htmlFor="project-question">{es ? "Pregunta a tu supervisor" : "Ask your supervisor"}</label><textarea id="project-question" required maxLength={8000} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={es ? "¿Qué debería hacer primero?" : "Help me break this project into milestones…"} /><p className="tiny muted">{es ? "Las conversaciones se guardan y comparten con los miembros del proyecto. El contexto puede enviarse al proveedor de IA." : "This conversation is saved and visible to project members; the latest 100 exchanges are shown. Project context may be sent to your AI provider; replies can disclose private repository content to project members."}</p><button className="btn btn-primary" disabled={busy || !canEdit || !question.trim()}>{busy ? (es ? "Procesando…" : "Working…") : (es ? "Pedir ayuda" : "Ask supervisor")}</button></form>
    </section>
    <div className="project-side">
      <section className="card"><h3>{es ? "Tipo y repositorio" : "Project type & repository"}</h3>{canEdit ? <form onSubmit={configure}><label htmlFor="coach-project-kind">{es ? "Tipo de proyecto" : "Project type"}</label><select id="coach-project-kind" value={projectKind} onChange={(e) => { setProjectKind(e.target.value); setIncludeRepository(false); }}><option value="general">{es ? "General" : "General"}</option><option value="software">{es ? "Ingeniería de software" : "Software engineering"}</option></select>{projectKind === "software" && <><label htmlFor="coach-repo">{es ? "URL del repositorio de GitHub" : "GitHub repository URL"}</label><input id="coach-repo" type="url" required value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repository" /><p className="tiny muted">{es ? "Para repositorios privados, conecta tu GitHub en Integraciones. Solo el propietario de la conexión puede usarla para una revisión." : "For private repositories, connect your GitHub in Integrations. Only the connection owner can use it for a review."} <a href="/app/integrations">{es ? "Abrir Integraciones" : "Open Integrations"}</a></p></>}<button className="btn" disabled={busy}>{es ? "Guardar configuración" : "Save settings"}</button>{notice && <p role="status" className="small">{notice}</p>}</form> : <p className="small muted">{projectKind === "software" ? repoUrl || "No repository" : (es ? "Proyecto general" : "General project")}</p>}</section>
      {latestCheckin && <section className="card"><h3>{es ? "Último seguimiento" : "Latest check-in"}</h3><p className="tiny muted">{new Date(latestCheckin.createdAt).toLocaleString()}</p><p className="small" style={{ whiteSpace: "pre-wrap" }}>{latestCheckin.body}</p><button type="button" className="btn btn-sm" onClick={() => setQuestion("Here is my latest progress and what I need help with: ")}>{es ? "Responder al supervisor" : "Respond to supervisor"}</button></section>}
      {canEdit && <section className="card"><h3>{es ? "Seguimiento diario" : "Daily project check-ins"}</h3><form onSubmit={saveMonitoring}><label className="project-repo-toggle"><input type="checkbox" checked={monitoring} onChange={(e) => setMonitoring(e.target.checked)} /> {es ? "Activar seguimiento diario" : "Opt in to daily project check-ins"}</label>{projectKind === "software" && <label className="project-repo-toggle"><input type="checkbox" disabled={!monitoring} checked={monitorGithub} onChange={(e) => setMonitorGithub(e.target.checked)} /> {es ? "Incluir actividad de GitHub" : "Also check GitHub activity"}</label>}<p className="tiny muted">{es ? "Se envía un aviso diario en la aplicación. Puede desactivarse en cualquier momento." : "A daily background check counts recorded tasks and notes and sends you an in-app check-in asking for your results or obstacles. Optional GitHub checks read a limited activity sample using your own connection for private repositories. This is not a complete history or real-time monitoring. No repository content is sent to AI by the daily check. You can turn it off here; changing the project repository also turns it off."}</p><button className="btn" disabled={busy}>{es ? "Guardar seguimiento" : "Save monitoring preference"}</button></form></section>}
      {canEdit && <section className="card"><h3>{es ? "Añadir una tarea" : "Add a task"}</h3><form onSubmit={addTask}><label htmlFor="project-task">{es ? "Próximo paso" : "Next step"}</label><input id="project-task" required maxLength={200} value={task} onChange={(e) => setTask(e.target.value)} placeholder={es ? "Ej. entrevistar a usuarios" : "e.g. Interview potential users"} /><button className="btn" disabled={busy || !task.trim()}>{es ? "Añadir tarea" : "Add task"}</button></form></section>}
      <section className="card"><h3>{es ? "Notas e investigación" : "Notes & research"}</h3><p className="small muted">{es ? "Visible para los miembros de este proyecto. Verifica las fuentes antes de usarlas." : "Visible to project members. Verify research and sources before relying on them."}</p>
        {notes.length === 0 ? <p className="small muted">{es ? "Aún no hay notas." : "No project notes yet. Save an idea here or send a research answer to this project."}</p> : notes.map((n) => <details key={n.id} className="project-note"><summary>{n.content.split("\n")[0].slice(0, 100)}</summary><pre>{n.content}</pre></details>)}
        {canEdit && <form onSubmit={uploadDocument}><label htmlFor="project-document">{es ? "Añadir un documento" : "Add a document"}</label><input id="project-document" type="file" accept=".pdf,.docx,.pptx,.txt,.md,.markdown" onChange={(e) => setDocument(e.target.files?.[0] || null)} required /><p className="tiny muted">{es ? "PDF, DOCX, PPTX o texto; máximo 10 MB. Se guarda un extracto visible para miembros del proyecto." : "PDF, DOCX, PPTX or text, up to 10 MB. The original is saved privately in Files; a limited text excerpt is shared with project members and may be sent to your AI provider. Deleting the original does not delete the project note."}</p><button className="btn" disabled={busy || !document}>{es ? "Subir y añadir extracto" : "Upload and share excerpt"}</button></form>}
        {canEdit && <form onSubmit={addNote}><label htmlFor="project-note">{es ? "Nueva nota" : "Add a project note"}</label><textarea id="project-note" rows={3} maxLength={16000} required value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn" disabled={busy || !note.trim()}>{es ? "Guardar nota" : "Save note"}</button></form>}
      </section>
    </div>

  </div>;
}
