import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type BaseRecord, type Task, type TaskPlanStep, type TaskStep, type TaskStatus } from "../types";
import { recordAudit } from "./audit-service";
import { createTask, runTask, type RunTaskOptions, type RunTaskResult } from "./task-service";

/**
 * Phase 9 — Multi-step workflows with checkpoints, time/resource budgets, recovery and dry-run.
 */

export interface WorkflowBudget {
  /** Wall-clock budget in seconds for one run (0 = unlimited). */
  timeBudgetSeconds: number;
  /** Max steps executed in one run. */
  maxSteps: number;
  /** Max LLM calls allowed per run (0 = unlimited). */
  maxLlmSteps: number;
}

export interface WorkflowTemplateStep {
  title: string;
  description: string;
  kind: "llm" | "tool" | "manual";
  toolName?: string | null;
  toolArgs?: Record<string, unknown> | null;
  riskLevel: "L0" | "L1" | "L2" | "L3" | "L4";
  requiresApproval?: boolean;
  checkpoint?: boolean;
}

export interface WorkflowTemplate extends BaseRecord {
  name: string;
  description: string;
  /** Optional variables extracted from the goal: {{title}}, {{dueAt}}, etc. */
  steps: WorkflowTemplateStep[];
  budget: WorkflowBudget;
  builtin?: boolean;
  category?: string;
}

export interface WorkflowRun extends BaseRecord {
  templateId: string;
  taskId: string;
  status: "planned" | "running" | "paused_checkpoint" | "awaiting_approval" | "completed" | "partially_completed" | "failed" | "cancelled" | "budget_exceeded";
  goal: string;
  currentStepIndex: number;
  stepsCompleted: number;
  llmStepsUsed: number;
  startedAt: string;
  lastCheckpointAt?: string | null;
  deadlineAt?: string | null;
  result?: string | null;
}

export const DEFAULT_WORKFLOW_BUDGET: WorkflowBudget = { timeBudgetSeconds: 1800, maxSteps: 12, maxLlmSteps: 6 };

export const BUILTIN_WORKFLOWS: Array<Omit<WorkflowTemplate, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt" | "deletedAt">> = [
  {
    name: "Daily planning",
    description: "Review today's tasks, flag risks, propose a schedule.",
    category: "productivity",
    builtin: true,
    budget: { timeBudgetSeconds: 900, maxSteps: 6, maxLlmSteps: 3 },
    steps: [
      { title: "Review goal", description: "Identify the day's priorities from the goal and existing tasks.", kind: "llm", riskLevel: "L0" },
      { title: "Create follow-up tasks", description: "Add the agreed follow-ups to the board.", kind: "tool", toolName: "task.create", toolArgs: {}, riskLevel: "L1", checkpoint: true },
      { title: "Summarize plan", description: "Summarize the plan and state assumptions.", kind: "llm", riskLevel: "L0" },
    ],
  },
  {
    name: "Weekly review",
    description: "Summarize progress, blockers and next steps.",
    category: "productivity",
    builtin: true,
    budget: { timeBudgetSeconds: 1800, maxSteps: 8, maxLlmSteps: 4 },
    steps: [
      { title: "Collect context", description: "Gather what was completed and what is open.", kind: "llm", riskLevel: "L0" },
      { title: "Draft review", description: "Draft the review with evidence and uncertainties.", kind: "llm", riskLevel: "L0", checkpoint: true },
      { title: "Record memory", description: "Propose a durable memory for owner review.", kind: "tool", toolName: "memory.propose", toolArgs: {}, riskLevel: "L1" },
    ],
  },
  {
    name: "Document summary packet",
    description: "Summarize a document and draft next steps.",
    category: "documents",
    builtin: true,
    budget: { timeBudgetSeconds: 1200, maxSteps: 6, maxLlmSteps: 3 },
    steps: [
      { title: "Summarize source", description: "Summarize the source document section by section.", kind: "llm", riskLevel: "L0" },
      { title: "Next steps", description: "List next steps and open questions.", kind: "llm", riskLevel: "L0", checkpoint: true },
    ],
  },
  {
    name: "Developer change flow",
    description: "Plan, edit and test a change in an approved workspace. Push/deploy always need approval.",
    category: "developer",
    builtin: true,
    budget: { timeBudgetSeconds: 2400, maxSteps: 10, maxLlmSteps: 5 },
    steps: [
      { title: "Plan the change", description: "Describe the files to touch and the test strategy.", kind: "llm", riskLevel: "L0" },
      { title: "Run predefined tests", description: "Run the configured test suite (no installs).", kind: "manual", riskLevel: "L1", checkpoint: true },
      { title: "Summarize diff", description: "Summarize what changed and what remains.", kind: "llm", riskLevel: "L0" },
    ],
  },
  {
    name: "Decision support report",
    description: "Produce a structured report: assumptions, options, evidence, uncertainty.",
    category: "decision",
    builtin: true,
    budget: { timeBudgetSeconds: 1500, maxSteps: 8, maxLlmSteps: 4 },
    steps: [
      { title: "State assumptions", description: "List the assumptions and unknowns.", kind: "llm", riskLevel: "L0", checkpoint: true },
      { title: "Compare options", description: "Compare at least two options with evidence and risks.", kind: "llm", riskLevel: "L0" },
      { title: "Recommendation", description: "Give a recommendation with confidence and what would change it.", kind: "llm", riskLevel: "L0" },
    ],
  },
];

