import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import {
  Permission,
  type Notification,
  type NotificationPreferences,
  type Project,
  type ProjectMember,
  type Task,
  type WorkspaceMember,
} from "../types";
import { recordAudit } from "./audit-service";

export const DEFAULT_QUIET_HOURS = { start: "22:00", end: "07:00" };

export interface ScheduledTaskInput {
  title: string;
  goal?: string;
  dueAt?: string | null;
  priority?: "low" | "normal" | "high";
  recurrence?: "none" | "daily" | "weekly" | "monthly" | null;
  projectId?: string | null;
  kind?: "task" | "reminder";
  assigneeId?: string | null;
}

/** Create a scheduled task/reminder with optional recurrence and project/delegation assignment. */
export async function createScheduledTask(store: Store, actor: GatewayActor, input: ScheduledTaskInput): Promise<Task> {
  if (!can(actor, Permission.TASKS_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to create tasks", 403);
  if (!input.title?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Task title is required");
  if (input.dueAt && Number.isNaN(Date.parse(input.dueAt))) throw new CletusError(ErrorCodes.VALIDATION, "dueAt must be an ISO date");
  if (input.assigneeId && input.assigneeId !== actor.id) {
    // Delegation: assignee must be an active member of the same workspace/project.
    const target = (await store.list<WorkspaceMember>("workspace_members", { workspaceId: actor.workspaceId })).find(
      (m) => m.userId === input.assigneeId && m.status === "active" && !m.deletedAt,
    );
    if (!target) throw new CletusError(ErrorCodes.VALIDATION, "Assignee is not an active workspace member");
    if (input.projectId) {
      const pm = (await store.list<ProjectMember>("project_members", { projectId: input.projectId, userId: input.assigneeId })).find((m) => !m.deletedAt);
      if (!pm) throw new CletusError(ErrorCodes.FORBIDDEN, "Assignee is not a member of that project", 403);
    }
    if (actor.role !== "owner" && !can(actor, Permission.PROJECTS_WRITE)) {
      throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to delegate tasks", 403);
    }
  }
  const ts = nowIso();
  const task: Task & { recurrence?: string | null; kind?: string } = {
    id: newId("tsk"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    title: input.title.trim().slice(0, 200),
    goal: (input.goal || input.title).trim(),
    language: "en",
    status: "planned",
    assigneeId: input.assigneeId || actor.id,
    createdBy: actor.id,
    projectId: input.projectId ?? null,
    conversationId: null,
    riskLevel: "L0",
    requiresApproval: false,
    dueAt: input.dueAt ?? null,
    priority: input.priority || "normal",
    recurrence: input.recurrence && input.recurrence !== "none" ? input.recurrence : null,
    kind: input.kind || "task",
  };
  await store.insert("tasks", task as unknown as Task);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "task.scheduled",
    targetType: "task",
    targetId: task.id,
    outcome: "success",
    detail: { recurring: Boolean(task.recurrence), delegated: Boolean(input.assigneeId && input.assigneeId !== actor.id) },
  });
  return task;
}

export async function updateScheduledTask(
  store: Store,
  actor: GatewayActor,
  taskId: string,
  patch: { title?: string; dueAt?: string | null; priority?: "low" | "normal" | "high"; recurrence?: string | null; status?: Task["status"]; assigneeId?: string; completedAt?: string | null },
): Promise<Task> {
  const task = await store.get<Task>("tasks", taskId);
  if (!task || task.deletedAt || task.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Task not found", 404);
  if (task.ownerId !== actor.id && task.assigneeId !== actor.id && actor.role !== "owner") {
    throw new CletusError(ErrorCodes.FORBIDDEN, "Task belongs to another user", 403);
  }
  if (!can(actor, Permission.TASKS_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to edit tasks", 403);
  if (patch.dueAt && Number.isNaN(Date.parse(patch.dueAt))) throw new CletusError(ErrorCodes.VALIDATION, "dueAt must be an ISO date");
  const clean: Record<string, unknown> = {};
  for (const k of ["title", "dueAt", "priority", "recurrence", "status", "assigneeId", "completedAt"] as const) {
    if (patch[k] !== undefined) clean[k] = patch[k];
  }
  if (patch.title) clean.title = patch.title.trim().slice(0, 200);
  // Completing a task stamps completedAt; reopening clears it so lists can group Today / This week correctly.
  if (patch.status === "completed") clean.completedAt = nowIso();
  else if (patch.status !== undefined && patch.status !== task.status) clean.completedAt = null;
  const updated = await store.update<Task>("tasks", taskId, clean as Partial<Task>);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: patch.status === "completed" ? "task.completed" : patch.status && patch.status !== task.status ? "task.reopened" : "task.updated",
    targetType: "task",
    targetId: taskId,
    outcome: "success",
    detail: { fields: Object.keys(clean) },
  });
  return updated;
}

export type Recurrence = "daily" | "weekly" | "monthly";

export function nextOccurrence(fromIso: string, recurrence: Recurrence): string {
  const d = new Date(fromIso);
  if (recurrence === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (recurrence === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (recurrence === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString();
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidClock(t: string): boolean {
  return TIME_RE.test(t);
}

export function getDefaultPreferences(store: Store, actor: GatewayActor): Promise<NotificationPreferences | null> {
  return store.list<NotificationPreferences>("notifications", { userId: actor.id, kind: "preferences" }).then((rows) => rows.find((r) => !r.deletedAt) || null);
}

/** Quiet hours are evaluated in the user's timezone. Overnight windows (start > end) are supported. */
export function inQuietHours(now: Date, prefs: { quietHoursStart: string | null; quietHoursEnd: string | null; timezone: string }): boolean {
  if (!prefs.quietHoursStart || !prefs.quietHoursEnd) return false;
  let local: Date;
  try {
    local = new Date(now.toLocaleString("en-US", { timeZone: prefs.timezone || "UTC" }));
  } catch {
    local = now;
  }
  const minutes = local.getHours() * 60 + local.getMinutes();
  const [sh, sm] = prefs.quietHoursStart.split(":").map(Number);
  const [eh, em] = prefs.quietHoursEnd.split(":").map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (start === end) return false;
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

export function dequeueTimeDuringQuietHours(now: Date, prefs: { quietHoursStart: string | null; quietHoursEnd: string | null; timezone: string }): Date {
  if (!inQuietHours(now, prefs)) return now;
  const [eh, em] = (prefs.quietHoursEnd || "07:00").split(":").map(Number);
  const local = new Date(now.toLocaleString("en-US", { timeZone: prefs.timezone || "UTC" }));
  const next = new Date(local);
  next.setHours(eh, em, 0, 0);
  if (next <= local) next.setDate(next.getDate() + 1);
  const diffMs = next.getTime() - local.getTime();
  return new Date(now.getTime() + diffMs);
}

export async function getNotificationPreferences(store: Store, actor: GatewayActor, timezone: string): Promise<NotificationPreferences> {
  const existing = await store.list<NotificationPreferences>("notifications", { userId: actor.id, type: "preferences" });
  const found = existing.find((r) => !r.deletedAt);
  if (found) return found;
  const ts = nowIso();
  const prefs: NotificationPreferences = {
    id: newId("npr"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    userId: actor.id,
    emailEnabled: false,
    quietHoursStart: DEFAULT_QUIET_HOURS.start,
    quietHoursEnd: DEFAULT_QUIET_HOURS.end,
    briefingEnabled: true,
    briefingCron: "0 8 * * *",
    timezone: timezone || "UTC",
    type: "preferences",
  } as NotificationPreferences;
  await store.insert("notifications", prefs as never);
  return prefs;
}

/** Default alert rules from the design spec (p.28). Keys match the five alerting events. */
export const ALERT_EVENT_DEFAULTS: Record<string, { label: string; priority: "urgent" | "high" | "normal" | "none"; sound: boolean; vibration: boolean; banner: boolean }> = {
  approval_needed: { label: "Approval needed", priority: "urgent", sound: true, vibration: true, banner: true },
  reminder_due: { label: "Reminder due", priority: "urgent", sound: true, vibration: true, banner: true },
  task_attention: { label: "Task needs attention", priority: "high", sound: true, vibration: true, banner: true },
  task_finished: { label: "Task finished", priority: "normal", sound: true, vibration: false, banner: true },
  budget_threshold: { label: "AI budget at 70% and 100%", priority: "normal", sound: false, vibration: false, banner: true },
};

export function defaultAlertPrefs(): NonNullable<NotificationPreferences["alerts"]> {
  const events: Record<string, { sound: boolean; vibration: boolean; banner: boolean }> = {};
  for (const [key, def] of Object.entries(ALERT_EVENT_DEFAULTS)) {
    events[key] = { sound: def.sound, vibration: def.vibration, banner: def.banner };
  }
  return { soundEnabled: true, vibrationEnabled: true, volume: 0.6, urgentBreaksQuietHours: false, events };
}

export async function updateNotificationPreferences(
  store: Store,
  actor: GatewayActor,
  patch: Partial<Pick<NotificationPreferences, "emailEnabled" | "quietHoursStart" | "quietHoursEnd" | "briefingEnabled" | "briefingCron" | "alerts">>,
): Promise<NotificationPreferences> {
  const prefs = await getNotificationPreferences(store, actor, "UTC");
  const clean: Partial<NotificationPreferences> = {};
  if (patch.emailEnabled !== undefined) clean.emailEnabled = Boolean(patch.emailEnabled);
  if (patch.briefingEnabled !== undefined) clean.briefingEnabled = Boolean(patch.briefingEnabled);
  if (patch.briefingCron !== undefined) clean.briefingCron = patch.briefingCron.slice(0, 40);
  if (patch.quietHoursStart !== undefined) {
    if (patch.quietHoursStart !== null && !isValidClock(patch.quietHoursStart)) throw new CletusError(ErrorCodes.VALIDATION, "quietHoursStart must be HH:MM");
    clean.quietHoursStart = patch.quietHoursStart;
  }
  if (patch.quietHoursEnd !== undefined) {
    if (patch.quietHoursEnd !== null && !isValidClock(patch.quietHoursEnd)) throw new CletusError(ErrorCodes.VALIDATION, "quietHoursEnd must be HH:MM");
    clean.quietHoursEnd = patch.quietHoursEnd;
  }
  if (patch.alerts !== undefined) {
    // Merge over defaults so a partial update never drops fields; unknown event keys are ignored.
    const base = { ...defaultAlertPrefs(), ...(prefs.alerts || {}) };
    const incoming = patch.alerts || {};
    const events: Record<string, { sound: boolean; vibration: boolean; banner: boolean }> = { ...base.events };
    for (const key of Object.keys(ALERT_EVENT_DEFAULTS)) {
      if (incoming.events && incoming.events[key]) {
        events[key] = {
          sound: Boolean(incoming.events[key].sound),
          vibration: Boolean(incoming.events[key].vibration),
          banner: Boolean(incoming.events[key].banner),
        };
      }
    }
    const volume = typeof incoming.volume === "number" ? Math.min(1, Math.max(0, incoming.volume)) : base.volume;
    clean.alerts = {
      soundEnabled: incoming.soundEnabled !== undefined ? Boolean(incoming.soundEnabled) : base.soundEnabled,
      vibrationEnabled: incoming.vibrationEnabled !== undefined ? Boolean(incoming.vibrationEnabled) : base.vibrationEnabled,
      volume,
      urgentBreaksQuietHours: incoming.urgentBreaksQuietHours !== undefined ? Boolean(incoming.urgentBreaksQuietHours) : base.urgentBreaksQuietHours,
      events,
    };
  }
  return store.update<NotificationPreferences>("notifications", prefs.id, clean);
}

export interface ReminderTickResult {
  delivered: number;
  deferred: number;
  recurringCreated: number;
}

/**
 * Reminder scheduler tick. A reminder due within the last hour is delivered once (idempotent by
 * notification key `reminder:{taskId}:{dueAt}`), deferred during quiet hours, and recurring tasks
 * get their next occurrence created. Retries never duplicate.
 */
export async function processReminders(store: Store, opts: { now?: Date } = {}): Promise<ReminderTickResult> {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const tasks = await store.list<Task & { recurrence?: string | null; kind?: string }>("tasks");
  const result: ReminderTickResult = { delivered: 0, deferred: 0, recurringCreated: 0 };

  for (const task of tasks) {
    if (task.deletedAt || task.cancelRequested) continue;
    if (!task.dueAt || ["completed", "cancelled", "failed"].includes(task.status)) continue;
    const dueMs = Date.parse(task.dueAt);
    if (Number.isNaN(dueMs) || dueMs > nowMs || dueMs < nowMs - 3600_000) continue; // due and within last hour

    const key = `reminder:${task.id}:${task.dueAt}`;
    const existing = await store.list<Notification>("notifications", { idempotencyKey: key } as never);
    if (existing.length > 0) continue;

    const prefs = await getNotificationPreferences(store, { id: task.assigneeId, workspaceId: task.workspaceId!, role: "owner", permissions: [] }, "UTC");
    const deliverAt = dequeueTimeDuringQuietHours(now, prefs);
    const delayMs = deliverAt.getTime() - nowMs;
    const user = await store.get<import("../types").UserProfile>("users", task.assigneeId);
    const ts = nowIso();
    const notification: Notification & { idempotencyKey?: string; type?: string } = {
      id: newId("ntf"),
      workspaceId: task.workspaceId,
      ownerId: task.assigneeId,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      userId: task.assigneeId,
      kind: "reminder",
      title: task.title,
      body: `Due ${new Date(task.dueAt).toISOString()}${task.recurrence ? ` · repeats ${task.recurrence}` : ""}`,
      channel: prefs.emailEnabled && user?.email ? "email" : "in_app",
      status: deliverAt.getTime() <= nowMs ? "delivered" : "pending",
      scheduledFor: deliverAt.toISOString(),
      deliveredAt: deliverAt.getTime() <= nowMs ? ts : null,
      relatedTaskId: task.id,
      emailOutbox: prefs.emailEnabled && user?.email ? { to: user.email, subject: `Reminder: ${task.title}`, body: `This is a reminder from Cletus: ${task.title} (due ${new Date(task.dueAt).toUTCString()}).` } : null,
      idempotencyKey: key,
    };
    await store.insert("notifications", notification as never);
    if (delayMs > 0) result.deferred++;
    else result.delivered++;
    await recordAudit(store, {
      workspaceId: task.workspaceId,
      actorId: null,
      actorType: "system",
      action: delayMs > 0 ? "reminder.deferred_quiet_hours" : "reminder.delivered",
      targetType: "task",
      targetId: task.id,
      policyDecision: "allowed",
      outcome: "success",
      detail: { channel: notification.channel, recurring: Boolean(task.recurrence) },
    });

    // Recurring: create next occurrence once
    if (task.recurrence && ["daily", "weekly", "monthly"].includes(task.recurrence)) {
      const nextKey = `recur:${task.id}:${task.dueAt}`;
      const nextExisting = await store.list<Task & { recurrenceKey?: string }>("tasks", { recurrenceKey: nextKey });
      if (nextExisting.length === 0) {
        const nextDue = nextOccurrence(task.dueAt, task.recurrence as Recurrence);
        await store.insert("tasks", {
          ...task,
          id: newId("tsk"),
          status: "planned",
          dueAt: nextDue,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          completedAt: null,
          resultSummary: null,
          cancelRequested: false,
          recurrenceKey: nextKey,
        } as never);
        result.recurringCreated++;
      }
    }
  }
  return result;
}

export async function listNotifications(store: Store, actor: GatewayActor, opts: { status?: string; limit?: number } = {}): Promise<Notification[]> {
  const all = (await store.list<Notification>("notifications", { userId: actor.id })).filter((n) => !n.deletedAt && (n as { type?: string }).type !== "preferences");
  return all
    .filter((n) => !opts.status || n.status === opts.status || (opts.status === "unread" && n.status === "delivered"))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, opts.limit ?? 50);
}

export async function markNotificationRead(store: Store, actor: GatewayActor, id: string): Promise<Notification> {
  const n = await store.get<Notification>("notifications", id);
  if (!n || n.deletedAt || n.userId !== actor.id) throw new CletusError(ErrorCodes.NOT_FOUND, "Notification not found", 404);
  return store.update<Notification>("notifications", id, { status: "read" });
}

/** Deliver pending notifications that were deferred during quiet hours and are now due. */
export async function deliverDueNotifications(store: Store, opts: { now?: Date } = {}): Promise<{ delivered: number }> {
  const nowMs = (opts.now ?? new Date()).getTime();
  const pending = (await store.list<Notification>("notifications", { status: "pending" })).filter((n) => !n.deletedAt && Date.parse(n.scheduledFor) <= nowMs);
  let delivered = 0;
  for (const n of pending) {
    await store.update<Notification>("notifications", n.id, { status: "delivered", deliveredAt: nowIso() });
    delivered++;
  }
  return { delivered };
}

export interface BriefingResult {
  title: string;
  body: string;
  counts: { overdue: number; today: number; upcoming: number; pendingApprovals: number };
}

/** Daily briefing for the user (no LLM required; deterministic and private). */
export async function generateBriefing(store: Store, actor: GatewayActor, now: Date = new Date()): Promise<BriefingResult> {
  const tasks = (await store.list<Task>("tasks", { workspaceId: actor.workspaceId })).filter(
    (t) => !t.deletedAt && [t.ownerId, t.assigneeId].includes(actor.id) && !["completed", "cancelled", "failed"].includes(t.status),
  );
  let overdue = 0;
  let today = 0;
  let upcoming = 0;
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(startOfDay.getTime() + 86400_000);
  for (const t of tasks) {
    if (!t.dueAt) continue;
    const due = Date.parse(t.dueAt);
    if (due < now.getTime()) overdue++;
    else if (due < endOfDay.getTime()) today++;
    else if (due < endOfDay.getTime() + 7 * 86400_000) upcoming++;
  }
  const approvals = (await store.list("approvals", { workspaceId: actor.workspaceId, status: "pending" })).filter((a) => !a.deletedAt);
  const body = [
    `Good day. Here is your briefing for ${now.toISOString().slice(0, 10)}:`,
    `- Overdue tasks: ${overdue}`,
    `- Due today: ${today}`,
    `- Upcoming in 7 days: ${upcoming}`,
    `- Pending approvals: ${approvals.length}`,
  ].join("\n");
  await store.insert("notifications", {
    id: newId("ntf"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
    userId: actor.id, kind: "briefing", title: "Daily briefing", body, channel: "in_app", status: "delivered", scheduledFor: now.toISOString(), deliveredAt: nowIso(),
  } as never);
  return { title: "Daily briefing", body, counts: { overdue, today, upcoming, pendingApprovals: approvals.length } };
}

/** Shared project summary with membership check (delegated work view). */
export async function getProjectBoard(store: Store, actor: GatewayActor, projectId: string): Promise<{ project: Project; members: ProjectMember[]; tasks: Task[] }> {
  const project = await store.get<Project>("projects", projectId);
  if (!project || project.deletedAt || project.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Project not found", 404);
  const members = (await store.list<ProjectMember>("project_members", { projectId })).filter((m) => !m.deletedAt);
  const isOwner = actor.role === "owner";
  const member = members.find((m) => m.userId === actor.id);
  if (!isOwner && !member) throw new CletusError(ErrorCodes.FORBIDDEN, "You are not a member of this project", 403);
  const tasks = (await store.list<Task>("tasks", { projectId })).filter((t) => !t.deletedAt);
  return { project, members, tasks };
}
