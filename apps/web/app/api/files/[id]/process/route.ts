import { NextResponse } from "next/server";
import { describeParseError, parseFile } from "@/lib/files/parsers";
import { getObject } from "@/lib/file-storage";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getFileForActor, storeParsedFile, type FileRecord } from "@cletus/core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Parse a quarantined file into citation-addressable chunks. Explicit user instruction only. */
export const POST = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission("files.write");
  const store = getStore();
  const file = await getFileForActor(store, actor, params.id);
  if (file.status === "parsed") {
    return NextResponse.json({ ok: true, alreadyParsed: true, pageCount: file.pageCount });
  }
  const buf = await getObject(file.storagePath);
  if (!buf) return NextResponse.json({ error: { code: "not_found", message: "Stored object is missing" } }, { status: 404 });

  try {
    const parsed = await parseFile(file.kind, buf, file.filename);
    const result = await storeParsedFile(store, actor, file, parsed.pages, parsed.chunks);
    await store.update<FileRecord>("files", file.id, { scanStatus: "validated" });
    return NextResponse.json({ ok: true, pages: parsed.pages.length, chunks: result.chunkCount, classification: result.classification, truncated: parsed.truncated });
  } catch (err) {
    await store.update<FileRecord>("files", file.id, { status: "failed", scanStatus: "rejected", error: describeParseError(err, file.filename) });
    return NextResponse.json({ error: { code: "malicious_file_rejected", message: describeParseError(err, file.filename) } }, { status: 422 });
  }
});
