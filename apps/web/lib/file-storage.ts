import fs from "node:fs";
import path from "node:path";

/**
 * Private local object storage for demo mode. Cloud mode uses Supabase private buckets
 * (never public). Objects are namespaced: {workspaceId}/{userId}/{fileId}{ext}.
 */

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
  const full = resolveObjectPath(key);
  await fs.promises.mkdir(path.dirname(full), { recursive: true });
  await fs.promises.writeFile(full, data, { mode: 0o600 });
}

export async function getObject(key: string): Promise<Buffer | null> {
  try {
    const full = resolveObjectPath(key);
    return await fs.promises.readFile(full);
  } catch {
    return null;
  }
}

export async function deleteObject(key: string): Promise<void> {
  try {
    await fs.promises.unlink(resolveObjectPath(key));
  } catch {
    /* already gone */
  }
}
