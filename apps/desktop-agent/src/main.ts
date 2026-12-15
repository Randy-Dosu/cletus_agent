/** Cletus local agent placeholder — implemented in Phase 5. */
import { resolveConfig } from "@cletus/core";

const cfg = resolveConfig(process.env);
console.log(
  JSON.stringify({
    event: "agent.bootstrap",
    mode: cfg.mode,
    note: "Local agent implementation lands in Phase 5.",
  }),
);
