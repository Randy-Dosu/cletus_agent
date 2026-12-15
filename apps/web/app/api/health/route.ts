import { NextResponse } from "next/server";
import { APP_VERSION } from "@cletus/core";
import { getConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = getConfig();
  return NextResponse.json({
    ok: true,
    app: "cletus",
    version: APP_VERSION,
    mode: cfg.mode,
    demo: cfg.demo,
    hasSupabase: cfg.hasSupabase,
    time: new Date().toISOString(),
  });
}
