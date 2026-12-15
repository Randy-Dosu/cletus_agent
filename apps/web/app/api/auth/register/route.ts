import { NextResponse } from "next/server";
import { registerOwner } from "@cletus/core";
import { getConfig } from "@/lib/env";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";

export const POST = withApi(async (req) => {
  const body = await readJson<{ email?: string; password?: string; displayName?: string; language?: "en" | "es"; timezone?: string }>(req);
  if (!body.email || !body.password || !body.displayName) {
    return NextResponse.json({ error: { code: "validation_error", message: "email, password and displayName are required" } }, { status: 400 });
  }
  // The first owner can self-register. Once an owner exists, self-registration is closed
  // (invited trusted users accept an invitation instead).
  const store = getStore();
  const owners = await store.list("users", { role: "owner" });
  if (owners.length > 0) {
    return NextResponse.json(
      { error: { code: "forbidden", message: "An owner account already exists. Ask the owner for an invitation." } },
      { status: 403 },
    );
  }
  const cfg = getConfig();
  const result = await registerOwner(
    store,
    {
      email: body.email,
      password: body.password,
      displayName: body.displayName,
      language: body.language,
      timezone: body.timezone,
    },
    { defaultBudgetUsd: cfg.defaultMonthlyBudgetUsd },
  );
  return NextResponse.json({ userId: result.user.id, workspaceId: result.workspace.id });
});
