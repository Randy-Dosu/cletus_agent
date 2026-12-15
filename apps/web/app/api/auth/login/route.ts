import { NextResponse } from "next/server";
import { login, SESSION_COOKIE } from "@cletus/core";
import { getStore } from "@/lib/store";
import { getClientIp, readJson, withApi } from "@/lib/http";
import { sessionCookieOptions } from "@/lib/session";

export const POST = withApi(async (req) => {
  const body = await readJson<{ email?: string; password?: string }>(req);
  if (!body.email || !body.password) {
    return NextResponse.json({ error: { code: "validation_error", message: "Email and password are required" } }, { status: 400 });
  }
  const store = getStore();
  const result = await login(store, {
    email: body.email,
    password: body.password,
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  const res = NextResponse.json({ ok: true, mfaRequired: result.mfaRequired, user: { id: result.user.id, displayName: result.user.displayName, role: result.user.role } });
  res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions(result.mfaRequired ? 600 : 12 * 3600));
  return res;
});
