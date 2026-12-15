import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, resolvePendingSession, verifyMfaLogin } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { sessionCookieOptions } from "@/lib/session";

export const POST = withApi(async (req) => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in first" } }, { status: 401 });
  const store = getStore();
  const session = await resolvePendingSession(store, token);
  if (!session) return NextResponse.json({ error: { code: "approval_expired", message: "MFA challenge expired; sign in again" } }, { status: 401 });
  const body = await readJson<{ code?: string }>(req);
  if (!body.code) return NextResponse.json({ error: { code: "validation_error", message: "Code is required" } }, { status: 400 });
  const result = await verifyMfaLogin(store, session, body.code);
  const res = NextResponse.json({ ok: true, user: { id: result.user.id, displayName: result.user.displayName, role: result.user.role } });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(12 * 3600));
  return res;
});
