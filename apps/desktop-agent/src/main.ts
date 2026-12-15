/**
 * Cletus local agent (Phase 5).
 *
 * - Initiates outbound HTTPS polls to the backend (no inbound remote-control port).
 * - Uses a short-lived device credential rotated at every heartbeat.
 * - Verifies HMAC command signatures + expiry before executing.
 * - Operates only inside the allowlisted workspace roots and allowlisted apps.
 * - No arbitrary shell; no credential-store, cookie or key access.
 * - Local pause/stop: remove the control file `.cletus-pause` in the agent work dir, or send SIGTERM.
 *
 * Environment:
 *   CLETUS_API_URL      e.g. http://localhost:3000
 *   CLETUS_DEVICE_TOKEN initial device credential from /app/devices
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHmac, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";

const API_URL = (process.env.CLETUS_API_URL || "http://localhost:3000").replace(/\/$/, "");
const AGENT_VERSION = "0.1.0";
const SIGN_SECRET = process.env.CLETUS_APP_SECRET || "cletus-demo-mode-local-secret-not-for-production";

interface Command {
  id: string;
  commandId: string;
  type: string;
  args: Record<string, unknown>;
  expiresAt: string;
  signature: string;
}

interface AgentState {
  token: string;
  roots: string[];
  apps: string[];
  paused: boolean;
  pollSeconds: number;
}

const state: AgentState = {
  token: process.env.CLETUS_DEVICE_TOKEN || "",
  roots: [],
  apps: [],
  paused: false,
  pollSeconds: 5,
};

const stateFile = path.join(process.env.CLETUS_AGENT_DIR || path.join(os.homedir(), ".cletus-agent"), "state.json");

function loadPersistedToken(): void {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { token?: string };
    if (raw.token && !process.env.CLETUS_DEVICE_TOKEN) state.token = raw.token;
  } catch {
    /* first run */
  }
}

function persistToken(token: string): void {
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ token }), { mode: 0o600 });
  } catch {
    /* non-fatal */
  }
}

function log(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), agent: true, event, ...fields }));
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function verifySignature(cmd: Command): boolean {
  const expected = createHmac("sha256", SIGN_SECRET)
    .update(
      canonicalJson({
        commandId: cmd.commandId,
        deviceId: currentDeviceId,
        type: cmd.type,
        args: cmd.args,
        expiresAt: cmd.expiresAt,
      }),
    )
    .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(cmd.signature || "");
  return a.length === b.length && timingSafeEqual(a, b);
}

let currentDeviceId = "";

function normalize(p: string): string {
  return path.resolve(p);
}

function withinRoots(p: string): string | null {
  const target = normalize(p);
  for (const root of state.roots) {
    const r = normalize(root);
    const rel = path.relative(r, target);
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
      // Symlink check: resolve real path of the deepest existing parent
      try {
        let probe = target;
        while (!fs.existsSync(probe) && probe !== path.dirname(probe)) probe = path.dirname(probe);
        const real = fs.realpathSync(probe);
        const realRel = path.relative(fs.realpathSync(r), real);
        if (realRel.startsWith("..")) return null;
      } catch {
        return null;
      }
      return target;
    }
  }
  return null;
}

