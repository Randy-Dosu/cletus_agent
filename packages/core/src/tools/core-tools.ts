import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { Permission } from "../types";
import { registerTool, type ToolDefinition } from "./registry";

/** Shared zod-free typed validation helpers. */
function requireString(args: Record<string, unknown>, key: string, max = 4000): string {
  const v = args[key];
  if (typeof v !== "string" || !v.trim()) throw new CletusError(ErrorCodes.VALIDATION, `${key} is required`);
  if (v.length > max) throw new CletusError(ErrorCodes.VALIDATION, `${key} is too long`);
  return v.trim();
}

function optionalString(args: Record<string, unknown>, key: string, max = 4000): string | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new CletusError(ErrorCodes.VALIDATION, `${key} must be a string`);
  if (v.length > max) throw new CletusError(ErrorCodes.VALIDATION, `${key} is too long`);
  return v.trim();
}

export function buildTaskTool(): ToolDefinition {
  return {
    name: "task.create",
    description: "Create a task or reminder in the workspace task board.",
    riskLevel: "L1",
    requiresApproval: false,
    scopes: [Permission.TASKS_WRITE],
    validate(args) {
      const o = (args || {}) as Record<string, unknown>;
      const title = requireString(o, "title", 200);
      const dueAt = optionalString(o, "dueAt", 64) || null;
      const priority = optionalString(o, "priority", 16) || "normal";
      const recurrence = optionalString(o, "recurrence", 32) || null;
      if (dueAt && Number.isNaN(Date.parse(dueAt))) throw new CletusError(ErrorCodes.VALIDATION, "dueAt must be an ISO date");
      return { title, notes: optionalString(o, "notes", 2000) || "", dueAt, priority, recurrence };
    },
    async execute(ctx, args) {
      const store = ctx.store as import("../store").Store;
      const ts = nowIso();
      const task = {
        id: newId("tsk"),
        workspaceId: ctx.workspaceId,
        ownerId: ctx.actor.id,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
        title: String(args.title),
        goal: String(args.notes || args.title),
        language: "en" as const,
        status: "planned" as const,
        assigneeId: ctx.actor.id,
        createdBy: ctx.actor.id,
        riskLevel: "L0" as const,
        requiresApproval: false,
        dueAt: (args.dueAt as string) || null,
        priority: (args.priority as "low" | "normal" | "high") || "normal",
        recurrence: args.recurrence as string | null,
        kind: "reminder" as const,
      };
      await store.insert("tasks", task as never);
      return { ok: true, summary: `Created task "${task.title}"`, data: { taskId: task.id } };
    },
  };
}

export function buildReminderTool(): ToolDefinition {
  return {
    name: "reminder.create",
    description: "Schedule a reminder; stored for in-app and email outbox notification respecting quiet hours.",
    riskLevel: "L1",
    requiresApproval: false,
    scopes: [Permission.TASKS_WRITE],
    validate(args) {
      const o = (args || {}) as Record<string, unknown>;
      const title = requireString(o, "title", 200);
      const dueAt = requireString(o, "dueAt", 64);
      if (Number.isNaN(Date.parse(dueAt))) throw new CletusError(ErrorCodes.VALIDATION, "dueAt must be an ISO date");
      return { title, dueAt, recurrence: optionalString(o, "recurrence", 32) || null };
    },
    async execute(ctx, args) {
      const store = ctx.store as import("../store").Store;
      const ts = nowIso();
      const task = {
        id: newId("tsk"),
        workspaceId: ctx.workspaceId,
        ownerId: ctx.actor.id,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
        title: String(args.title),
        goal: String(args.title),
        language: "en" as const,
        status: "planned" as const,
        assigneeId: ctx.actor.id,
        createdBy: ctx.actor.id,
        riskLevel: "L0" as const,
        requiresApproval: false,
        dueAt: String(args.dueAt),
        priority: "normal" as const,
        recurrence: (args.recurrence as string | null) ?? null,
        kind: "reminder" as const,
      };
      await store.insert("tasks", task as never);
      return { ok: true, summary: `Reminder set for ${new Date(String(args.dueAt)).toISOString()}`, data: { taskId: task.id } };
    },
  };
}

export function buildMemoryTool(): ToolDefinition {
  return {
    name: "memory.propose",
    description: "Propose a memory item for owner review (stored with provenance).",
    riskLevel: "L1",
    requiresApproval: false,
    scopes: [Permission.MEMORY_WRITE],
    validate(args) {
      const o = (args || {}) as Record<string, unknown>;
      return { content: requireString(o, "content", 2000), category: optionalString(o, "category", 40) || "preference" };
    },
    async execute(ctx, args) {
      const store = ctx.store as import("../store").Store;
      const ts = nowIso();
      await store.insert("memory_items" as never, {
        id: newId("mem"),
        workspaceId: ctx.workspaceId,
        ownerId: ctx.actor.id,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
        scope: "personal",
        projectId: null,
        category: args.category,
        content: args.content,
        source: "assistant",
        sourceRef: ctx.taskId ?? null,
        confidence: 0.7,
        status: "proposed",
        expiresAt: null,
      } as never);
      return { ok: true, summary: "Memory item proposed for your review" };
    },
  };
}

/** Registers core tools that don't depend on later-phase services. Later phases register more. */
export function registerCoreTools(): void {
  for (const def of [buildTaskTool(), buildReminderTool(), buildMemoryTool()]) {
    try {
      registerTool(def);
    } catch {
      /* already registered */
    }
  }
}
