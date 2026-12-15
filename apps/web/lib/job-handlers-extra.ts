import { deliverDueNotifications, expireMemory, expireStaleApprovals, generateBriefing, processReminders, processScheduledDeletions, type JobHandler } from "@cletus/core";
import type { JobContext } from "./jobs";

/**
 * Phase-specific job handlers: reminders, recurring tasks, briefing generation and maintenance.
 */
export async function registerPhaseJobHandlers(ctx: JobContext): Promise<Record<string, JobHandler>> {
  const { store } = ctx;
  const handlers: Record<string, JobHandler> = {};

  handlers["reminders.tick"] = async () => {
    await processReminders(store, { now: new Date() });
    await deliverDueNotifications(store, { now: new Date() });
    await expireMemory(store);
    await expireStaleApprovals(store);
    // Accounts past their 30-day deletion grace period are removed here (idempotent).
    await processScheduledDeletions(store, { now: new Date() });
  };

  handlers["briefing.generate"] = async (job) => {
    const actorId = String(job.ownerId || job.payload.actorId || "");
    const user = await store.get<import("@cletus/core").UserProfile>("users", actorId);
    if (!user) return;
    const { getActorForUser } = await import("@cletus/core");
    const actor = await getActorForUser(store, user);
    await generateBriefing(store, actor, new Date());
  };

  return handlers;
}
