import { NextResponse } from "next/server";
import { can, inviteTrustedUser, listMembers, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const store = getStore();
  const members = await listMembers(store, actor.workspaceId);
  const users = await Promise.all(members.map((m) => store.get("users", m.userId)));
  return NextResponse.json({
    members: members.map((m, i) => ({
      id: m.id,
      userId: m.userId,
      email: (users[i] as { email?: string } | null)?.email ?? null,
      displayName: (users[i] as { displayName?: string } | null)?.displayName ?? null,
      role: m.role,
      status: m.status,
      permissions: m.permissions,
      joinedAt: m.joinedAt ?? null,
    })),
    canInvite: can(actor, Permission.MEMBERS_INVITE),
  });
});

export const POST = withApi(async (req) => {
  const { actor } = await requireAuth();
  const body = await readJson<{ email?: string; permissions?: string[] }>(req);
  if (!body.email) return NextResponse.json({ error: { code: "validation_error", message: "email is required" } }, { status: 400 });
  const { invitation, token } = await inviteTrustedUser(getStore(), actor, { email: body.email, permissions: body.permissions });
  const base = process.env.CLETUS_PUBLIC_URL || "http://localhost:3000";
  return NextResponse.json({
    ok: true,
    invitation: { id: invitation.id, email: invitation.email, permissions: invitation.permissions, expiresAt: invitation.expiresAt },
    inviteLink: `${base}/invite/${token}`,
  });
});