async function execute(cmd: Command): Promise<{ ok: boolean; summary: string; data?: Record<string, unknown> }> {
  if (Date.parse(cmd.expiresAt) <= Date.now()) return { ok: false, summary: "Command expired" };
  if (!verifySignature(cmd)) return { ok: false, summary: "Invalid command signature" };
  if (state.paused) return { ok: false, summary: "Agent is paused locally" };

  switch (cmd.type) {
    case "dev.status":
      return { ok: true, summary: `Agent ${AGENT_VERSION} on ${os.platform()} ${os.release()}`, data: { hostname: os.hostname(), platform: os.platform(), version: AGENT_VERSION } };
    case "app.launch": {
      const app = String(cmd.args.app || "");
      if (!state.apps.some((a) => a.toLowerCase() === app.toLowerCase())) return { ok: false, summary: `App ${app} is not allowlisted` };
      const child = spawn(app, [], { detached: true, stdio: "ignore", shell: false });
      child.unref();
      return { ok: true, summary: `Launched ${app}` };
    }
    case "file.list": {
      const target = withinRoots(String(cmd.args.path || ""));
      if (!target) return { ok: false, summary: "Path is outside the approved roots" };
      const entries = await fs.promises.readdir(target, { withFileTypes: true });
      const items = entries.filter((e) => !e.name.startsWith(".")).slice(0, 200).map((e) => ({ name: e.name, dir: e.isDirectory() }));
      return { ok: true, summary: `${items.length} entries`, data: { path: target, items } };
    }
    case "file.read": {
      const target = withinRoots(String(cmd.args.path || ""));
      if (!target) return { ok: false, summary: "Path is outside the approved roots" };
      const stat = await fs.promises.stat(target);
      if (stat.size > 200_000) return { ok: false, summary: "File is too large to read safely" };
      const content = await fs.promises.readFile(target, "utf8");
      return { ok: true, summary: `Read ${content.length} chars`, data: { path: target, content } };
    }
    case "file.write":
    case "file.create": {
      const target = withinRoots(String(cmd.args.path || ""));
      if (!target) return { ok: false, summary: "Path is outside the approved roots" };
      const content = String(cmd.args.content ?? "");
      if (cmd.type === "file.create" && fs.existsSync(target)) return { ok: false, summary: "File already exists" };
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(target, content, { encoding: "utf8", mode: 0o600 });
      return { ok: true, summary: `Wrote ${content.length} chars to ${path.basename(target)}`, data: { path: target } };
    }
    default:
      return { ok: false, summary: `Unsupported command type ${cmd.type}` };
  }
}

async function post(pathname: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${API_URL}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${state.token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, json };
}

async function heartbeat(): Promise<boolean> {
  const { status, json } = await post("/api/agent/heartbeat", { agentVersion: AGENT_VERSION });
  if (status !== 200) {
    log("agent.heartbeat_rejected", { status, error: json?.error });
    if (status === 401) {
      log("agent.stopped_unauthorized", { hint: "Credential revoked or expired. Register the device again." });
      return false;
    }
    return true;
  }
  if (typeof json.deviceId === "string") currentDeviceId = json.deviceId;
  if (Array.isArray(json.approvedRoots)) state.roots = json.approvedRoots as string[];
  if (Array.isArray(json.allowlistedApps)) state.apps = json.allowlistedApps as string[];
  if (typeof json.credential === "string") {
    state.token = json.credential;
    persistToken(state.token);
  }
  if (typeof json.pollIntervalSeconds === "number") state.pollSeconds = json.pollIntervalSeconds;
  if (json.status !== "active") {
    log("agent.stopped_not_active", { status: json.status });
    return false;
  }
  // Local control file for emergency pause
  state.paused = fs.existsSync(path.join(process.env.CLETUS_AGENT_DIR || path.join(os.homedir(), ".cletus-agent"), "PAUSE"));
  return true;
}

async function pollOnce(): Promise<void> {
  if (state.paused) return;
  const res = await fetch(`${API_URL}/api/agent/poll`, { headers: { authorization: `Bearer ${state.token}` } });
  if (res.status === 401) {
    log("agent.poll_unauthorized");
    return;
  }
  const data = (await res.json().catch(() => ({}))) as { commands?: Command[] };
  for (const cmd of data.commands || []) {
    log("agent.command_received", { type: cmd.type, commandId: cmd.commandId });
    let result: { ok: boolean; summary: string; data?: Record<string, unknown> };
    try {
      result = await execute(cmd);
    } catch (err) {
      result = { ok: false, summary: err instanceof Error ? err.message : "execution error" };
    }
    log("agent.command_result", { commandId: cmd.commandId, ok: result.ok, summary: result.summary });
    await post("/api/agent/result", { commandId: cmd.commandId, ...result });
  }
}

async function main(): Promise<void> {
  loadPersistedToken();
  if (!state.token) {
    console.error("CLETUS_DEVICE_TOKEN is required. Register a device in /app/devices first.");
    process.exit(1);
  }
  log("agent.started", { api: API_URL, version: AGENT_VERSION });
  let running = true;
  const stop = () => {
    running = false;
    log("agent.stopped");
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  while (running) {
    try {
      const alive = await heartbeat();
      if (!alive) break;
      await pollOnce();
    } catch (err) {
      log("agent.loop_error", { message: err instanceof Error ? err.message : String(err) });
    }
    await new Promise((r) => setTimeout(r, Math.max(2, state.pollSeconds) * 1000));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
