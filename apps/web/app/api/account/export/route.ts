import { NextResponse } from "next/server";
import type { BaseRecord, Collection } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Export your data (Settings → Privacy → Export your data). Returns a JSON download of everything
 * the signed-in user owns: profile, conversations, messages, tasks, files (metadata), memory,
 * notifications and their own audit trail. Private text stays in the download, never in logs.
 */
export const GET = withApi(async () => {
  const { user } = await requireAuth();
  const store = getStore();
  const owned: Array<[Collection, Record<string, unknown>]> = [
    ["conversations", { ownerId: user.id }],
    ["tasks", { ownerId: user.id }],
    ["files", { ownerId: user.id }],
    ["memory_items", { ownerId: user.id }],
    ["voice_assets", { ownerId: user.id }],
    ["notifications", { ownerId: user.id }],
    ["projects", { ownerId: user.id }],
    ["prep_quizzes", { ownerId: user.id }],
    ["prep_attempts", { ownerId: user.id }],
    ["prep_activity", { ownerId: user.id }],
  ];
  const data: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    account: { id: user.id, email: user.email, displayName: user.displayName, language: user.language, timezone: user.timezone, role: user.role, createdAt: user.createdAt },
  };
  let total = 0;
  for (const [col, filter] of owned) {
    const rows = (await store.list<BaseRecord>(col, filter)).filter((r) => !r.deletedAt);
    if (col === "files") {
      data[col] = rows.map((f) => {
        const { storagePath: _omit, ...rest } = f as unknown as { storagePath?: string };
        return rest;
      });
    } else {
      data[col] = rows;
    }
    total += rows.length;
  }
  const convIds = new Set((data.conversations as Array<{ id: string }>).map((c) => c.id));
  const allMessages = await store.list<BaseRecord>("messages", { ownerId: user.id });
  data.messages = allMessages.filter((m) => !m.deletedAt && (m.ownerId === user.id || convIds.has(String((m as unknown as { conversationId?: string }).conversationId || ""))));
  total += (data.messages as unknown[]).length;
  const taskIds = new Set((data.tasks as Array<{ id: string }>).map((t) => t.id));
  const steps: BaseRecord[] = [];
  for (const id of taskIds) {
    const rows = await store.list<BaseRecord>("task_steps", { taskId: id });
    steps.push(...rows.filter((r) => !r.deletedAt));
  }
  data.task_steps = steps;
  total += steps.length;
  const audit = await store.list<BaseRecord>("audit_events", { actorId: user.id });
  data.audit_events = audit.filter((a) => !a.deletedAt).slice(-500);
  data.recordCount = total + (data.audit_events as unknown[]).length;
  return NextResponse.json(data, {
    headers: {
      "content-disposition": `attachment; filename="cletus-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "no-store",
    },
  });
});
