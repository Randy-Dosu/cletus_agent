import { NextResponse } from "next/server";
import { authenticateDevice, completeDeviceCommand } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Agent reports a command result. */
export const POST = withApi(async (req) => {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const store = getStore();
  const device = await authenticateDevice(store, token);
  if (!device) return NextResponse.json({ error: { code: "unauthenticated", message: "Device credential is invalid, expired or revoked" } }, { status: 401 });
  const body = await readJson<{ commandId?: string; ok?: boolean; summary?: string; data?: Record<string, unknown>; error?: string }>(req);
  if (!body.commandId) return NextResponse.json({ error: { code: "validation_error", message: "commandId is required" } }, { status: 400 });
  const updated = await completeDeviceCommand(store, device, body.commandId, {
    ok: Boolean(body.ok),
    summary: (body.summary || "").slice(0, 1000),
    data: body.data,
    error: body.error?.slice(0, 500),
  });
  return NextResponse.json({ ok: true, status: updated.status });
});
