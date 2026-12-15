import {
  processDueJobs,
  runTask,
  getActorForUser,
  type Job,
  type JobHandler,
  type Store,
  type UserProfile,
} from "@cletus/core";
import { getStore } from "@/lib/store";

export interface JobContext {
  store: Store;
}

/** Registers handlers for the durable job queue. */
export async function buildJobHandlers(): Promise<Record<string, JobHandler>> {
  const store = getStore();
  const ctx: JobContext = { store };

  const handlers: Record<string, JobHandler> = {};

  handlers["task.run"] = async (job: Job) => {
    const taskId = String(job.payload.taskId || "");
    const actorId = String(job.payload.actorId || job.ownerId || "");
    if (!taskId || !actorId) throw new Error("task.run missing taskId/actorId");
    const user = await store.get<UserProfile>("users", actorId);
    if (!user) throw new Error("task.run actor not found");
    const actor = await getActorForUser(store, user);
    await runTask(store, actor, taskId);
  };

  // Additional phase handlers register here via dynamic import to avoid cycles.
  try {
    const { registerPhaseJobHandlers } = await import("./job-handlers-extra");
    const extra = await registerPhaseJobHandlers(ctx);
    Object.assign(handlers, extra);
  } catch {
    /* phase handlers not installed yet */
  }

  return handlers;
}

export async function tickJobs(limit = 20): Promise<{ processed: number; failed: number }> {
  const store = getStore();
  const handlers = await buildJobHandlers();
  return processDueJobs(store, handlers, { limit });
}
