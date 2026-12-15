import type { JobHandler } from "@cletus/core";
import type { JobContext } from "./jobs";

/**
 * Phase-specific job handlers are registered here (reminders, calendar, retention, etc.).
 * Returns an empty map until later phases add handlers.
 */
export async function registerPhaseJobHandlers(_ctx: JobContext): Promise<Record<string, JobHandler>> {
  return {};
}
