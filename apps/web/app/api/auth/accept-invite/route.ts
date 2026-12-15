import { NextResponse } from "next/server";
import { acceptInvitation } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";

export const POST = withApi(async (req) => {
  const body = await readJson<{ token?: string; displayName?: string; password?: string; language?: "en" | "es"; timezone?: string }>(req);
  if (!body.token || !body.displayName || !body.password) {
    return NextResponse.json({ error: { code: "validation_error", message: "token, displayName and password are required" } }, { status: 400 });
  }
  const result = await acceptInvitation(getStore(), {
    token: body.token,
    displayName: body.displayName,
    password: body.password,
    language: body.language,
    timezone: body.timezone,
  });
  return NextResponse.json({ ok: true, userId: result.user.id });
});
