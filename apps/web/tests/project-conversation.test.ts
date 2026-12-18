import { describe, expect, it } from "vitest";
import { createProject, MemoryStore, Permission, registerOwner, type GatewayActor, type LlmProvider } from "@cletus/core";
import { listSupervisorTurns, sendSupervisorTurn } from "../lib/projects/workspace";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "supervisor@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  const project = await createProject(store, actor, { name: "Thesis", description: "A research project" });
  const seen: string[][] = [];
  const provider: LlmProvider = { id: "openai", label: "test", offline: false, models: ["test"], async chat(req) { seen.push(req.messages.map((m) => m.content)); return { content: `What did you find? ${seen.length}`, provider: "openai", model: "test", inputTokens: 5, outputTokens: 5, offline: false }; } };
  const options = { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) };
  return { store, actor, project, options, seen };
}
describe("shared supervisor conversations", () => {
  it("saves turns and uses server-stored history for follow ups", async () => {
    const { store, actor, project, options, seen } = await setup();
    await sendSupervisorTurn(store, actor, project.id, "My goal is a solar study", "en", options);
    await sendSupervisorTurn(store, actor, project.id, "I surveyed three people", "en", options);
    const turns = await listSupervisorTurns(store, actor, project.id);
    expect(turns).toHaveLength(2);
    expect(seen[1].join(" ")).toContain("My goal is a solar study");
    expect(seen[1].join(" ")).toContain("What did you find? 1");
    expect(turns[1].answer).toContain("What did you find? 2");
  });
  it("limits reads to project members and writes to editors", async () => {
    const { store, actor, project, options } = await setup();
    await sendSupervisorTurn(store, actor, project.id, "Hello", "en", options);
    const viewer: GatewayActor = { id: "viewer", workspaceId: actor.workspaceId, role: "trusted_user", permissions: [Permission.PROJECTS_READ, Permission.PROJECTS_WRITE, Permission.CHAT] };
    await expect(listSupervisorTurns(store, viewer, project.id)).rejects.toThrow();
    const ts = new Date().toISOString();
    await store.insert("project_members", { id: "pm-viewer", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null, projectId: project.id, userId: viewer.id, role: "viewer" });
    expect(await listSupervisorTurns(store, viewer, project.id)).toHaveLength(1);
    await expect(sendSupervisorTurn(store, viewer, project.id, "Can I write?", "en", options)).rejects.toThrow();
    await expect(listSupervisorTurns(store, { ...viewer, workspaceId: "other" }, project.id)).rejects.toThrow();
  });
});

it("returns the most recent 100 project turns in chronological order", async () => {
  const { store, actor, project } = await setup();
  for (let i = 0; i < 105; i++) {
    const ts = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    await store.insert("messages", { id: `turn-${i}`, workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null, projectId: project.id, kind: "project_supervisor_turn", question: `question ${i}`, answer: "answer" });
  }
  const turns = await listSupervisorTurns(store, actor, project.id);
  expect(turns).toHaveLength(100);
  expect(turns[0].question).toBe("question 5");
  expect(turns[99].question).toBe("question 104");
});
