/** Mode and environment helpers shared by API routes and the UI. */

export type RuntimeMode = "demo" | "cloud";

export interface RuntimeConfig {
  mode: RuntimeMode;
  demo: boolean;
  hasSupabase: boolean;
  hasAppSecret: boolean;
  publicUrl: string;
  defaultMonthlyBudgetUsd: number;
  llmAllowedProviders: string[];
  llmPrimaryProvider: string | null;
  llmFallbackProvider: string | null;
}

export function resolveConfig(env: Record<string, string | undefined> = process.env): RuntimeConfig {
  const hasSupabase = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const explicit = env.CLETUS_MODE?.toLowerCase();
  const mode: RuntimeMode = explicit === "cloud" || (explicit !== "demo" && hasSupabase) ? "cloud" : "demo";
  return {
    mode,
    demo: mode !== "cloud",
    hasSupabase,
    hasAppSecret: Boolean(env.CLETUS_APP_SECRET && env.CLETUS_APP_SECRET.length >= 16),
    publicUrl: env.CLETUS_PUBLIC_URL || "http://localhost:3000",
    defaultMonthlyBudgetUsd: Number(env.DEFAULT_MONTHLY_BUDGET_USD || 10),
    llmAllowedProviders: (env.LLM_ALLOWED_PROVIDERS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    llmPrimaryProvider: env.LLM_PRIMARY_PROVIDER?.trim().toLowerCase() || null,
    llmFallbackProvider: env.LLM_FALLBACK_PROVIDER?.trim().toLowerCase() || null,
  };
}

export const APP_VERSION = "1.0.0";
export const SUPPORTED_LANGUAGES = ["en", "es"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
