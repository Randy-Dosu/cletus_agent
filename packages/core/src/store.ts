import type { BaseRecord } from "./types";

/** Collections persisted by the store. Names match SQL tables in packages/db/migrations. */
export type Collection =
  | "users"
  | "workspaces"
  | "workspace_members"
  | "invitations"
  | "sessions"
  | "projects"
  | "project_members"
  | "conversations"
  | "messages"
  | "tasks"
  | "task_steps"
  | "approvals"
  | "files"
  | "file_chunks"
  | "memory_items"
  | "integrations"
  | "devices"
  | "device_commands"
  | "voice_assets"
  | "audit_events"
  | "notifications"
  | "jobs"
  | "usage"
  | "llm_calls"
  | "agents"
  | "agent_runs"
  | "workflow_templates"
  | "workflow_runs"
  | "dev_actions"
  | "decision_reports"
  | "change_records"
  | "prep_quizzes"
  | "prep_attempts"
  | "prep_activity";

export const ALL_COLLECTIONS: Collection[] = [
  "users",
  "workspaces",
  "workspace_members",
  "invitations",
  "sessions",
  "projects",
  "project_members",
  "conversations",
  "messages",
  "tasks",
  "task_steps",
  "approvals",
  "files",
  "file_chunks",
  "memory_items",
  "integrations",
  "devices",
  "device_commands",
  "voice_assets",
  "audit_events",
  "notifications",
  "jobs",
  "usage",
  "llm_calls",
  "agents",
  "agent_runs",
  "workflow_templates",
  "workflow_runs",
  "dev_actions",
  "decision_reports",
  "change_records",
  "prep_quizzes",
  "prep_attempts",
  "prep_activity",
];

export type Filter = Partial<{ [K in keyof BaseRecord]: unknown }> & Record<string, unknown>;

/**
 * Uniform document store. Implementations: JSON file store (demo/local) and
 * Supabase PostgREST store (cloud). All records include BaseRecord fields.
 */
export interface Store {
  readonly kind: "json" | "supabase" | "memory";
  get<T extends BaseRecord = BaseRecord>(collection: Collection, id: string): Promise<T | null>;
  list<T extends BaseRecord = BaseRecord>(collection: Collection, filter?: Filter): Promise<T[]>;
  /** Optional server-side newest-first query, used for bounded live views. */
  listRecent?<T extends BaseRecord = BaseRecord>(collection: Collection, filter: Filter, limit: number): Promise<T[]>;
  insert<T extends BaseRecord = BaseRecord>(collection: Collection, record: T): Promise<T>;
  update<T extends BaseRecord = BaseRecord>(collection: Collection, id: string, patch: Partial<T>): Promise<T>;
  remove(collection: Collection, id: string): Promise<void>;
  /** Hard-delete everything (used by tests only). */
  reset?(): Promise<void>;
}

export function matchesFilter(record: Record<string, unknown>, filter?: Filter): boolean {
  if (!filter) return true;
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined) continue;
    if (v === null) {
      if (record[k] !== null && record[k] !== undefined) return false;
      continue;
    }
    if (Array.isArray(v)) {
      if (!v.includes(record[k])) return false;
      continue;
    }
    if (record[k] !== v) return false;
  }
  return true;
}

export function activeOnly<T extends BaseRecord>(records: T[]): T[] {
  return records.filter((r) => !r.deletedAt);
}

/** In-memory store for unit tests. The JSON store shares the same semantics. */
export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private collections = new Map<string, Map<string, BaseRecord>>();

  private col(name: string): Map<string, BaseRecord> {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name)!;
  }

  async get<T extends BaseRecord>(collection: Collection, id: string): Promise<T | null> {
    const r = this.col(collection).get(id);
    return r ? (structuredClone(r) as T) : null;
  }

  async list<T extends BaseRecord>(collection: Collection, filter?: Filter): Promise<T[]> {
    const out: T[] = [];
    for (const r of this.col(collection).values()) {
      if (matchesFilter(r as unknown as Record<string, unknown>, filter)) out.push(structuredClone(r) as T);
    }
    return out;
  }

  async insert<T extends BaseRecord>(collection: Collection, record: T): Promise<T> {
    const c = this.col(collection);
    if (c.has(record.id)) throw new Error(`duplicate id ${record.id}`);
    c.set(record.id, structuredClone(record));
    return structuredClone(record);
  }

  async update<T extends BaseRecord>(collection: Collection, id: string, patch: Partial<T>): Promise<T> {
    const c = this.col(collection);
    const existing = c.get(id);
    if (!existing) throw new Error(`not found ${collection}/${id}`);
    const next = { ...existing, ...structuredClone(patch), updatedAt: patch.updatedAt ?? new Date().toISOString() } as BaseRecord;
    c.set(id, next);
    return structuredClone(next) as T;
  }

  async remove(collection: Collection, id: string): Promise<void> {
    this.col(collection).delete(id);
  }

  async reset(): Promise<void> {
    this.collections = new Map();
  }
}
