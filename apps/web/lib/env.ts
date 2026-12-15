import { resolveConfig, type RuntimeConfig } from "@cletus/core";

export function getConfig(): RuntimeConfig {
  return resolveConfig(process.env);
}

/** Secret used for signing local session cookies, approval hashes and encryption. */
export function appSecret(): string {
  const s = process.env.CLETUS_APP_SECRET;
  if (s && s.length >= 16) return s;
  if (getConfig().demo) {
    // Deterministic dev-only fallback for demo mode. Not used when CLETUS_MODE=cloud.
    return "cletus-demo-mode-local-secret-not-for-production";
  }
  throw new Error("CLETUS_APP_SECRET is required in cloud mode");
}
