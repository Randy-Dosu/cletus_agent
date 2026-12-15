import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { log } from "../logging";
import type { Store } from "../store";
import type { Job } from "../types";

export interface EnqueueJobInput {
  type: string;
  payload?: Record<string, unknown>;
  workspaceId?: string | null;
  ownerId?: string | null;
  runAt?: string;
  maxAttempts?: number;
  idempotencyKey?: string | null;
}

/** Durable job queue with idempotency keys, retries and exponential backoff. */
export async function enqueueJob(store: Store, input: EnqueueJobInput): Promise<Job> {
  if (input.idempotencyKey) {
    const existing = await store.list<Job>("jobs", { idempotencyKey: input.idempotencyKey });
    const found = existing.find((j) => !j.deletedAt && j.status !== "failed" && j.status !== "cancelled");
    if (found) return found;
  }
  const ts = nowIso();
  const job: Job = {
    id: newId("job"),
    workspaceId: input.workspaceId ?? null,
    ownerId: input.ownerId ?? null,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    type: input.type,
    payload: input.payload ?? {},
    status: "queued",
    runAt: input.runAt ?? ts,
    attempts: 0,
    maxAttempts: input.maxAttempts ?? 3,
    idempotencyKey: input.idempotencyKey ?? null,
    lastError: null,
    finishedAt: null,
  };
  await store.insert("jobs", job);
  return job;
}

export interface JobHandler {
  (job: Job): Promise<void>;
}

/**
 * Run one queued job (or a bounded batch). On failure the job is retried with backoff up to
 * maxAttempts, then marked failed. Idempotency is the handler's responsibility where external
 * writes are involved; the queue guarantees at-most-one concurrent run per worker.
 */
export async function runJob(store: Store, job: Job, handler: JobHandler): Promise<Job> {
  if (job.status !== "queued" && job.status !== "failed") return job;
  await store.update<Job>("jobs", job.id, { status: "running", attempts: job.attempts + 1 });
  try {
    await handler({ ...job, attempts: job.attempts + 1 });
    return await store.update<Job>("jobs", job.id, { status: "done", finishedAt: nowIso(), lastError: null });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = job.attempts + 1;
    if (attempts >= job.maxAttempts) {
      log("error", "job.failed_permanently", { jobId: job.id, type: job.type, attempts, error: message.slice(0, 120) });
      return await store.update<Job>("jobs", job.id, { status: "failed", lastError: message.slice(0, 300), finishedAt: nowIso() });
    }
    const backoffMs = Math.min(30 * 60_000, 30_000 * 2 ** (attempts - 1));
    log("warn", "job.retry_scheduled", { jobId: job.id, type: job.type, attempts, backoffMs });
    return await store.update<Job>("jobs", job.id, {
      status: "queued",
      lastError: message.slice(0, 300),
      runAt: new Date(Date.now() + backoffMs).toISOString(),
    });
  }
}

export async function processDueJobs(
  store: Store,
  handlers: Record<string, JobHandler>,
  opts: { limit?: number; now?: Date } = {},
): Promise<{ processed: number; failed: number }> {
  const now = (opts.now ?? new Date()).getTime();
  const jobs = (await store.list<Job>("jobs", { status: "queued" })).filter((j) => !j.deletedAt && Date.parse(j.runAt) <= now);
  jobs.sort((a, b) => a.runAt.localeCompare(b.runAt));
  let processed = 0;
  let failed = 0;
  for (const job of jobs.slice(0, opts.limit ?? 20)) {
    const handler = handlers[job.type];
    if (!handler) {
      await store.update<Job>("jobs", job.id, { status: "failed", lastError: `No handler for job type ${job.type}` });
      failed++;
      continue;
    }
    const result = await runJob(store, job, handler);
    processed++;
    if (result.status === "failed") failed++;
  }
  return { processed, failed };
}

export async function cancelJob(store: Store, jobId: string): Promise<Job> {
  const job = await store.get<Job>("jobs", jobId);
  if (!job) throw new CletusError(ErrorCodes.NOT_FOUND, "Job not found", 404);
  if (job.status === "running") throw new CletusError(ErrorCodes.CONFLICT, "Cannot cancel a running job", 409);
  return store.update<Job>("jobs", jobId, { status: "cancelled", finishedAt: nowIso() });
}
