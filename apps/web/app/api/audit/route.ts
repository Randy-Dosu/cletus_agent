import { NextResponse } from "next/server";
import { listAuditEvents, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.AUDIT_READ);
  const url = new URL(req.url);
  const events = await listAuditEvents(getStore(), actor.workspaceId, {
    limit: Math.min(500, Number(url.searchParams.get("limit") || 200)),
    action: url.searchParams.get("action") || undefined,
  });
  return NextResponse.json({ events });
});