/** Create (or list) workflow templates. Built-ins are available to every workspace. */
export async function listWorkflowTemplates(store: Store, actor: { workspaceId: string }): Promise<WorkflowTemplate[]> {
  const ts = nowIso();
  const existingBuiltin = (await store.list<WorkflowTemplate>("workflow_templates", { workspaceId: actor.workspaceId })).filter((t) => !t.deletedAt);
  const out: WorkflowTemplate[] = [...existingBuiltin];
  for (const b of BUILTIN_WORKFLOWS) {
    if (existingBuiltin.some((t) => t.builtin && t.name === b.name)) continue;
    const tpl: WorkflowTemplate = {
      id: newId("wft"), workspaceId: actor.workspaceId, ownerId: null, createdAt: ts, updatedAt: ts, deletedAt: null,
      name: b.name, description: b.description, steps: b.steps, budget: b.budget, builtin: true, category: b.category,
    };
    await store.insert("workflow_templates", tpl);
    out.push(tpl);
  }
  return out;
}

export async function createWorkflowTemplate(
  store: Store,
  actor: { id: string; workspaceId: string; role?: string; permissions?: string[] },
  input: { name: string; description?: string; steps: WorkflowTemplateStep[]; budget?: Partial<WorkflowBudget>; category?: string },
): Promise<WorkflowTemplate> {
  if (!input.name?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Template name is required");
  if (!Array.isArray(input.steps) || input.steps.length === 0) throw new CletusError(ErrorCodes.VALIDATION, "A template needs at least one step");
  if (input.steps.length > 25) throw new CletusError(ErrorCodes.VALIDATION, "A template can have at most 25 steps");
  for (const s of input.steps) {
    if (!s.title?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Every step needs a title");
    if (!["llm", "tool", "manual"].includes(s.kind)) throw new CletusError(ErrorCodes.VALIDATION, `Invalid step kind: ${s.kind}`);
    if (s.kind === "llm" && !["L0", "L1", "L2", "L3", "L4"].includes(s.riskLevel)) throw new CletusError(ErrorCodes.VALIDATION, "Invalid risk level");
    if (s.kind === "tool" && !s.toolName) throw new CletusError(ErrorCodes.VALIDATION, "Tool steps need a toolName");
  }
  const ts = nowIso();
  const tpl: WorkflowTemplate = {
    id: newId("wft"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    name: input.name.trim().slice(0, 100), description: (input.description || "").slice(0, 500),
    steps: input.steps, budget: { ...DEFAULT_WORKFLOW_BUDGET, ...(input.budget || {}) }, builtin: false, category: input.category || "custom",
  };
  await store.insert("workflow_templates", tpl);
  return tpl;
}

function interpolate(value: string, vars: Record<string, string>): string {
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => vars[k] ?? "");
}

/** Convert template steps into a TaskPlanStep[] with variable interpolation. */
export function instantiateTemplate(template: WorkflowTemplate, vars: Record<string, string>): TaskPlanStep[] {
  const goal = vars.goal || "";
  const title = goal.replace(/\s+/g, " ").trim().slice(0, 80) || template.name;
  const defaultArgsFor = (toolName?: string | null): Record<string, unknown> => {
    if (toolName === "task.create") return { title, notes: goal };
    if (toolName === "reminder.create") return { title, dueAt: vars.dueAt || new Date(Date.now() + 86400_000).toISOString() };
    if (toolName === "memory.propose") return { content: goal || template.name, category: "fact" };
    return {};
  };
  return template.steps.map((s) => ({
    title: interpolate(s.title, vars),
    description: interpolate(s.description, vars),
    kind: s.kind,
    toolName: s.toolName ?? undefined,
    toolArgs: s.kind === "tool" ? { ...defaultArgsFor(s.toolName), ...(s.toolArgs ? (JSON.parse(interpolate(JSON.stringify(s.toolArgs), vars)) as Record<string, unknown>) : {}) } : undefined,
    riskLevel: s.riskLevel,
    requiresApproval: Boolean(s.requiresApproval || s.riskLevel === "L3" || s.riskLevel === "L4"),
  }));
}

export interface StartWorkflowInput {
  templateId: string;
  goal: string;
  variables?: Record<string, string>;
  projectId?: string | null;
  /** If true, creates the run + task plan only and does not execute steps. */
  dryRun?: boolean;
  language?: "en" | "es";
}

export interface WorkflowDryRunResult {
  dryRun: true;
  template: { id: string; name: string };
  taskId: string;
  steps: Array<{ index: number; title: string; kind: string; toolName: string | null; riskLevel: string; requiresApproval: boolean; checkpoint: boolean }>;
  budget: WorkflowBudget;
  /** Estimated approval gates (any step with requiresApproval or L3+). */
  approvalGates: number;
  notes: string[];
}

export async function startWorkflow(
  store: Store,
  actor: import("../llm/gateway").GatewayActor,
  input: StartWorkflowInput,
  opts: RunTaskOptions = {},
): Promise<WorkflowDryRunResult | { run: WorkflowRun; task: Task; steps: TaskStep[] }> {
  if (!can(actor, Permission.TASKS_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to start workflows", 403);
  const tpl = await store.get<WorkflowTemplate>("workflow_templates", input.templateId);
  if (!tpl || tpl.deletedAt || tpl.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Workflow template not found", 404);
  const vars: Record<string, string> = { goal: input.goal, ...(input.variables || {}) };
  const plan = instantiateTemplate(tpl, vars);

  if (input.dryRun) {
    const notes: string[] = ["Dry run — no steps were executed; the plan was created for inspection only."];
    const approvalGates = plan.filter((s) => s.requiresApproval).length;
    if (approvalGates > 0) notes.push(`${approvalGates} step(s) will pause for approval before executing.`);
    if (plan.some((s) => s.kind === "manual")) notes.push("Manual steps are acknowledged, not executed.");
    if (tpl.budget.maxSteps < plan.length) notes.push(`Budget allows ${tpl.budget.maxSteps} of ${plan.length} steps per run; the rest continue on resume.`);
    // Create the task in a dry-run state (planned, not executed) so the user can inspect it.
    const { task, steps } = await createTask(store, actor, { title: `${tpl.name}: ${input.goal}`.slice(0, 200), goal: input.goal, projectId: input.projectId ?? null, plan, language: input.language });
    return {
      dryRun: true, template: { id: tpl.id, name: tpl.name }, taskId: task.id,
      steps: plan.map((s, i) => ({ index: i, title: s.title, kind: s.kind, toolName: s.toolName ?? null, riskLevel: s.riskLevel, requiresApproval: Boolean(s.requiresApproval), checkpoint: Boolean(tpl.steps[i]?.checkpoint) })),
      budget: tpl.budget, approvalGates, notes,
    };
  }

  const { task, steps } = await createTask(store, actor, {
    title: `${tpl.name}: ${input.goal}`.slice(0, 200), goal: input.goal, projectId: input.projectId ?? null, plan, language: input.language,
  });
  const ts = nowIso();
  const run: WorkflowRun = {
    id: newId("wfr"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    templateId: tpl.id, taskId: task.id, status: "planned", goal: input.goal, currentStepIndex: 0, stepsCompleted: 0, llmStepsUsed: 0,
    startedAt: ts, lastCheckpointAt: null,
    deadlineAt: tpl.budget.timeBudgetSeconds > 0 ? new Date(Date.now() + tpl.budget.timeBudgetSeconds * 1000).toISOString() : null,
    result: null,
  };
  await store.insert("workflow_runs", run);
  const advanced = await advanceWorkflow(store, actor, run.id, tpl, opts);
  return { run: advanced.run, task: advanced.result.task, steps: advanced.result.steps };
}

/** Continue a workflow run: honours checkpoint pauses, step budgets, LLM budgets and deadlines. */
export async function advanceWorkflow(
  store: Store,
  actor: import("../llm/gateway").GatewayActor,
  runId: string,
  template?: WorkflowTemplate,
  opts: RunTaskOptions = {},
): Promise<{ run: WorkflowRun; result: RunTaskResult }> {
  let run = await store.get<WorkflowRun>("workflow_runs", runId);
  if (!run || run.deletedAt || run.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Workflow run not found", 404);
  const tpl = template ?? (await store.get<WorkflowTemplate>("workflow_templates", run.templateId));
  if (!tpl || tpl.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Workflow template not found", 404);

  if (run.deadlineAt && Date.now() > Date.parse(run.deadlineAt) && !["completed", "partially_completed", "failed", "cancelled"].includes(run.status)) {
    run = await store.update<WorkflowRun>("workflow_runs", run.id, { status: "budget_exceeded", result: "Time budget exceeded; resume to continue." });
    // Task is left resumable (planned) with remaining steps pending.
    const pausedTask = await store.update<Task>("tasks", run.taskId, { status: "paused", error: "Workflow time budget exceeded" });
    return { run, result: { task: pausedTask, steps: [], status: "paused" } };
  }

  // Checkpoint: if the last completed step was a checkpoint, pause before continuing past it.
  const allSteps = (await store.list<TaskStep>("task_steps", { taskId: run.taskId })).filter((s) => !s.deletedAt).sort((a, b) => a.index - b.index);
  const completedSteps = allSteps.filter((s) => s.status === "completed" || s.status === "skipped");
  const lastDone = completedSteps[completedSteps.length - 1];
  if (lastDone && tpl.steps[lastDone.index]?.checkpoint && run.status !== "planned") {
    // Already paused at this checkpoint? Then this is a resume request: clear and continue.
    run = await store.update<WorkflowRun>("workflow_runs", run.id, { lastCheckpointAt: nowIso(), status: "running" });
  } else {
    run = await store.update<WorkflowRun>("workflow_runs", run.id, { status: "running", updatedAt: nowIso() });
  }

  // Step budget: run at most remaining steps allowed in this pass.
  const remainingBudget = Math.max(0, tpl.budget.maxSteps - completedSteps.length);
  const llmRemaining = tpl.budget.maxLlmSteps > 0 ? Math.max(0, tpl.budget.maxLlmSteps - run.llmStepsUsed) : Number.MAX_SAFE_INTEGER;

  // Count pending LLM steps already done this run for LLM budget.
  const maxStepsNow = Math.min(remainingBudget === 0 ? allSteps.length - completedSteps.length : remainingBudget, opts.maxSteps ?? Number.MAX_SAFE_INTEGER);
  let result: RunTaskResult;
  // If no LLM budget remains but LLM steps are pending, pause for budget.
  const nextPending = allSteps.find((s) => s.status === "pending" || (s.status === "awaiting_approval" && s.approvalId));
  if (nextPending?.kind === "llm" && llmRemaining <= 0) {
    run = await store.update<WorkflowRun>("workflow_runs", run.id, { status: "budget_exceeded", result: "LLM step budget reached; resume to continue." });
    const pausedTask = await store.update<Task>("tasks", run.taskId, { status: "paused", error: "LLM step budget reached" });
    return { run, result: { task: pausedTask, steps: allSteps, status: "paused" } };
  }

  const beforeSteps = allSteps.filter((s) => s.status === "completed").length;
  result = await runTask(store, actor, run.taskId, { ...opts, maxSteps: Math.max(1, maxStepsNow) });
  const afterSteps = result.steps.filter((s) => s.status === "completed");
  const llmUsed = run.llmStepsUsed + afterSteps.slice(beforeSteps).filter((s) => s.kind === "llm").length;

  const updatedSteps = result.steps;
  const completedCount = updatedSteps.filter((s) => s.status === "completed").length;
  const lastStep = updatedSteps.filter((s) => s.status === "completed").sort((a, b) => b.index - a.index)[0];
  const hitCheckpoint = lastStep ? Boolean(tpl.steps[lastStep.index]?.checkpoint) && updatedSteps.some((s) => s.status === "pending") : false;
  const allDone = !updatedSteps.some((s) => s.status === "pending" || s.status === "running" || s.status === "awaiting_approval");

  let status: WorkflowRun["status"];
  if (result.status === "awaiting_approval") status = "awaiting_approval";
  else if (result.status === "cancelled") status = "cancelled";
  else if (result.status === "paused") status = "budget_exceeded";
  else if (allDone) status = result.status === "completed" ? "completed" : result.status === "partially_completed" ? "partially_completed" : "failed";
  else if (hitCheckpoint) status = "paused_checkpoint";
  else status = "running";

  run = await store.update<WorkflowRun>("workflow_runs", run.id, {
    status, currentStepIndex: (lastStep?.index ?? 0) + 1, stepsCompleted: completedCount, llmStepsUsed: llmUsed,
    lastCheckpointAt: hitCheckpoint ? nowIso() : run.lastCheckpointAt ?? null,
    result: result.task.resultSummary ?? run.result ?? null,
    updatedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "workflow.advanced", targetType: "workflow_run", targetId: run.id,
    policyDecision: status === "awaiting_approval" ? "approval_required" : "allowed",
    outcome: status === "failed" ? "failure" : status === "awaiting_approval" || status === "paused_checkpoint" ? "pending" : "success",
    detail: { status, stepsCompleted: completedCount, llmStepsUsed: llmUsed },
  });
  return { run, result };
}

/** Resume a paused/awaiting workflow (after checkpoint or approval). */
export async function resumeWorkflow(
  store: Store,
  actor: import("../llm/gateway").GatewayActor,
  runId: string,
  opts: RunTaskOptions = {},
): Promise<{ run: WorkflowRun; result: RunTaskResult }> {
  const run = await store.get<WorkflowRun>("workflow_runs", runId);
  if (!run || run.deletedAt || run.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Workflow run not found", 404);
  if (["completed", "partially_completed", "cancelled"].includes(run.status)) {
    const task = await store.get<Task>("tasks", run.taskId);
    return { run, result: { task: task!, steps: await store.list("task_steps", { taskId: run.taskId }), status: (task?.status ?? "completed") as TaskStatus } };
  }
  return advanceWorkflow(store, actor, runId, undefined, opts);
}

export async function listWorkflowRuns(store: Store, actor: { workspaceId: string }): Promise<WorkflowRun[]> {
  const all = await store.list<WorkflowRun>("workflow_runs", { workspaceId: actor.workspaceId });
  return all.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Recover interrupted tasks/workflows after a service or device interruption.
 * - Tasks stuck in "running" with no step currently running are re-queued as planned.
 * - Tasks awaiting approval whose approval expired are reset to planned for the affected step.
 * - Workflow runs stuck in "running" are paused so they can be resumed explicitly.
 */
export async function recoverInterruptedWork(
  store: Store,
  actor: { workspaceId: string },
  opts: { staleAfterMs?: number; now?: Date } = {},
): Promise<{ tasksRecovered: number; workflowsPaused: number; approvalsExpired: number }> {
  const staleMs = opts.staleAfterMs ?? 10 * 60_000;
  const now = opts.now ?? new Date();
  let tasksRecovered = 0;
  let workflowsPaused = 0;
  let approvalsExpired = 0;

  const tasks = await store.list<Task>("tasks", { workspaceId: actor.workspaceId, status: "running" });
  for (const t of tasks) {
    if (t.deletedAt) continue;
    const steps = (await store.list<TaskStep>("task_steps", { taskId: t.id })).filter((s) => !s.deletedAt);
    const running = steps.find((s) => s.status === "running");
    if (running) {
      const startedAge = running.startedAt ? now.getTime() - Date.parse(running.startedAt) : 0;
      if (startedAge < staleMs) continue;
      await store.update<TaskStep>("task_steps", running.id, { status: "pending", startedAt: null });
    } else if (now.getTime() - Date.parse(t.updatedAt) < staleMs) {
      continue;
    }
    await store.update<Task>("tasks", t.id, { status: "planned", error: "Recovered after interruption — resume to continue" });
    tasksRecovered++;
  }

  // Approvals that expired while a task was waiting leave the step awaiting_approval forever; reset them.
  const awaiting = await store.list<Task>("tasks", { workspaceId: actor.workspaceId, status: "awaiting_approval" });
  for (const t of awaiting) {
    if (t.deletedAt || !t.pendingApprovalId) continue;
    const approval = await store.get<import("../types").Approval>("approvals", t.pendingApprovalId);
    if (approval && approval.status === "pending" && Date.parse(approval.expiresAt) < now.getTime()) {
      await store.update<import("../types").Approval>("approvals", approval.id, { status: "expired" });
      approvalsExpired++;
      const steps = await store.list<TaskStep>("task_steps", { taskId: t.id });
      for (const s of steps) {
        if (s.status === "awaiting_approval" && s.approvalId === approval.id) {
          await store.update<TaskStep>("task_steps", s.id, { status: "pending", approvalId: null });
        }
      }
      await store.update<Task>("tasks", t.id, { status: "planned", pendingApprovalId: null, error: "Approval expired — review and resume" });
      tasksRecovered++;
    }
  }

  const runs = await store.list<WorkflowRun>("workflow_runs", { workspaceId: actor.workspaceId, status: "running" });
  for (const r of runs) {
    if (r.deletedAt) continue;
    if (now.getTime() - Date.parse(r.updatedAt) < staleMs) continue;
    await store.update<WorkflowRun>("workflow_runs", r.id, { status: "paused_checkpoint", lastCheckpointAt: now.toISOString() });
    workflowsPaused++;
  }

  return { tasksRecovered, workflowsPaused, approvalsExpired };
}
