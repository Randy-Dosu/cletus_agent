import { NextResponse } from "next/server";
import {
  MAX_FILE_BYTES,
  MAX_USER_BYTES,
  Permission,
  listFilesForActor,
  newId,
  validateUpload,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { objectKey, putObject } from "@/lib/file-storage";
import { registerIncomingFile } from "@cletus/core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.FILES_READ);
  const store = getStore();
  const files = await listFilesForActor(store, actor);
  const usedBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
  return NextResponse.json({ files, usedBytes, quotaBytes: MAX_USER_BYTES, maxFileBytes: MAX_FILE_BYTES });
});

/**
 * Single-request upload for self-hosted/demo mode (validate signature, quarantine, store privately).
 * Files are quarantined and require an explicit instruction to process — upload alone never executes.
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.FILES_WRITE);
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: { code: "validation_error", message: "multipart/form-data required" } }, { status: 400 });
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: { code: "validation_error", message: "file field is required" } }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: { code: "quota_exceeded", message: "File exceeds the 10 MB per-file limit" } }, { status: 413 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const validation = validateUpload(file.name, buf.byteLength, new Uint8Array(buf));
  if (!validation.ok) {
    return NextResponse.json({ error: { code: "unsupported_file", message: validation.reason } }, { status: 415 });
  }
  const fileId = newId("fil");
  const key = objectKey(actor.workspaceId, actor.id, fileId, file.name);
  await putObject(key, new Uint8Array(buf)); // quarantine storage first
  const record = await registerIncomingFile(getStore(), actor, {
    id: fileId,
    filename: file.name,
    mime: validation.mime!,
    size: buf.byteLength,
    kind: validation.declaredKind!,
    storagePath: key,
    retained: form.get("retained") !== "false",
    firstBytes: new Uint8Array(buf.slice(0, 2048)),
  });
  return NextResponse.json({
    ok: true,
    file: { ...record, storagePath: key, scanStatus: "quarantined", status: "uploaded" },
    note: "File quarantined. Choose an instruction (summarise, ask, etc.) — upload alone does not execute anything.",
  });
});
