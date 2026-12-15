import { NextResponse } from "next/server";
import { deleteFileCompletely, exportFileAnalysis, getFileForActor, type FileChunkRecord, type FileRecord } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { deleteObject } from "@/lib/file-storage";

export const dynamic = "force-dynamic";

export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission("files.read");
  const store = getStore();
  const file = await getFileForActor(store, actor, params.id);
  const chunks = (await store.list<FileChunkRecord>("file_chunks", { fileId: file.id }))
    .filter((c) => !c.deletedAt)
    .sort((a, b) => a.index - b.index)
    .map((c) => ({ id: c.id, index: c.index, page: c.page, section: c.section, text: c.text }));
  return NextResponse.json({ file, chunks });
});

export const DELETE = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission("files.write");
  const store = getStore();
  const file = await getFileForActor(store, actor, params.id);
  await deleteObject(file.storagePath);
  const result = await deleteFileCompletely(store, actor, file.id);
  return NextResponse.json({ ok: true, ...result });
});

export const POST = withApi(async (_req, _ctx, params) => {
  // Export analysis (metadata + extracted chunks JSON)
  const { actor } = await requirePermission("files.read");
  const exported = await exportFileAnalysis(getStore(), actor, params.id);
  return NextResponse.json(exported);
});
