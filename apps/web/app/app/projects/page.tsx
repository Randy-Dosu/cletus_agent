"use client";
import ProjectCoach from "./ProjectCoach";
import "./projects.css";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface ProjectRow { id: string; name: string; description?: string | null; status?: string; createdAt: string }
interface MemberRow { userId: string; role: string; displayName?: string }
interface TaskRow {
  id: string; title: string; status: string; priority?: string; dueAt?: string | null;
  assigneeId?: string | null; ownerId?: string | null; recurrence?: string | null; kind?: string | null;
}
interface Board { project: ProjectRow; members: MemberRow[]; tasks: TaskRow[] }

const COLUMNS: Array<{ key: string; label: string }> = [
  { key: "draft", label: "Draft" },
  { key: "planned", label: "Planned" },
  { key: "awaiting_approval", label: "Awaiting approval" },
  { key: "queued", label: "Queued" },
  { key: "running", label: "Running" },
  { key: "paused", label: "Paused" },
  { key: "completed", label: "Completed" },
  { key: "partially_completed", label: "Partially completed" },
  { key: "failed", label: "Failed" },
  { key: "cancelled", label: "Cancelled" },
];

export default function ProjectsPage() {
  const { lang } = usePrefs();
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [projectKind, setProjectKind] = useState("general");
  const [githubRepoUrl, setGithubRepoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [members, setMembers] = useState<Array<{ userId: string; displayName: string | null }>>([]);

  const loadProjects = useCallback(async () => {
    const res = await fetch("/api/projects");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setProjects(data.projects || []);
  }, []);

  useEffect(() => {
    loadProjects();
    fetch("/api/members").then((r) => r.json()).then((d) => {
      if (Array.isArray(d.members)) setMembers(d.members.map((m: { userId: string; displayName: string | null }) => ({ userId: m.userId, displayName: m.displayName })));
    }).catch(() => undefined);
  }, [loadProjects]);

  async function openBoard(id: string) {
    setError(null);
    const res = await fetch(`/api/projects/${id}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data?.error?.message || pageLabel("Could not open project", lang)); return; }
    setBoard(data);
  }

  const openProjectId = board?.project.id;
  useEffect(() => {
    if (!openProjectId) return;
    let cancelled = false, pending = false;
    const refresh = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(openProjectId)}`, { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled && [401, 403, 404].includes(res.status)) {
            setBoard((current) => current?.project.id === openProjectId ? null : current);
            setError("Project access was lost. Sign in or check your project membership.");
          }
          return;
        }
        const data = await res.json();
        if (!cancelled) setBoard((current) => current?.project.id === openProjectId ? data : current);
      } catch { /* retry on next refresh */ } finally { pending = false; }
    };
    const timer = window.setInterval(refresh, 5000);
    const onVisibility = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [openProjectId]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/projects", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, description, projectKind, githubRepoUrl, memberIds: memberIds.length ? memberIds : undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Could not create project", lang)); return; }
    setName(""); setDescription(""); setMemberIds([]); setProjectKind("general"); setGithubRepoUrl("");
    loadProjects();
    if (data.project?.id) openBoard(data.project.id);
  }

  async function moveTask(taskId: string, status: string) {
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || "Could not update task");
      if (board) await openBoard(board.project.id);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update task"); }
  }

  const memberName = (id?: string | null) => {
    if (!id) return "";
    return members.find((m) => m.userId === id)?.displayName || board?.members.find((m) => m.userId === id)?.displayName || id.slice(-6);
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Projects", lang)}</div>
          <h1 className="page-title">{pageLabel("Projects", lang)}</h1>
          <div className="page-sub">{lang === "es" ? "Convierte una idea en un proyecto con un supervisor de IA, notas de investigación y un tablero de tareas. Las notas y tareas son visibles para los miembros del proyecto." : "Turn an idea into a project with a supportive AI supervisor, research notes and a shared task board. Project notes and tasks are visible to project members."}</div>
        </div>
        {board && <button className="btn btn-sm" onClick={() => setBoard(null)}>{pageLabel("← All projects", lang)}</button>}
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}

      {!board && (
        <>
          <div className="card">
            <h3>{pageLabel("New project", lang)}</h3>
            <form onSubmit={createProject}>
              <div className="row" style={{ alignItems: "flex-end" }}>
                <div className="field grow"><label htmlFor="p-name">{pageLabel("Name", lang)}</label><input id="p-name" value={name} onChange={(e) => setName(e.target.value)} required /></div>
                <div className="field grow"><label htmlFor="p-desc">{pageLabel("Description", lang)}</label><input id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
              </div>
              <div className="field"><label htmlFor="project-kind">{lang === "es" ? "Tipo de proyecto" : "Project type"}</label><select id="project-kind" value={projectKind} onChange={(e) => setProjectKind(e.target.value)}><option value="general">{lang === "es" ? "General" : "General"}</option><option value="software">{lang === "es" ? "Ingeniería de software" : "Software engineering"}</option></select></div>
              {projectKind === "software" && <div className="field"><label htmlFor="project-repo">{lang === "es" ? "URL del repositorio de GitHub" : "GitHub repository URL"}</label><input id="project-repo" type="url" required value={githubRepoUrl} onChange={(e) => setGithubRepoUrl(e.target.value)} placeholder="https://github.com/owner/repository" /><p className="tiny muted">{lang === "es" ? "Para repositorios privados, conecta GitHub en Integraciones." : "For a private repository, connect GitHub in Integrations. Repository content is read only when you request a review."}</p></div>}
              {members.length > 1 && (
                <div className="row small" style={{ gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                  <span className="muted">{pageLabel("Add members:", lang)}</span>
                  {members.map((m) => (
                    <label key={m.userId} className="small" style={{ display: "flex", gap: 4, alignItems: "center", fontWeight: 400 }}>
                      <input type="checkbox" style={{ width: "auto" }} checked={memberIds.includes(m.userId)}
                        onChange={(e) => setMemberIds(e.target.checked ? [...memberIds, m.userId] : memberIds.filter((x) => x !== m.userId))} />
                      {m.displayName || m.userId.slice(-6)}
                    </label>
                  ))}
                </div>
              )}
              <button className="btn btn-primary" disabled={busy}>{pageLabel("Create project", lang)}</button>
            </form>
          </div>
          <div className="card">
            <h3>{pageLabel("Your projects", lang)}</h3>
            {!projects ? <p className="muted">{pageLabel("Loading…", lang)}</p> : projects.length === 0 ? <p className="muted small">{pageLabel("No projects yet. Create one to share tasks with trusted users.", lang)}</p> : (
              <table>
                <thead><tr><th>{pageLabel("Name", lang)}</th><th>{pageLabel("Description", lang)}</th><th>{pageLabel("Created", lang)}</th><th></th></tr></thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td><strong>{p.name}</strong></td>
                      <td className="small muted">{p.description || "—"}</td>
                      <td className="tiny nowrap">{new Date(p.createdAt).toLocaleDateString()}</td>
                      <td className="right"><button className="btn btn-sm btn-primary" onClick={() => openBoard(p.id)}>{pageLabel("Open board", lang)}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {board && (
        <>
          <div className="card">
            <div className="row between">
              <div>
                <h3 className="mb-0">{board.project.name}</h3>
                <div className="small muted">{board.project.description || pageLabel("No description", lang)}</div>
              </div>
              <div className="row small">
                <span className="muted">{pageLabel("Members:", lang)}</span>
                {board.members.length === 0 ? <span className="muted">{uiLabel("none", lang)}</span> : board.members.map((m) => <span key={m.userId} className="badge">{m.displayName || memberName(m.userId)} · {uiLabel(m.role, lang)}</span>)}
              </div>
            </div>
          </div>

          <ProjectCoach key={board.project.id} projectId={board.project.id} onTaskAdded={() => openBoard(board.project.id)} />
          <h3>{lang === "es" ? "Tablero de tareas" : "Task board"}</h3>
          <p className="small muted">{lang === "es" ? `${board.tasks.filter((t) => ["completed", "done"].includes(t.status)).length} de ${board.tasks.length} tareas completadas` : `${board.tasks.filter((t) => ["completed", "done"].includes(t.status)).length} of ${board.tasks.length} tasks completed`}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
            {COLUMNS.map((col) => {
              const tasks = board.tasks.filter((t) => (t.status === "done" ? "completed" : (t.status || "draft")) === col.key);
              return (
                <div key={col.key} className="card" style={{ minHeight: 100 }}>
                  <div className="row between" style={{ marginBottom: 8 }}>
                    <strong className="small">{uiLabel(col.key, lang)}</strong>
                    <span className="badge">{tasks.length}</span>
                  </div>
                  {tasks.length === 0 && <div className="tiny muted">—</div>}
                  {tasks.map((t) => (
                    <div key={t.id} style={{ border: "1px solid var(--border, #e2e8f0)", borderRadius: 8, padding: 8, marginBottom: 8, background: "var(--surface, transparent)" }}>
                      <div className="small"><strong>{t.title}</strong></div>
                      <div className="tiny muted">
                        {t.dueAt ? `Due ${new Date(t.dueAt).toLocaleDateString()} · ` : ""}
                        {t.assigneeId ? `→ ${memberName(t.assigneeId)}` : "unassigned"}
                        {t.recurrence && t.recurrence !== "none" ? ` · repeats ${uiLabel(t.recurrence, lang)}` : ""}
                      </div>
                      <div style={{ marginTop: 6 }}>
                        <select
                          className="tiny"
                          value={t.status === "done" ? "completed" : t.status}
                          onChange={(e) => moveTask(t.id, e.target.value)}
                          aria-label={`Move ${t.title}`}
                        >
                          {COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
