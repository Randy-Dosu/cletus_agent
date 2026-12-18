import { describe, expect, it } from "vitest";
import { createProject, MemoryStore, Permission, registerOwner, type GatewayActor } from "@cletus/core";
import { attachProjectDocument } from "../lib/projects/workspace";
import { monitorProjects, setProjectMonitoring } from "../lib/projects/monitoring";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "monitor@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  const project = await createProject(store, actor, { name: "Study", description: "Research" });
  return { store, actor, project };
}
describe("project documents and check-ins", () => {
  it("shares only explicitly selected owned parsed document excerpts", async () => {
    const { store, actor, project } = await setup(); const ts = new Date().toISOString();
    const file = { id: "file-test", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null, filename: "study.pdf", mime: "application/pdf", size: 100, kind: "pdf", classification: "sensitive", scanStatus: "validated", status: "parsed", storagePath: "private", retained: true, pageCount: 1 };
    await store.insert("files", file);
    await store.insert("file_chunks", { id: "chunk-test", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null, fileId: file.id, index: 0, page: 3, section: null, text: "Research findings" });
    const note = await attachProjectDocument(store, actor, project.id, file.id);
    expect(note.content).toContain("study.pdf"); expect(note.content).toContain("page/slide 3");
    const outsider = { ...actor, id: "another", role: "trusted_user" as const, permissions: [Permission.PROJECTS_READ, Permission.PROJECTS_WRITE, Permission.FILES_READ] };
    await expect(attachProjectDocument(store, outsider, project.id, file.id)).rejects.toThrow();
    await store.update("files", file.id, { status: "uploaded" });
    await expect(attachProjectDocument(store, actor, project.id, file.id)).rejects.toThrow();
  });
  it("checks in only with consent, once per day, and stops when disabled", async () => {
    const { store, actor, project } = await setup(); const date = new Date("2026-12-15T06:00:00Z");
    expect((await monitorProjects(store, "secret", date)).checked).toBe(0);
    await setProjectMonitoring(store, actor, project.id, true, false);
    expect((await monitorProjects(store, "secret", date)).checked).toBe(1);
    expect((await monitorProjects(store, "secret", date)).checked).toBe(0);
    const notifications = await store.list("notifications", { userId: actor.id });
    expect(notifications).toHaveLength(1);
    expect(JSON.stringify(notifications)).toContain("latest results or obstacles");
    await setProjectMonitoring(store, actor, project.id, false, false);
    expect((await monitorProjects(store, "secret", new Date("2026-12-16T06:00:00Z"))).checked).toBe(0);
  });
});
