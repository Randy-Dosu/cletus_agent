import { classifyContent } from "../classification";
import { findPII, hasRestrictedSecret, minimizeText, redactSecrets } from "../secrets";
import { getMonthlySpend, resolveAllowedProviders } from "../llm/gateway";
import { buildProviders } from "../llm/providers";
import type { Store } from "../store";
import type { Classification, Workspace } from "../types";

/**
 * Phase 9 — Policy simulation ("what would happen if I sent this?").
 * Mirrors the privacy gateway decision order without calling any provider or creating an approval:
 *   secret scan → classification → PII minimisation → provider allowlist → budget → approval requirement.
 */

export interface PolicySimulationInput {
  text: string;
  provider?: string | null;
  purpose?: string;
  now?: Date;
}

export interface PolicySimulationResult {
  provider: string;
  purpose: string;
  classification: Classification;
  categories: string[];
  restrictedSecretBlocked: boolean;
  secretTypes: string[];
  piiFound: Array<{ type: string }>;
  wouldMinimise: boolean;
  minimisedPreview: string;
  redactions: number;
  providerAllowed: boolean;
  allowedProviders: string[];
  budget: { monthlyBudgetUsd: number; spentUsd: number; exhausted: boolean };
  wouldRequireApproval: boolean;
  decision: "auto_allowed" | "approval_required" | "blocked";
  reasons: string[];
}

export async function simulatePolicy(
  store: Store,
  workspaceId: string,
  input: PolicySimulationInput,
  env: Record<string, string | undefined> = process.env,
): Promise<PolicySimulationResult> {
  const reasons: string[] = [];
  const text = input.text || "";
  const purpose = input.purpose || "simulation";

  const providers = buildProviders(env);
  const allowed = resolveAllowedProviders({
    llmAllowedProviders: (env.LLM_ALLOWED_PROVIDERS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    llmPrimaryProvider: env.LLM_PRIMARY_PROVIDER?.trim().toLowerCase() || null,
    providers,
  });
  const provider = (input.provider || (allowed[0] ?? "offline")).toLowerCase();

  // 1. Restricted secret scan (hard block).
  const restrictedSecretBlocked = hasRestrictedSecret(text);
  const redacted = redactSecrets(text);
  if (restrictedSecretBlocked) reasons.push("Contains a restricted secret (key, token, password or recovery code). External disclosure is hard-blocked.");

  // 2. Classification (never lowers).
  const cls = classifyContent(text);
  const categories = cls.categories;

  // 3. PII detection + minimisation preview.
  const pii = findPII(text);
  const minimised = minimizeText(text);
  const afterMinimise = redactSecrets(minimised.text);
  if (minimised.changed) reasons.push(`PII would be minimised before disclosure (${pii.length} item(s) detected).`);

  // 4. Provider allowlist.
  const providerAllowed = provider === "offline" || allowed.includes(provider);
  if (!providerAllowed) reasons.push(`Provider "${provider}" is not on the allowlist (${allowed.join(", ") || "none"}).`);

  // 5. Budget.
  const workspace = await store.get<Workspace>("workspaces", workspaceId);
  const budgetUsd = workspace?.settings.monthlyBudgetUsd ?? Number(env.DEFAULT_MONTHLY_BUDGET_USD || 10);
  const spent = await getMonthlySpend(store, workspaceId, input.now ?? new Date());
  const exhausted = spent >= budgetUsd;
  if (exhausted) reasons.push(`Monthly budget exhausted ($${spent.toFixed(2)} / $${budgetUsd.toFixed(2)}).`);

  // 6. Approval requirement: anything not public to a non-offline provider needs approval.
  const wouldRequireApproval = cls.classification !== "public" && provider !== "offline";
  if (wouldRequireApproval) reasons.push(`Classification is "${cls.classification}" and provider "${provider}" is external → approval required before disclosure.`);
  if (provider === "offline") reasons.push("Offline mode: content never leaves the workspace, no approval needed.");
  if (cls.classification === "public" && provider !== "offline") reasons.push("Content is public → auto-allowed.");

  let decision: PolicySimulationResult["decision"];
  if (restrictedSecretBlocked || !providerAllowed) decision = "blocked";
  else if (exhausted) decision = "approval_required"; // budget pause behaves like a pause; surface as gated
  else if (wouldRequireApproval) decision = "approval_required";
  else decision = "auto_allowed";

  return {
    provider,
    purpose,
    classification: cls.classification,
    categories,
    restrictedSecretBlocked,
    secretTypes: redacted.types,
    piiFound: pii.map((p) => ({ type: p.type })),
    wouldMinimise: minimised.changed,
    minimisedPreview: minimised.text.slice(0, 400),
    redactions: Math.max(redacted.count, afterMinimise.count),
    providerAllowed,
    allowedProviders: allowed,
    budget: { monthlyBudgetUsd: budgetUsd, spentUsd: spent, exhausted },
    wouldRequireApproval,
    decision,
    reasons,
  };
}
