import { NextResponse } from "next/server";
import { cancelAccountDeletion, scheduleAccountDeletion } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Account deletion (design spec: Settings → Delete account — "Removes your data after 30 days").
 * POST { confirmEmail } schedules deletion; DELETE cancels a pending request.
 */
export const POST = withApi(async (req) => {
  const { actor } = await requireAuth();
  const body = await readJson<{ confirmEmail?: string }>(req);
  const state = await scheduleAccountDeletion(getStore(), actor, { confirmEmail: body.confirmEmail || "" });
  return NextResponse.json({ ok: true, ...state });
});

export const DELETE = withApi(async () => {
  const { user } = await requireAuth();
  const updated = await cancelAccountDeletion(getStore(), user.id);
  return NextResponse.json({ ok: true, deletionScheduledAt: updated?.deletionScheduledAt ?? null });
});
