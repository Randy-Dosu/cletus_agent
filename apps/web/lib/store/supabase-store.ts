import type { BaseRecord, Collection, Filter, Store } from "@cletus/core";

/**
 * Supabase PostgREST document store (cloud mode, server-side only).
 * Uses the service-role key — never import this file from client components.
 *
 * Table layout: id text pk, workspace_id text, owner_id text, data jsonb, created_at, updated_at
 * The full domain record is stored in `data`; explicit columns mirror workspaceId/ownerId for RLS.
 */

interface SupabaseConfig {
  url: string;
  serviceKey: string;
}

function configFromEnv(): SupabaseConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Supabase credentials are not configured");
  return { url: url.replace(/\/$/, ""), serviceKey };
}

export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private cfg: SupabaseConfig;

  constructor(cfg?: SupabaseConfig) {
    this.cfg = cfg ?? configFromEnv();
  }

  private async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.cfg.url}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: this.cfg.serviceKey,
        authorization: `Bearer ${this.cfg.serviceKey}`,
        "content-type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`supabase ${method} ${path} failed: ${res.status} ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? (JSON.parse(text) as unknown) : null;
  }

  private toRow(record: BaseRecord): Record<string, unknown> {
    const { id, workspaceId, ownerId, createdAt, updatedAt, ...rest } = record as unknown as Record<string, unknown>;
    return {
      id,
      workspace_id: workspaceId ?? null,
      owner_id: ownerId ?? null,
      data: { ...rest, createdAt, updatedAt },
      created_at: createdAt,
      updated_at: updatedAt,
    };
  }

  private fromRow<T extends BaseRecord>(row: Record<string, unknown>): T {
    const data = (row.data as Record<string, unknown>) || {};
    const { id, workspaceId, ownerId, createdAt, updatedAt, ...rest } = data;
    return {
      ...rest,
      id: (row.id as string) ?? (id as string),
      workspaceId: (row.workspace_id as string) ?? (workspaceId as string) ?? null,
      ownerId: (row.owner_id as string) ?? (ownerId as string) ?? null,
      createdAt: (row.created_at as string) ?? (createdAt as string),
      updatedAt: (row.updated_at as string) ?? (updatedAt as string),
      deletedAt: (rest.deletedAt as string | null) ?? null,
    } as unknown as T;
  }

  private encodeFilter(filter?: Filter): string {
    const parts: string[] = [];
    if (!filter) return "";
    for (const [k, v] of Object.entries(filter)) {
      if (v === undefined) continue;
      if (v === null) {
        parts.push(`${k}=is.null`);
        continue;
      }
      const col = k === "workspaceId" ? "workspace_id" : k === "ownerId" ? "owner_id" : `data->>${k}`;
      if (Array.isArray(v)) {
        parts.push(`${col}=in.(${v.map((x) => encodeURIComponent(String(x))).join(",")})`);
      } else {
        parts.push(`${col}=eq.${encodeURIComponent(String(v))}`);
      }
    }
    return parts.join("&");
  }

  async get<T extends BaseRecord = BaseRecord>(collection: Collection, id: string): Promise<T | null> {
    const rows = (await this.request("GET", `${collection}?id=eq.${encodeURIComponent(id)}&limit=1`)) as Record<string, unknown>[];
    return rows && rows[0] ? this.fromRow<T>(rows[0]) : null;
  }

  async list<T extends BaseRecord = BaseRecord>(collection: Collection, filter?: Filter): Promise<T[]> {
    const q = this.encodeFilter(filter);
    const rows = (await this.request("GET", `${collection}?select=*${q ? `&${q}` : ""}&limit=1000`)) as Record<string, unknown>[];
    return (rows || []).map((r) => this.fromRow<T>(r));
  }

  async listRecent<T extends BaseRecord = BaseRecord>(collection: Collection, filter: Filter, limit: number): Promise<T[]> {
    const q = this.encodeFilter(filter);
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
    const rows = (await this.request("GET", `${collection}?select=*${q ? `&${q}` : ""}&data->>deletedAt=is.null&order=created_at.desc,id.desc&limit=${safeLimit}`)) as Record<string, unknown>[];
    return (rows || []).map((r) => this.fromRow<T>(r));
  }

  async insert<T extends BaseRecord = BaseRecord>(collection: Collection, record: T): Promise<T> {
    const rows = (await this.request("POST", collection, this.toRow(record), { prefer: "return=representation" })) as Record<string, unknown>[];
    return this.fromRow<T>(rows[0]);
  }

  async update<T extends BaseRecord = BaseRecord>(collection: Collection, id: string, patch: Partial<T>): Promise<T> {
    const existing = await this.get(collection, id);
    if (!existing) throw new Error(`not found ${collection}/${id}`);
    const merged = { ...existing, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() } as BaseRecord;
    const rows = (await this.request("PATCH", `${collection}?id=eq.${encodeURIComponent(id)}`, this.toRow(merged), {
      prefer: "return=representation",
    })) as Record<string, unknown>[];
    return this.fromRow<T>(rows[0]);
  }

  async remove(collection: Collection, id: string): Promise<void> {
    await this.request("DELETE", `${collection}?id=eq.${encodeURIComponent(id)}`);
  }
}
