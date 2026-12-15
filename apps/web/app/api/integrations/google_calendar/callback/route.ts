import { NextResponse } from "next/server";
import { Permission, verifyOAuthState, exchangeGoogleCode, saveIntegration, getActorForUser, type UserProfile } from "@cletus/core";
import { getStore } from "@/lib/store";
import { appSecret } from "@/lib/env";
import { withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Google OAuth redirect target. Verifies the signed state, exchanges the code and stores encrypted tokens. */
export const GET = withApi(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const redirect = (qs: string) => NextResponse.redirect(new URL(`/app/integrations?${qs}`, url.origin));

  if (error) return redirect(`error=${encodeURIComponent(error)}`);
  if (!code || !state) return redirect("error=missing_code");

  let parsed: { workspaceId: string; userId: string; connectorId: string };
  try {
    parsed = verifyOAuthState(appSecret(), state);
  } catch {
    return redirect("error=invalid_state");
  }

  const store = getStore();
  const user = await store.get<UserProfile>("users", parsed.userId);
  if (!user || user.status !== "active") return redirect("error=invalid_actor");
  const actor = await getActorForUser(store, user);
  if (actor.workspaceId !== parsed.workspaceId) return redirect("error=workspace_mismatch");

  try {
    const bundle = await exchangeGoogleCode(code);
    await saveIntegration(store, actor, appSecret(), {
      connectorId: parsed.connectorId === "google_calendar" || parsed.connectorId === "gmail" || parsed.connectorId === "google_drive" ? parsed.connectorId : "google_calendar",
      bundle,
      scopes: bundle.scope ? bundle.scope.split(/\s+/).filter(Boolean) : undefined,
    });
    return redirect(`connected=${encodeURIComponent(parsed.connectorId)}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "exchange_failed";
    return redirect(`error=${encodeURIComponent(msg.slice(0, 120))}`);
  }
});

export { Permission };
