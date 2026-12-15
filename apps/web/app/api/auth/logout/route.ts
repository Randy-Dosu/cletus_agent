import { NextResponse } from "next/server";
import { SESSION_COOKIE, logout, resolveSession } from "@cletus/core";
import { cookies } from "next/headers";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";

export const POST = withApi(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const store = getStore();
    const resolved = await resolveSession(store, token);
    if (resolved) {
      await logout(store, resolved.session.id, resolved.user.id, resolved.user.workspaceId!);
    }
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
});
