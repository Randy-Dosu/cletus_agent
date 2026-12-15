import { CletusError, ErrorCodes } from "../errors";
import { isExpired, newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type MemoryItem } from "../types";
import { recordAudit } from "./audit-service";

export const MEMORY_CATEGORIES = ["preference", "fact", "commitment", "decision", "person", "project", "other"] as const;

export async function proposeMemory(
  store: Store,
  actor: GatewayActor,
  input: { content: string; category?: string; scope?: "personal" | "project"; projectId?: string | null; source?: string; confidence?: number; expiresAt?: string | null },
): Promise<MemoryItem> {
  if (!can(actor, Permission.MEMORY_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to write memory", 403);
  if (!input.content?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Memory content is required");
  const category = (MEMORY_CATEGORIES as readonly string[]).includes(input.category || "") ? input.category! : "other";
  const dup = (await store.list<MemoryItem>("memory_items", { ownerId: actor.id })).find(
    (m) => !m.deletedAt && m.status !== "archived" && normalizeText(m.content) === normalizeText(input.content),
  );
  if (dup && dup.category === category) return dup; // deduplicate
  const ts = nowIso();
  const item: MemoryItem = {
    id: newId("mmr"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    scope: input.scope === "project" ? "project" : "personal",
    projectId: input.scope === "project" ? input.projectId ?? null : null,
    category,
    content: input.content.trim().slice(0, 2000),
    source: input.source || "user",
    sourceRef: null,
    confidence: Math.max(0, Math.min(1, input.confidence ?? 0.8)),
    status: "proposed",
    expiresAt: input.expiresAt ?? null,
  };
  await store.insert("memory_items", item);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "memory.proposed",
    targetType: "memory_item",
    targetId: item.id,
    outcome: "success",
    detail: { category, scope: item.scope },
  });
  return item;
}

function normalizeText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Personal memory is private to its owner; project memory is visible to project members passed in. */
export async function listMemory(
  store: Store,
  actor: GatewayActor,
  opts: { includeArchived?: boolean; projectIds?: string[] } = {},
): Promise<MemoryItem[]> {
  const items = (await store.list<MemoryItem>("memory_items", { ownerId: actor.id })).filter((m) => !m.deletedAt);
  const now = Date.now();
  return items.filter((m) => {
    if (!opts.includeArchived && m.status === "archived") return false;
    if (m.expiresAt && Date.parse(m.expiresAt) <= now) return false;
    if (m.scope === "project" && m.projectId && opts.projectIds && !opts.projectIds.includes(m.projectId)) return false;
    return true;
  });
}

export async function updateMemory(
  store: Store,
  actor: GatewayActor,
  id: string,
  patch: { content?: string; category?: string; status?: "proposed" | "active" | "archived"; expiresAt?: string | null; confidence?: number },
): Promise<MemoryItem> {
  const item = await store.get<MemoryItem>("memory_items", id);
  if (!item || item.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Memory item not found", 404);
  if (item.ownerId !== actor.id) throw new CletusError(ErrorCodes.FORBIDDEN, "Memory is private to its owner", 403);
  const clean: Partial<MemoryItem> = {};
  if (patch.content !== undefined) clean.content = patch.content.trim().slice(0, 2000);
  if (patch.category && (MEMORY_CATEGORIES as readonly string[]).includes(patch.category)) clean.category = patch.category;
  if (patch.status) clean.status = patch.status;
  if (patch.expiresAt !== undefined) clean.expiresAt = patch.expiresAt;
  if (patch.confidence !== undefined) clean.confidence = Math.max(0, Math.min(1, patch.confidence));
  const updated = await store.update<MemoryItem>("memory_items", id, clean);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "memory.updated",
    targetType: "memory_item",
    targetId: id,
    outcome: "success",
    detail: { fields: Object.keys(clean) },
  });
  return updated;
}

export async function deleteMemory(store: Store, actor: GatewayActor, id: string): Promise<void> {
  const item = await store.get<MemoryItem>("memory_items", id);
  if (!item || item.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Memory item not found", 404);
  if (item.ownerId !== actor.id) throw new CletusError(ErrorCodes.FORBIDDEN, "Memory is private to its owner", 403);
  await store.update<MemoryItem>("memory_items", id, { deletedAt: nowIso(), status: "archived" });
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "memory.deleted",
    targetType: "memory_item",
    targetId: id,
    outcome: "success",
  });
}

/** Retrieval is scoped to the actor's own active memory (and optional shared project ids). */
export async function retrieveMemory(store: Store, actor: GatewayActor, query: string, opts: { projectIds?: string[]; limit?: number } = {}): Promise<MemoryItem[]> {
  const items = (await listMemory(store, actor, { projectIds: opts.projectIds })).filter((m) => m.status === "active");
  const terms = new Set(normalizeText(query).split(" ").filter((t) => t.length > 2));
  if (terms.size === 0) return items.slice(0, opts.limit ?? 10);
  return items
    .map((m) => ({ m, score: Array.from(terms).filter((t) => normalizeText(m.content).includes(t)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.m.confidence - a.m.confidence)
    .slice(0, opts.limit ?? 10)
    .map((x) => x.m);
}

export async function exportMemory(store: Store, actor: GatewayActor) {
  const items = await listMemory(store, actor, { includeArchived: true });
  return { exportedAt: nowIso(), items: items.map((m) => ({ id: m.id, category: m.category, content: m.content, source: m.source, confidence: m.confidence, status: m.status, expiresAt: m.expiresAt, createdAt: m.createdAt })) };
}

export async function expireMemory(store: Store, workspaceId?: string): Promise<number> {
  const items = await store.list<MemoryItem>("memory_items", workspaceId ? { workspaceId } : undefined);
  let count = 0;
  for (const m of items) {
    if (!m.deletedAt && m.expiresAt && isExpired(m.expiresAt) && m.status !== "archived") {
      await store.update<MemoryItem>("memory_items", m.id, { status: "archived" });
      count++;
    }
  }
  return count;
}
