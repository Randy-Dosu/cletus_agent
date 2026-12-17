import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/session";
import { withApi } from "@/lib/http";
import { runCodeInSandbox } from "@/lib/coding-sandbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

/** Owner-initiated, single-snippet runs; never a host shell or repository operation. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission("chat.use");
  if (actor.role !== "owner") return NextResponse.json({ error: { message: "Only the workspace owner can run code" } }, { status: 403 });
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  try {
    if (!origin || !host || new URL(origin).host !== host || req.headers.get("sec-fetch-site") === "cross-site") throw new Error();
  } catch {
    return NextResponse.json({ error: { message: "Same-origin request required" } }, { status: 403 });
  }
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: { message: "JSON required" } }, { status: 415 });
  const reader = req.body?.getReader();
  if (!reader) return NextResponse.json({ error: { message: "Request body required" } }, { status: 400 });
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 50_000) { await reader.cancel(); return NextResponse.json({ error: { message: "Request too large" } }, { status: 413 }); }
    chunks.push(value);
  }
  let body: { language?: unknown; code?: unknown };
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return NextResponse.json({ error: { message: "Invalid JSON" } }, { status: 400 }); }
  if (!body || (body.language !== "javascript" && body.language !== "python") || typeof body.code !== "string" || !body.code.trim() || Buffer.byteLength(body.code, "utf8") > 32_000) {
    return NextResponse.json({ error: { message: "Choose JavaScript or Python code up to 32 KB" } }, { status: 400 });
  }
  try {
    const result = await runCodeInSandbox(body.language, body.code);
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ error: { message: "Sandbox unavailable or the run timed out. Check Vercel Sandbox access and try again." } }, { status: 503 });
  }
});
