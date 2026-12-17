import { classifyContent } from "../classification";
import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { log, newCorrelationId } from "../logging";
import { findSecrets, minimizeText } from "../secrets";
import type { Store } from "../store";
import type { Classification, LlmCallRecord, UsageLedgerEntry, Workspace, WorkspaceSettings } from "../types";
import { consumeApproval, createApproval } from "../services/approval-service";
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
 * Policy `approve_sensitive`:
 *  - public/non-sensitive content → automatic to an owner-approved provider
 *  - direct chat replies           → send without a per-message approval
 *  - other sensitive content      → pause; create exact approval bound to action hash, actor, expiry
 *  - restricted secrets            → hard block (never sent, even if user approves)
 *  - unknown content               → treated as sensitive
 *  - fail closed if classification/policy/unapproved provider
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
  const providerIsOffline = Boolean(provider.offline);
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

  // 7. Policy decision
  let decision: GatewayDecision = "auto_allowed";
  let approvalId: string | undefined;

  const requiresApproval = input.purpose !== "chat.reply" && classification !== "public" && providerId !== "offline";

  if (requiresApproval) {
    const purpose = input.purpose;
    const payloadHashParts = {
      purpose,
      provider: providerId,
      model,
      messages: minimizedMessages,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    };
    if (!input.approvalId) {
      return createApprovalOutcome();
    }
    // Verify the provided approval matches this exact request, actor and expiry.
    try {
      await consumeApproval(store, getSecret(env), input.approvalId, input.actor.id, {
        purpose,
        provider: providerId,
        model,
        payload: payloadHashParts,
      });
      decision = "approved";
      approvalId = input.approvalId;
    } catch (e) {
      if (
        e instanceof CletusError &&
        (e.code === ErrorCodes.APPROVAL_REQUIRED ||
          e.code === ErrorCodes.APPROVAL_INVALID ||
          e.code === ErrorCodes.APPROVAL_CONSUMED ||
          e.code === ErrorCodes.APPROVAL_EXPIRED ||
          e.code === ErrorCodes.NOT_FOUND)
      ) {
        // No valid approval covers this exact request (missing, used, expired or changed):
        // issue a fresh exact approval request instead of reusing anything.
        return createApprovalOutcome(e.message);
      }
      throw e;
    }
  }

  function createApprovalOutcome(extraReason?: string): Promise<GatewayApprovalRequired> {
    const preview = minimizedJoined.slice(0, 600);
    const payload = {
      purpose: input.purpose,
      provider: providerId,
      model,
      messages: minimizedMessages,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    };
    return createApproval(store, getSecret(env), {
      workspaceId: input.actor.workspaceId,
      requesterId: input.actor.id,
      kind: "llm_call",
      purpose: input.purpose,
      provider: providerId,
      model,
      riskLevel: "L3",
      classification,
      categories: cls.categories.length ? cls.categories : ["unknown_content"],
      sourceItems: input.sourceItems?.length ? input.sourceItems : [`message:${input.conversationId ?? "new"}`],
      preview,
      uncertainty: providerIsOffline
          ? "Offline provider — no disclosure"
          : "Content leaves Cletus-controlled infrastructure and is processed under the provider's policies. Retention/training settings must be confirmed by the owner.",
      payload,
      taskId: input.taskId ?? null,
      stepId: input.stepId ?? null,
      conversationId: input.conversationId ?? null,
      messageId: input.pendingMessageId ?? null,
    }).then(async (approval) => {
      await logCall(store, input, { provider: providerId, model, decision: "denied_policy", approvalId: approval.id, correlationId, errorCode: "approval_required", classification });
      return {
        ok: false as const,
        decision: "approval_required" as const,
        approvalId: approval.id,
        classification,
        categories: cls.categories.length ? cls.categories : ["unknown_content"],
        preview,
        reason: extraReason || "Sensitive content requires explicit one-time approval before external disclosure.",
        correlationId,
      };
    });
  }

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
    approved: decision === "approved",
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
    action: decision === "approved" ? "llm.call_approved" : "llm.call_auto_allowed",
    targetType: "llm_call",
    policyDecision: decision === "approved" ? "allowed" : "allowed",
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

function getSecret(env: ProviderEnv): string {
  const s = env.CLETUS_APP_SECRET;
  if (s && s.length >= 16) return s;
  if ((env.CLETUS_MODE || "demo") === "demo") return "cletus-demo-mode-local-secret-not-for-production";
  throw new CletusError(ErrorCodes.POLICY_UNAVAILABLE, "CLETUS_APP_SECRET is required to verify approvals", 503);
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
