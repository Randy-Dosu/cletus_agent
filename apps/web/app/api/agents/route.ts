import { NextResponse } from "next/server";
import { AGENT_ROLES, Permission, listAgents, listAgentRuns, registerAgent, runTaskWithAgent, routeTaskToAgent } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const store = getStore();
  return NextResponse.json({
    roles: AGENT_ROLES,
    agents: await listAgents(store, actor),
    runs: await listAgentRuns(store, actor),
  });
});

/**
 * POST { action: "route", goal } → deterministic routing suggestion
 * POST { action: "register", name, role, scopes? } → register an agent (owner or integrations.manage)
 * POST { action: "run", agentId, goal } → create + run a task under the agent's intersected scopes
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.INTEGRATIONS_MANAGE);
  const body = await readJson<{ action?: string; agentId?: string; name?: string; role?: string; scopes?: string[]; goal?: string; title?: string; projectId?: string | null }>(req);
  const store = getStore();
  if (body.action === "route") {
    if (!body.goal) return NextResponse.json({ error: { code: "validation_error", message: "goal is required" } }, { status: 400 });
    return NextResponse.json({ ok: true, routing: routeTaskToAgent(body.goal) });
  }
  if (body.action === "register") {
    if (!body.name || !body.role) return NextResponse.json({ error: { code: "validation_error", message: "name and role are required" } }, { status: 400 });
    const agent = await registerAgent(store, actor, { name: body.name, role: body.role, scopes: body.scopes });
    return NextResponse.json({ ok: true, agent });
  }
  if (body.action === "run") {
    if (!body.agentId || !body.goal) return NextResponse.json({ error: { code: "validation_error", message: "agentId and goal are required" } }, { status: 400 });
    const out = await runTaskWithAgent(store, actor, body.agentId, { goal: body.goal, title: body.title, projectId: body.projectId ?? null });
    return NextResponse.json({ ok: true, ...out });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unknown action" } }, { status: 400 });
});
