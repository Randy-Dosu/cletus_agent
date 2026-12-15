/**
 * Structured logging with correlation IDs and secret redaction.
 * Logs carry metadata only; callers must never pass sensitive payloads.
 */
import { redactSecrets } from "./secrets";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  correlationId?: string;
  actorId?: string;
  workspaceId?: string;
  [key: string]: unknown;
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

type Sink = (entry: LogEntry) => void;
let sink: Sink = (entry) => {
  const line = JSON.stringify(entry);
  if (entry.level === "error") console.error(line);
  else if (entry.level === "warn") console.warn(line);
  else console.log(line);
};

export function setLogSink(next: Sink): void {
  sink = next;
}

const minLevel: LogLevel = (process.env.CLETUS_LOG_LEVEL as LogLevel) || "info";

const SECRET_KEYS = /(password|secret|token|authorization|cookie|api[_-]?key|credential|mfa)/i;

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSecrets(value).text;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEYS.test(k) ? "[redacted]" : scrubValue(v, depth + 1);
  }
  return out;
}

export function log(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
  if (LEVELS[level] < LEVELS[minLevel]) return;
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(scrubValue(fields) as Record<string, unknown>),
  };
  try {
    sink(entry);
  } catch {
    /* logging must never throw */
  }
}

export function newCorrelationId(): string {
  return `cor_${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
}

export function errorCodeFrom(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) return String((err as { code: unknown }).code);
  return "internal_error";
}
