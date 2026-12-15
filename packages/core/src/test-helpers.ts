// Re-export of core modules plus small test helpers (kept out of src/index.ts exports).
export * from "./index";
import { getActorForUser } from "./services/workspace-service";
import type { Store } from "./store";
import type { UserProfile } from "./types";
import type { Actor } from "./permissions";

export async function toActorForTest(store: Store, userId: string): Promise<Actor> {
  const user = await store.get<UserProfile>("users", userId);
  if (!user) throw new Error("user not found");
  return getActorForUser(store, user);
}
