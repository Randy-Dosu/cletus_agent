import { describe, expect, it } from "vitest";
import { createProject, MemoryStore, Permission, registerOwner, type GatewayActor, type LlmProvider } from "@cletus/core";
import { addProjectNote, addProjectTask, projectSupervisor, projectWorkspace } from "../lib/projects/workspace";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "project@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  const project = await createProject(store, actor, { name: "Solar study", description: "Explore solar power in Ghana" });
  return { store, actor, project };
}

describe("project learning workspace", () => {
  it("saves research notes and planning tasks to the selected project without executing a job", async () => {
    const { store, actor, project } = await setup();
    await addProjectNote(store, actor, project.id, "Research: Ghana solar\nSources:\n[1] https://example.com/");
    const { task } = await addProjectTask(store, actor, project.id, "Interview potential users");
    const board = await projectWorkspace(store, actor, project.id);
    expect(board.notes[0].content).toContain("https://example.com/");
    expect(board.tasks.map((t) => t.id)).toContain(task.id);
    expect(task.status).toBe("planned");
    expect(await store.list("jobs")).toHaveLength(0);
  });
  it("blocks nonmembers and viewer writes, including saving research", async () => {
    const { store, actor, project } = await setup();
    const outsider: GatewayActor = { id: "outsider", workspaceId: actor.workspaceId, role: "trusted_user", permissions: [Permission.PROJECTS_READ, Permission.PROJECTS_WRITE, Permission.TASKS_WRITE] };
    await expect(projectWorkspace(store, outsider, project.id)).rejects.toThrow();
    const ts = new Date().toISOString();
    await store.insert("project_members", { id: "pm-test", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null, projectId: project.id, userId: outsider.id, role: "viewer" });
    expect((await projectWorkspace(store, outsider, project.id)).canEdit).toBe(false);
    await expect(addProjectNote(store, outsider, project.id, "private note")).rejects.toThrow();
    await expect(addProjectTask(store, outsider, project.id, "task")).rejects.toThrow();
    await expect(projectWorkspace(store, { ...outsider, workspaceId: "other" }, project.id)).rejects.toThrow();
  });
  it("coaches using project context and redacts secrets from research notes, without approval", async () => {
    const { store, actor, project } = await setup();
    await addProjectNote(store, actor, project.id, "Research on Ghana solar. Number 4111111111111111.");
    await addProjectTask(store, actor, project.id, "Explore costs");
    const seen: string[] = [];
    const provider: LlmProvider = { id: "openai", label: "Test", offline: false, models: ["test"], async chat(req) { seen.push(...req.messages.map((m) => m.content)); return { content: "Start by defining your users.", provider: "openai", model: "test", inputTokens: 5, outputTokens: 5, offline: false }; } };
    const answer = await projectSupervisor(store, actor, project.id, "How should I begin?", [], "en", { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) });
    expect(answer).toContain("defining your users");
    expect(seen.join(" ")).toContain("Explore costs");
    expect(seen.join(" ")).toContain("Research on Ghana solar");
    expect(seen.join(" ")).not.toContain("4111111111111111");
    expect(await store.list("approvals", { workspaceId: actor.workspaceId })).toHaveLength(0);
    await expect(projectSupervisor(store, actor, project.id, "Question", Array(9).fill({ role: "user", content: "a" }), "en")).rejects.toThrow();
  });
});
