import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { Store } from "../store";

/**
 * Phase 8 — Outbound network gateway (ADR-14).
 * Every research/scraping/connector fetch goes through fetchWithPolicy().
 * Enforces: URL scheme, SSRF blocks (loopback/private/link-local/metadata), redirect
 * revalidation, per-domain rate limits, response size and time limits, and audit metadata.
 */

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "169.254.169.254",
  "0.0.0.0",
  "[::]",
  "[::1]",
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

export function isPrivateIp(ip: string): boolean {
  const v = ipv4ToInt(ip);
  if (v !== null) {
    const ranges: Array<[string, number]> = [
      ["0.0.0.0", 8],
      ["10.0.0.0", 8],
      ["100.64.0.0", 10],
      ["127.0.0.0", 8],
      ["169.254.0.0", 16],
      ["172.16.0.0", 12],
      ["192.168.0.0", 16],
      ["198.18.0.0", 15],
      ["224.0.0.0", 4],
      ["240.0.0.0", 4],
    ];
    for (const [base, bits] of ranges) {
      const baseInt = ipv4ToInt(base)!;
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if ((v & mask) === (baseInt & mask)) return true;
    }
    return false;
  }
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("ff")) return true;
  if (lower.startsWith("::ffff:")) return isPrivateIp(lower.slice(7));
  return false;
}

export interface UrlPolicyResult {
  ok: boolean;
  url?: URL;
  reason?: string;
}

export function validateOutboundUrl(raw: string, opts: { allowedDomains?: string[] } = {}): UrlPolicyResult {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "Only http(s) URLs are allowed" };
  if (url.username || url.password) return { ok: false, reason: "URLs with embedded credentials are blocked" };
  const host = url.hostname.toLowerCase();
  if (!host) return { ok: false, reason: "URL has no host" };
  if (BLOCKED_HOSTNAMES.has(host)) return { ok: false, reason: "Destination host is blocked (loopback/metadata)" };
  // Bare IPs
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) return { ok: false, reason: "Private, loopback, link-local and metadata IPs are blocked" };
  }
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return { ok: false, reason: "Internal hostnames are blocked" };
  }
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) {
    return { ok: false, reason: `Non-standard port ${url.port} is blocked` };
  }
  if (opts.allowedDomains && opts.allowedDomains.length > 0) {
    const ok = opts.allowedDomains.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`));
    if (!ok) return { ok: false, reason: `Domain ${host} is not on the research allowlist` };
  }
  return { ok: true, url };
}

const rateBuckets = new Map<string, number[]>();

export function checkDomainRateLimit(host: string, opts: { maxPerMinute?: number; now?: number } = {}): boolean {
  const max = opts.maxPerMinute ?? 20;
  const now = opts.now ?? Date.now();
  const key = host.toLowerCase();
  const hits = (rateBuckets.get(key) || []).filter((t) => now - t < 60_000);
  if (hits.length >= max) {
    rateBuckets.set(key, hits);
    return false;
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  return true;
}

export function resetRateLimitsForTest(): void {
  rateBuckets.clear();
}

export interface FetchPolicyOptions {
  allowedDomains?: string[];
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  maxPerMinute?: number;
  /** HTTP method for connector API calls (default GET). Redirects are never followed for non-GET. */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  /** Test hook: custom fetch implementation. */
  fetcher?: typeof fetch;
  store?: Store;
  workspaceId?: string;
  actorId?: string;
  correlationId?: string;
}

export interface FetchPolicyResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
  bytes: number;
  blocked?: string;
}

const MAX_REDIRECTS = 3;

export async function fetchWithPolicy(rawUrl: string, opts: FetchPolicyOptions = {}): Promise<FetchPolicyResult> {
  const fetcher = opts.fetcher ?? fetch;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const allowedDomains = opts.allowedDomains;
  const method = opts.method ?? "GET";
  let current = rawUrl;
  let redirects = 0;

  for (;;) {
    const check = validateOutboundUrl(current, { allowedDomains });
    if (!check.ok) {
      await auditBlocked(opts, current, check.reason || "blocked");
      throw new CletusError(ErrorCodes.SSRF_BLOCKED, `Outbound fetch blocked: ${check.reason}`, 403);
    }
    const url = check.url!;
    if (!checkDomainRateLimit(url.hostname, { maxPerMinute: opts.maxPerMinute })) {
      throw new CletusError(ErrorCodes.RATE_LIMITED, `Rate limit exceeded for ${url.hostname}`, 429);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetcher(url.toString(), {
        method,
        redirect: "manual",
        signal: controller.signal,
        body: method === "GET" ? undefined : opts.body,
        headers: {
          "user-agent": "CletusResearchBot/1.0 (https://cletusai.vercel.app; research source retrieval)",
          accept: "text/html,text/plain,application/json;q=0.8",
          ...(opts.body ? { "content-type": "application/json" } : {}),
          ...(opts.headers || {}),
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      if (method !== "GET") throw new CletusError(ErrorCodes.SSRF_BLOCKED, "Redirects are not followed for write requests", 502);
      const location = res.headers.get("location");
      if (!location) throw new CletusError(ErrorCodes.SSRF_BLOCKED, "Redirect without Location header", 502);
      redirects++;
      if (redirects > (opts.maxRedirects ?? MAX_REDIRECTS)) throw new CletusError(ErrorCodes.SSRF_BLOCKED, "Too many redirects", 508);
      const next = new URL(location, url).toString();
      // Revalidate the redirect target against the same policy before following.
      const nextCheck = validateOutboundUrl(next, { allowedDomains });
      if (!nextCheck.ok) {
        await auditBlocked(opts, next, `redirect:${nextCheck.reason}`);
        throw new CletusError(ErrorCodes.SSRF_BLOCKED, `Redirect blocked: ${nextCheck.reason}`, 403);
      }
      current = next;
      continue;
    }

    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const emptyBody = res.status === 204 || res.status === 205 || res.status === 304;
    if (!emptyBody && !/text\/|json|xml|html|markdown/.test(contentType)) {
      throw new CletusError(ErrorCodes.VALIDATION, `Unsupported content type ${contentType}`, 415);
    }
    const reader = res.body?.getReader();
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          bytes += value.byteLength;
          if (bytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new CletusError(ErrorCodes.VALIDATION, "Response exceeds the size limit", 413);
          }
          chunks.push(value);
        }
      }
    }
    const body = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
    return { ok: res.ok, status: res.status, finalUrl: url.toString(), contentType, body, bytes };
  }
}

async function auditBlocked(opts: FetchPolicyOptions, url: string, reason: string): Promise<void> {
  if (!opts.store) return;
  try {
    await opts.store.insert("audit_events" as never, {
      id: newId("aud"),
      workspaceId: opts.workspaceId ?? null,
      ownerId: opts.actorId ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
      actorId: opts.actorId ?? null,
      actorType: "agent",
      action: "outbound.fetch_blocked",
      targetType: "url",
      targetId: null,
      policyDecision: "blocked",
      outcome: "denied",
      correlationId: opts.correlationId ?? null,
      detail: { reason: reason.slice(0, 120) },
    } as never);
  } catch {
    /* audit failure must not mask the block */
  }
}
