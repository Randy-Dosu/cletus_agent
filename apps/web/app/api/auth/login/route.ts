import { NextResponse } from "next/server";
import { CletusError, ErrorCodes, authRateLimiter, login, loginLockState, recordLoginFailure, recordLoginSuccess, SESSION_COOKIE } from "@cletus/core";
import { getStore } from "@/lib/store";
import { getClientIp, readJson, withApi } from "@/lib/http";
import { sessionCookieOptions } from "@/lib/session";

export const POST = withApi(async (req) => {
  const body = await readJson<{ email?: string; password?: string }>(req);
  if (!body.email || !body.password) {
    return NextResponse.json({ error: { code: "validation_error", message: "Email and password are required" } }, { status: 400 });
  }
  const ip = getClientIp(req) || "unknown";
  const limiter = authRateLimiter();
  const ipLimit = limiter.check(`login:ip:${ip}`);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: { code: "rate_limited", message: `Too many sign-in attempts. Try again in ${Math.ceil(ipLimit.retryAfterMs / 1000)}s.` } },
      { status: 429, headers: { "retry-after": String(Math.ceil(ipLimit.retryAfterMs / 1000)) } },
    );
  }
  const lockKey = `login:acct:${String(body.email).trim().toLowerCase()}`;
  const lock = loginLockState(lockKey);
  if (lock.locked) {
    return NextResponse.json(
      { error: { code: "rate_limited", message: `Account temporarily locked after repeated failed attempts. Try again in ${Math.ceil((lock.retryAfterMs || 0) / 1000)}s.` } },
      { status: 429, headers: { "retry-after": String(Math.ceil((lock.retryAfterMs || 0) / 1000)) } },
    );
  }
  const store = getStore();
  let result;
  try {
    result = await login(store, {
      email: body.email,
      password: body.password,
      ip,
      userAgent: req.headers.get("user-agent"),
    });
  } catch (err) {
    if (err instanceof CletusError && err.code === ErrorCodes.UNAUTHENTICATED) {
      recordLoginFailure(lockKey);
    }
    throw err;
  }
  recordLoginSuccess(lockKey);
  const res = NextResponse.json({ ok: true, mfaRequired: result.mfaRequired, user: { id: result.user.id, displayName: result.user.displayName, role: result.user.role } });
  res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions(result.mfaRequired ? 600 : 12 * 3600));
  return res;
});
