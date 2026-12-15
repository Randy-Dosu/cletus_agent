import { NextResponse } from "next/server";
import { getProjectBoard, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Project board: project details, members and all tasks (shared visibility for project members). */
export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  const board = await getProjectBoard(getStore(), actor, params.id);
  return NextResponse.json({ ok: true, ...board });
});
