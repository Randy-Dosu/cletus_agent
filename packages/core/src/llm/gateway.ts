import { classifyContent } from "../classification";
import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { log, newCorrelationId } from "../logging";
import { findSecrets, minimizeText } from "../secrets";
import type { Store } from "../store";
import type { Classification, LlmCallRecord, UsageLedgerEntry, Workspace, WorkspaceSettings } from "../types";
import { recordAudit } from "../services/audit-service";
import {
  buildProviders,
  estimateCostUsd,
  type LlmMessage,
  type LlmProvider,
  type LlmResponse,
  type ProviderEnv,
} from "./providers";

/**
 * The single LLM privacy gateway.
 * Every external model call MUST pass through runGateway().
 *
 * AI requests use the configured allowlisted provider without per-request approval.
 * Restricted secrets are blocked, personal information is minimised, and budget,
 * emergency-stop and provider allowlist controls remain enforced.
 */

export interface GatewayActor {
  id: string;
  workspaceId: string;
  role: "owner" | "trusted_user" | "agent";
  permissions: string[];
  status?: string;
}

export interface GatewayInput {
  actor: GatewayActor;
  purpose: string;
  messages: LlmMessage[];
  provider?: string | null;
  model?: string | null;
  conversationId?: string | null;
  taskId?: string | null;
  stepId?: string | null;
  approvalId?: string | null;
  correlationId?: string | null;
  maxTokens?: number;
  temperature?: number;
  /** Explicit pre-classification from the caller (e.g. source files). Never lowers classification. */
  sourceClassification?: Classification;
  sourceItems?: string[];
  /** Message row that triggered this call (bound to any approval request). */
  pendingMessageId?: string | null;
  allowOfflineFallback?: boolean;
  now?: Date;
}

export type GatewayDecision = "auto_allowed" | "approved" | "approval_required";

export interface GatewayResult {
  ok: true;
  decision: GatewayDecision;
  response: LlmResponse;
  classification: Classification;
  provider: string;
  model: string;
  approvalId?: string;
  usageRecorded: boolean;
  correlationId: string;
}

export interface GatewayApprovalRequired {
  ok: false;
  decision: "approval_required";
  approvalId: string;
  classification: Classification;
  categories: string[];
  preview: string;
  reason: string;
  correlationId: string;
}

export type GatewayOutcome = GatewayResult | GatewayApprovalRequired;

