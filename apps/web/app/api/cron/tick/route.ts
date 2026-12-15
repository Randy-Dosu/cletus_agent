import { NextResponse } from "next/server";
import { tickJobs } from "@/lib/jobs";
import { withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Worker tick. In production this is invoked by a scheduler (Vercel cron / external job runner)
 * protected by CRON_SECRET. In demo mode it can be called manually or from the UI.
 */
export const POST = withApi(async (req) => {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") || "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : req.headers.get("x-cron-secret") || "";
  const demo = (process.env.CLETUS_MODE || "demo") !== "cloud";
  if (secret) {
    if (provided !== secret) return NextResponse.json({ error: { code: "forbidden", message: "Invalid cron secret" } }, { status: 403 });
  } else if (!demo) {
    return NextResponse.json({ error: { code: "forbidden", message: "CRON_SECRET is not configured" } }, { status: 403 });
  }
  const result = await tickJobs(20);
  return NextResponse.json({ ok: true, ...result });
});

export const GET = POST;
