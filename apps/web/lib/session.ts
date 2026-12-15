import { cookies } from "next/headers";
import {
  CletusError,
  ErrorCodes,
  SESSION_COOKIE,
  resolveSession,
  can,
  type Actor,
  type Session,
  type UserProfile,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { getActorForUser } from "@cletus/core";

export interface AuthContext {
  session: Session;
  user: UserProfile;
  actor: Actor;
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const store = getStore();
  const resolved = await resolveSession(store, token);
  if (!resolved) return null;
  const actor = await getActorForUser(store, resolved.user);
  return { session: resolved.session, user: resolved.user, actor };
}

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new CletusError(ErrorCodes.UNAUTHENTICATED, "Sign in required", 401);
  return ctx;
}

export async function requirePermission(permission: string): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (!can(ctx.actor, permission)) throw new CletusError(ErrorCodes.FORBIDDEN, "You do not have permission to do that", 403);
  return ctx;
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd && process.env.CLETUS_ALLOW_INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
