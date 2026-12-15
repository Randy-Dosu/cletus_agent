import { NextResponse } from "next/server";
import { listDevices } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const devices = await listDevices(getStore(), actor.workspaceId);
  return NextResponse.json({
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      status: d.status,
      agentVersion: d.agentVersion,
      lastSeenAt: d.lastSeenAt,
      approvedRoots: d.approvedRoots,
      allowlistedApps: d.allowlistedApps,
    })),
  });
});