export interface GatewayOptions {
  env?: ProviderEnv;
  providers?: Map<string, LlmProvider>;
  /** Test hooks to simulate policy service outage. */
  policyAvailable?: boolean;
  clock?: () => Date;
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getMonthlySpend(store: Store, workspaceId: string, at = new Date()): Promise<number> {
  const entries = await store.list<UsageLedgerEntry>("usage", { workspaceId });
  const key = monthKey(at);
  return entries
    .filter((e) => !e.deletedAt && e.createdAt.startsWith(key))
    .reduce((sum, e) => sum + (e.estimatedCostUsd || 0), 0);
}

export function resolveAllowedProviders(cfg: { llmAllowedProviders: string[]; llmPrimaryProvider: string | null; providers: Map<string, LlmProvider> }): string[] {
  const allowed = new Set<string>();
  for (const p of cfg.llmAllowedProviders) if (cfg.providers.has(p)) allowed.add(p);
  if (cfg.llmPrimaryProvider && cfg.providers.has(cfg.llmPrimaryProvider)) allowed.add(cfg.llmPrimaryProvider);
  if (allowed.size === 0) {
    // No explicit allowlist: only offline (no external disclosure) is permitted.
    if (cfg.providers.has("offline")) allowed.add("offline");
  }
  return Array.from(allowed);
}

export async function runGateway(store: Store, input: GatewayInput, opts: GatewayOptions = {}): Promise<GatewayOutcome> {
  const env = opts.env ?? process.env;
  const providers = opts.providers ?? buildProviders(env);
  const now = opts.clock ? opts.clock() : (input.now ?? new Date());
  const correlationId = input.correlationId ?? newCorrelationId();

  // 1. Fail closed if policy/classification service is unavailable.
  if (opts.policyAvailable === false) {
    await logCall(store, input, { provider: input.provider || "unknown", model: input.model || "unknown", decision: "denied_policy", correlationId, errorCode: ErrorCodes.POLICY_UNAVAILABLE });
    throw new CletusError(ErrorCodes.POLICY_UNAVAILABLE, "Policy service unavailable; external disclosure is blocked (fail closed)", 503);
  }

  // 2. Actor status
  if (input.actor.status && input.actor.status !== "active") {
    throw new CletusError(ErrorCodes.FORBIDDEN, "Account is not active", 403);
  }

  const workspace = input.actor.workspaceId ? await store.get<Workspace>("workspaces", input.actor.workspaceId) : null;
  const settings: WorkspaceSettings = workspace?.settings ?? { language: "en", monthlyBudgetUsd: 10, retentionDays: {} };

  // 2b. Owner emergency stop: halts external disclosure (offline provider still allowed? No — halts LLM disclosure entirely).
  if (settings.emergencyStop) {
    await logCall(store, input, { provider: input.provider || "unknown", model: input.model || "unknown", decision: "denied_policy", correlationId, errorCode: ErrorCodes.EMERGENCY_STOP });
    await recordAudit(store, {
      workspaceId: input.actor.workspaceId, actorId: input.actor.id, action: "llm.request_blocked_emergency_stop", targetType: "llm_call",
      policyDecision: "blocked", outcome: "denied", correlationId, detail: { purpose: input.purpose },
    });
    throw new CletusError(ErrorCodes.EMERGENCY_STOP, "Emergency stop is active: LLM disclosure and automations are halted until the owner turns it off in Settings.", 423);
  }

  // 3. Provider selection + allowlist
  const allowedProviders = resolveAllowedProviders({
    llmAllowedProviders: (env.LLM_ALLOWED_PROVIDERS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    llmPrimaryProvider: env.LLM_PRIMARY_PROVIDER?.trim().toLowerCase() || null,
    providers,
  });
  // Owner-chosen workspace default (Settings → Privacy → Allowed AI provider) wins when allowlisted;
  // otherwise the env primary provider, then the first allowlisted provider.
  const workspaceDefault = settings.defaultProvider && allowedProviders.includes(settings.defaultProvider.toLowerCase()) ? settings.defaultProvider.toLowerCase() : null;
  let providerId = (input.provider || workspaceDefault || env.LLM_PRIMARY_PROVIDER || allowedProviders[0] || "offline").toLowerCase();
  if (!allowedProviders.includes(providerId)) {
    const isExternal = providerId !== "offline";
    if (isExternal && input.allowOfflineFallback && providers.has("offline")) {
      providerId = "offline";
    } else {
      throw new CletusError(ErrorCodes.FORBIDDEN, `Provider "${providerId}" is not on the owner-approved allowlist`, 403);
    }
  }
  const provider = providers.get(providerId);
  if (!provider) throw new CletusError(ErrorCodes.NOT_IMPLEMENTED, `Provider "${providerId}" is not configured`, 400);
  const workspaceModel = settings.defaultModel && provider.models.includes(settings.defaultModel) ? settings.defaultModel : null;
  const model = input.model || workspaceModel || provider.models[0];

  // 4. Secret detection over the full outbound content — hard block.
  const joined = input.messages.map((m) => m.content).join("\n");
  const secrets = findSecrets(joined);
  if (secrets.length > 0) {
    const types = Array.from(new Set(secrets.map((s) => s.type)));
    await logCall(store, input, { provider: providerId, model, decision: "blocked_secret", correlationId, errorCode: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    await recordAudit(store, {
      workspaceId: input.actor.workspaceId,
      actorId: input.actor.id,
      action: "llm.request_blocked_secret",
      targetType: "llm_call",
      policyDecision: "blocked",
      outcome: "denied",
      correlationId,
      detail: { provider: providerId, secretTypes: types },
    });
    throw new CletusError(
      ErrorCodes.RESTRICTED_SECRET_BLOCKED,
      `Blocked: the request contains restricted secrets (${types.join(", ")}). Passwords, API keys, tokens and private keys are never sent to an external model, even with approval.`,
      422,
      { secretTypes: types },
    );
  }

  // 5. Minimise (redact PII) and classify the minimised content.
  const minimizedMessages: LlmMessage[] = input.messages.map((m) => ({ role: m.role, content: minimizeText(m.content).text, ...(m.image ? { image: m.image } : {}) }));
  if (minimizedMessages.some((m) => m.image) && input.purpose !== "chat.reply") {
    throw new CletusError(ErrorCodes.VALIDATION, "Images are only supported for direct chat");
  }
  const minimizedJoined = minimizedMessages.map((m) => m.content).join("\n");
  const cls = classifyContent(minimizedJoined);
  let classification: Classification = minimizedMessages.some((m) => m.image) ? "sensitive" : cls.classification;
  if (input.sourceClassification && input.sourceClassification !== "public") {
    // Derived content inherits the highest source classification.
    const rank = (c: Classification) => (c === "restricted_secret" ? 4 : c === "sensitive" ? 3 : c === "internal" ? 2 : 1);
    if (rank(input.sourceClassification) > rank(classification)) classification = input.sourceClassification;
  }

  // 6. Budget check (monthly ceiling; warn at 70%, hard stop at 100%).
  const spend = await getMonthlySpend(store, input.actor.workspaceId, now);
  const budget = settings.monthlyBudgetUsd ?? 10;
  if (budget > 0 && spend >= budget) {
    await logCall(store, input, { provider: providerId, model, decision: "denied_budget", correlationId, errorCode: ErrorCodes.BUDGET_EXHAUSTED });
    throw new CletusError(ErrorCodes.BUDGET_EXHAUSTED, `Monthly LLM budget of $${budget} is exhausted (spent $${spend.toFixed(2)}). Raise the ceiling in Settings to continue.`, 402);
  }
  if (budget > 0 && spend >= budget * 0.7 && spend - 0 < budget) {
    log("warn", "llm.budget_warning", { workspaceId: input.actor.workspaceId, spend, budget, correlationId });
  }

  // AI requests use the configured, allowlisted provider without an approval prompt.
  // Secret blocking, minimisation, emergency stop and budget checks still apply.
  const decision: GatewayDecision = "auto_allowed";
  const approvalId: string | undefined = undefined;

  // 8. Execute through the provider
  let response: LlmResponse;
  const started = Date.now();
  try {
    response = await provider.chat({
      provider: providerId,
      model,
      messages: minimizedMessages,
      purpose: input.purpose,
      classification,
      correlationId,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "provider error";
    await store.insert<LlmCallRecord>("llm_calls", {
      id: newId("llc"),
      workspaceId: input.actor.workspaceId,
      ownerId: input.actor.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
      actorId: input.actor.id,
      provider: providerId,
      model,
      purpose: input.purpose,
      classification,
      decision: "error",
      approvalId: approvalId ?? null,
      correlationId,
      conversationId: input.conversationId ?? null,
      taskId: input.taskId ?? null,
      latencyMs: Date.now() - started,
      errorCode: message.slice(0, 80),
    });
    throw new CletusError(ErrorCodes.INTERNAL, `Model provider failed: ${message.slice(0, 160)}`, 502);
  }

  // 9. Usage ledger + metadata-only call log
  const cost = estimateCostUsd(providerId, model, response.inputTokens, response.outputTokens);
  await store.insert<UsageLedgerEntry>("usage", {
    id: newId("usg"),
    workspaceId: input.actor.workspaceId,
    ownerId: input.actor.id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
    actorId: input.actor.id,
    provider: providerId,
    model,
    kind: "llm",
    inputTokens: response.inputTokens,
    outputTokens: response.outputTokens,
    estimatedCostUsd: cost,
    correlationId,
    taskId: input.taskId ?? null,
    approved: false,
  });
  await store.insert<LlmCallRecord>("llm_calls", {
    id: newId("llc"),
    workspaceId: input.actor.workspaceId,
    ownerId: input.actor.id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
    actorId: input.actor.id,
    provider: providerId,
    model,
    purpose: input.purpose,
    classification,
    decision,
    approvalId: approvalId ?? null,
    correlationId,
    conversationId: input.conversationId ?? null,
    taskId: input.taskId ?? null,
    inputTokensEstimate: response.inputTokens,
    outputTokensEstimate: response.outputTokens,
    latencyMs: Date.now() - started,
  });
  await recordAudit(store, {
    workspaceId: input.actor.workspaceId,
    actorId: input.actor.id,
    actorType: input.actor.role === "agent" ? "agent" : "user",
    action: "llm.call_auto_allowed",
    targetType: "llm_call",
    policyDecision: "allowed",
    outcome: "success",
    correlationId,
    detail: { provider: providerId, model, purpose: input.purpose, classification, approvalId: approvalId ?? null },
  });
  log("info", "llm.gateway_completed", {
    provider: providerId,
    model,
    decision,
    classification,
    correlationId,
    inputTokens: response.inputTokens,
    outputTokens: response.outputTokens,
  });

  return {
    ok: true,
    decision,
    response,
    classification,
    provider: providerId,
    model,
    approvalId,
    usageRecorded: true,
    correlationId,
  };
}



async function logCall(
  store: Store,
  input: GatewayInput,
  data: { provider: string; model: string; decision: LlmCallRecord["decision"]; correlationId: string; approvalId?: string; errorCode?: string; classification?: Classification },
): Promise<void> {
  try {
    await store.insert<LlmCallRecord>("llm_calls", {
      id: newId("llc"),
      workspaceId: input.actor.workspaceId,
      ownerId: input.actor.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
      actorId: input.actor.id,
      provider: data.provider,
      model: data.model,
      purpose: input.purpose,
      classification: (data.classification ?? "sensitive") as Classification,
      decision: data.decision,
      approvalId: data.approvalId ?? null,
      correlationId: data.correlationId,
      conversationId: input.conversationId ?? null,
      taskId: input.taskId ?? null,
      errorCode: data.errorCode ?? null,
    });
  } catch {
    /* logging failure must not break gateway errors */
  }
}
