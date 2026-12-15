import { PublicStatus } from "./content";

export const dynamic = "force-dynamic";

async function getHealth() {
  const cfg = (await import("@/lib/env")).getConfig();
  return { mode: cfg.mode, demo: cfg.demo, hasSupabase: cfg.hasSupabase, hasAppSecret: cfg.hasAppSecret };
}

export default async function StatusPage() {
  return <PublicStatus h={await getHealth()} />;
}
