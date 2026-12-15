import fs from "node:fs";
import path from "node:path";
import { getConfig } from "@/lib/env";

/**
 * Private object storage.
 * - Demo mode: local filesystem under CLETUS_DATA_DIR (default .data/) for offline dev.
 * - Cloud mode: Supabase private buckets via Storage REST API (service-role key, server-side only).
 * Objects are never public. Keys are namespaced: {workspaceId}/{userId}/{fileId}{ext}
 * (bucket defaults to `uploads`; an explicit bucket prefix like `voice-assets/...` selects that bucket).
 */

const BUCKETS = ["uploads", "artifacts", "project-knowledge", "audio", "voice-assets"] as const;

interface ObjectLocation {
  bucket: string;
  objectPath: string;
}

function splitKey(key: string): ObjectLocation {
  const seg = key.split("/").filter(Boolean);
  if (seg.length > 1 && (BUCKETS as readonly string[]).includes(seg[0])) {
    return { bucket: seg[0], objectPath: seg.slice(1).join("/") };
  }
  return { bucket: "uploads", objectPath: seg.join("/") };
}

interface CloudStorage {
  url: string;
  key: string;
}

/** Supabase Storage is used only in cloud mode with credentials present; otherwise local disk. */
function cloudStorage(): CloudStorage | null {
  const cfg = getConfig();
  if (cfg.mode !== "cloud" || !cfg.hasSupabase) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ""), key };
}

function encodePath(objectPath: string): string {
  return objectPath.split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

function objectUrl(c: CloudStorage, key: string): string {
  const { bucket, objectPath } = splitKey(key);
  return `${c.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(objectPath)}`;
}

async function cloudPut(c: CloudStorage, key: string, data: Uint8Array): Promise<void> {
  const res = await fetch(objectUrl(c, key), {
    method: "POST",
    headers: {
      apikey: c.key,
      authorization: `Bearer ${c.key}`,
      "content-type": "application/octet-stream",
      "x-upsert": "true",
    },
    body: new Uint8Array(data),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`storage upload failed: ${res.status} ${text.slice(0, 200)}`);
  }
}

async function cloudGet(c: CloudStorage, key: string): Promise<Buffer | null> {
  const res = await fetch(objectUrl(c, key), {
    method: "GET",
    headers: { apikey: c.key, authorization: `Bearer ${c.key}` },
    cache: "no-store",
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`storage download failed: ${res.status} ${text.slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function cloudDelete(c: CloudStorage, key: string): Promise<void> {
  try {
    await fetch(objectUrl(c, key), {
      method: "DELETE",
      headers: { apikey: c.key, authorization: `Bearer ${c.key}` },
    });
  } catch {
    /* best effort */
  }
}

function dataRoot(): string {
  return process.env.CLETUS_DATA_DIR || path.join(process.cwd(), ".data");
}

function safeSegment(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function objectKey(workspaceId: string, userId: string, fileId: string, filename: string): string {
  const ext = path.extname(filename).toLowerCase().replace(/[^.a-z0-9]/g, "");
  return `${safeSegment(workspaceId)}/${safeSegment(userId)}/${safeSegment(fileId)}${ext}`;
}

export function resolveObjectPath(key: string): string {
  const root = path.join(dataRoot(), "objects");
  const resolved = path.resolve(root, key);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) {
    throw new Error("Object key escapes storage root");
  }
  return resolved;
}

export async function putObject(key: string, data: Uint8Array): Promise<void> {
  const cloud = cloudStorage();
  if (cloud) return cloudPut(cloud, key, data);
  const full = resolveObjectPath(key);
  await fs.promises.mkdir(path.dirname(full), { recursive: true });
  await fs.promises.writeFile(full, data, { mode: 0o600 });
}

export async function getObject(key: string): Promise<Buffer | null> {
  const cloud = cloudStorage();
  if (cloud) return cloudGet(cloud, key);
  try {
    const full = resolveObjectPath(key);
    return await fs.promises.readFile(full);
  } catch {
    return null;
  }
}

export async function deleteObject(key: string): Promise<void> {
  const cloud = cloudStorage();
  if (cloud) return cloudDelete(cloud, key);
  try {
    await fs.promises.unlink(resolveObjectPath(key));
  } catch {
    /* already gone */
  }
}
