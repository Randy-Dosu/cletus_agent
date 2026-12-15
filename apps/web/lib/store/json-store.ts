import fs from "node:fs";
import path from "node:path";
import { ALL_COLLECTIONS, matchesFilter, type Collection, type Filter, type Store } from "@cletus/core";
import type { BaseRecord } from "@cletus/core";

const DATA_DIR = process.env.CLETUS_DATA_DIR || path.join(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

interface DbShape {
  [collection: string]: Record<string, BaseRecord>;
}

type Holder = { db: DbShape | null; path: string };
const g = globalThis as unknown as { __cletusJsonStore?: Holder };

function load(): DbShape {
  if (!g.__cletusJsonStore || g.__cletusJsonStore.path !== STORE_FILE) {
    let db: DbShape = {};
    try {
      if (fs.existsSync(STORE_FILE)) db = JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) as DbShape;
    } catch {
      db = {};
    }
    for (const c of ALL_COLLECTIONS) if (!db[c]) db[c] = {};
    g.__cletusJsonStore = { db, path: STORE_FILE };
  }
  return g.__cletusJsonStore!.db!;
}

function save(db: DbShape): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STORE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1), "utf8");
    fs.renameSync(tmp, STORE_FILE);
  } catch (err) {
    console.error("[store] failed to persist json store", err instanceof Error ? err.message : err);
  }
}

export class JsonStore implements Store {
  readonly kind = "json" as const;

  async get<T extends BaseRecord>(collection: Collection, id: string): Promise<T | null> {
    const db = load();
    const r = db[collection]?.[id];
    return r ? (structuredClone(r) as T) : null;
  }

  async list<T extends BaseRecord>(collection: Collection, filter?: Filter): Promise<T[]> {
    const db = load();
    const table = db[collection] || {};
    const out: T[] = [];
    for (const r of Object.values(table)) {
      if (matchesFilter(r as unknown as Record<string, unknown>, filter)) out.push(structuredClone(r) as T);
    }
    return out;
  }

  async insert<T extends BaseRecord>(collection: Collection, record: T): Promise<T> {
    const db = load();
    if (!db[collection]) db[collection] = {};
    if (db[collection][record.id]) throw new Error(`duplicate id ${record.id}`);
    db[collection][record.id] = structuredClone(record);
    save(db);
    return structuredClone(record);
  }

  async update<T extends BaseRecord>(collection: Collection, id: string, patch: Partial<T>): Promise<T> {
    const db = load();
    const existing = db[collection]?.[id];
    if (!existing) throw new Error(`not found ${collection}/${id}`);
    const next = {
      ...existing,
      ...structuredClone(patch),
      id: existing.id,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    } as BaseRecord;
    db[collection][id] = next;
    save(db);
    return structuredClone(next) as T;
  }

  async remove(collection: Collection, id: string): Promise<void> {
    const db = load();
    if (db[collection]?.[id]) {
      delete db[collection][id];
      save(db);
    }
  }

  async reset(): Promise<void> {
    const db = load();
    for (const c of ALL_COLLECTIONS) db[c] = {};
    save(db);
  }
}
