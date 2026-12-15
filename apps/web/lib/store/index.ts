import type { Store } from "@cletus/core";
import { getConfig } from "@/lib/env";
import { JsonStore } from "./json-store";
import { SupabaseStore } from "./supabase-store";

const g = globalThis as unknown as { __cletusStore?: Store };

export function getStore(): Store {
  if (g.__cletusStore) return g.__cletusStore;
  const cfg = getConfig();
  if (cfg.mode === "cloud" && cfg.hasSupabase) {
    g.__cletusStore = new SupabaseStore();
  } else {
    g.__cletusStore = new JsonStore();
  }
  return g.__cletusStore;
}

/** Test helper: replace the active store (used by integration tests). */
export function setStore(store: Store): void {
  g.__cletusStore = store;
}
