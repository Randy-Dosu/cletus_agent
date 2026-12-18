import { createHash } from "node:crypto";
import { CletusError, ErrorCodes, Permission, can, getActorForUser, nowIso, type GatewayActor, type Project, type Store, type UserProfile, type Notification } from "@cletus/core";
import { githubSnapshot } from "./github";
import { projectWorkspace } from "./workspace";

type MonitoredProject = Project & { projectKind?: string; githubRepoUrl?: string | null; monitoring?: { enabled: boolean; userId: string; github: boolean } };
type MonitorNotification = Notification & { projectId: string; monitorDate: string };

/** Explicit consent belongs to one project editor and their own GitHub connection. */
export async function setProjectMonitoring(store: Store, actor: GatewayActor, projectId: string, enabled: unknown, github: unknown) {
  const board = await projectWorkspace(store, actor, projectId);
  if (!board.canEdit) throw new CletusError(ErrorCodes.FORBIDDEN, "Only project editors can change monitoring", 403);
  if (typeof enabled !== "boolean" || typeof github !== "boolean") throw new CletusError(ErrorCodes.VALIDATION, "Choose monitoring settings", 400);
  const project = board.project as MonitoredProject;
  if (project.monitoring?.enabled && project.monitoring.userId !== actor.id && actor.role !== "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "Only the person who enabled monitoring or the workspace owner can change it", 403);
  if (enabled && github && (project.projectKind !== "software" || !project.githubRepoUrl || !can(actor, Permission.GITHUB_READ))) throw new CletusError(ErrorCodes.VALIDATION, "A software repository and GitHub read permission are required", 400);
  return store.update<MonitoredProject>("projects", projectId, { monitoring: { enabled, userId: actor.id, github: enabled && github } });
}

/** Daily bounded snapshot, delivered only to the consenting user. No AI call or repository write. */
export async function monitorProjects(store: Store, secret: string, now = new Date(), fetcher?: typeof fetch) {
  const projects = (await store.list<MonitoredProject>("projects")).filter((p) => !p.deletedAt && !p.archived && p.monitoring?.enabled);
  let checked = 0, failed = 0;
  for (const project of projects) {
    const consent = project.monitoring!; const date = now.toISOString().slice(0, 10);
    const id = `ntf_project_${createHash("sha256").update(`${project.id}:${consent.userId}:${date}`).digest("hex").slice(0, 32)}`;
    if (await store.get("notifications", id)) continue;
    try {
      const user = await store.get<UserProfile>("users", consent.userId);
      if (!user || user.deletedAt || user.status !== "active" || user.workspaceId !== project.workspaceId) continue;
      const actor = await getActorForUser(store, user);
      // Re-check both workspace and project access on every run; never fall back to an owner role.
      const members = await store.list("workspace_members", { workspaceId: project.workspaceId!, userId: user.id });
      if (!members.some((m) => !m.deletedAt && (m as unknown as { status: string }).status === "active")) continue;
      const board = await projectWorkspace(store, actor, project.id);
      if (!board.canEdit) continue;
      const latest = await store.get<MonitoredProject>("projects", project.id);
      if (!latest?.monitoring?.enabled || latest.monitoring.userId !== user.id || latest.monitoring.github !== consent.github || latest.githubRepoUrl !== project.githubRepoUrl) continue;
      let body = `Recorded project status: ${board.tasks.filter((t) => t.status === "completed").length} of ${board.tasks.length} tasks completed; ${board.notes.length} saved notes. Open your project, share your latest results or obstacles, and ask your supervisor for next steps.`;
      if (consent.github && project.githubRepoUrl) {
        try {
          const snapshot = await githubSnapshot(store, actor, project.githubRepoUrl, secret, { fetcher, activityOnly: true });
          body += `\nGitHub check: ${snapshot.commits.length} recent commits, ${snapshot.issues.length} issues and ${snapshot.pulls.length} pull requests in a limited sample.${snapshot.warnings.length ? ` Some data was unavailable: ${snapshot.warnings.join(", ")}.` : ""}`;
        } catch { body += "\nGitHub could not be checked. Check your repository link and your own GitHub connection in Integrations."; failed++; }
      }
      // Consent may have been withdrawn while the GitHub request was in flight.
      const current = await store.get<MonitoredProject>("projects", project.id);
      if (!current || current.deletedAt || current.archived || !current.monitoring?.enabled || current.monitoring.userId !== user.id || current.monitoring.github !== consent.github || current.githubRepoUrl !== project.githubRepoUrl) continue;
      const ts = nowIso();
      const notification: MonitorNotification = { id, workspaceId: project.workspaceId, ownerId: user.id, createdAt: ts, updatedAt: ts, deletedAt: null, userId: user.id, kind: "reminder", title: `Project check-in: ${project.name.slice(0, 100)}`, body, channel: "in_app", status: "delivered", scheduledFor: now.toISOString(), deliveredAt: ts, projectId: project.id, monitorDate: date };
      await store.insert("notifications", notification); checked++;
    } catch { failed++; }
  }
  return { checked, failed };
}
