import { CletusError, ErrorCodes } from "../errors";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission } from "../types";
import { requestExternalAction, type ExecuteExternalActionOptions } from "./connector-actions";
import { connectorRequest, getConnectorAccessToken } from "./integration-service";

/**
 * Phase 8 — GitHub developer connector (read repositories/issues; write via approval only).
 */

export interface GithubRepo {
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

export interface GithubIssue {
  number: number;
  title: string;
  state: string;
  author: string;
  htmlUrl: string;
  createdAt: string;
  bodyPreview: string;
}

export interface GithubRequestOptions extends ExecuteExternalActionOptions {
  baseUrlOverride?: string;
}

async function ghToken(store: Store, actor: GatewayActor, secret: string, opts: GithubRequestOptions): Promise<string> {
  const tokenInfo = await getConnectorAccessToken(store, actor.workspaceId, "github", secret, opts);
  if (!tokenInfo) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub is not connected (add a fine-grained token)", 409);
  return tokenInfo.token;
}

export async function listGithubRepos(
  store: Store,
  actor: GatewayActor,
  secret: string,
  opts: GithubRequestOptions = {},
): Promise<GithubRepo[]> {
  if (!can(actor, Permission.GITHUB_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to read GitHub", 403);
  const token = await ghToken(store, actor, secret, opts);
  const base = opts.baseUrlOverride || "https://api.github.com";
  const res = await connectorRequest("github", `${base}/user/repos?per_page=20&sort=updated`, token, {
    fetcher: opts.fetcher, allowedDomains: opts.allowedDomainsOverride, timeoutMs: 12_000,
    headers: { accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub API error (${res.status})`, 502);
  const arr = Array.isArray(res.json) ? (res.json as Array<Record<string, unknown>>) : [];
  return arr.map((r) => ({
    fullName: String(r.full_name || ""),
    description: (r.description as string) || null,
    private: Boolean(r.private),
    defaultBranch: String(r.default_branch || "main"),
    htmlUrl: String(r.html_url || ""),
    updatedAt: String(r.updated_at || ""),
  }));
}

export async function listGithubIssues(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { repo: string; state?: "open" | "closed" | "all" },
  opts: GithubRequestOptions = {},
): Promise<GithubIssue[]> {
  if (!can(actor, Permission.GITHUB_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to read GitHub", 403);
  if (!/^[\w.-]+\/[\w.-]+$/.test(input.repo || "")) throw new CletusError(ErrorCodes.VALIDATION, "repo must be owner/name");
  const token = await ghToken(store, actor, secret, opts);
  const base = opts.baseUrlOverride || "https://api.github.com";
  const res = await connectorRequest("github", `${base}/repos/${input.repo}/issues?state=${input.state || "open"}&per_page=20`, token, {
    fetcher: opts.fetcher, allowedDomains: opts.allowedDomainsOverride, timeoutMs: 12_000,
    headers: { accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub API error (${res.status})`, 502);
  const arr = Array.isArray(res.json) ? (res.json as Array<Record<string, unknown>>) : [];
  return arr.map((i) => ({
    number: Number(i.number || 0),
    title: String(i.title || ""),
    state: String(i.state || ""),
    author: String(((i.user as { login?: string } | undefined)?.login) || ""),
    htmlUrl: String(i.html_url || ""),
    createdAt: String(i.created_at || ""),
    bodyPreview: String(i.body || "").slice(0, 240),
  }));
}

export async function requestGithubIssue(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { repo: string; title: string; body?: string },
) {
  return requestExternalAction(store, actor, secret, {
    action: { type: "github.create_issue", connectorId: "github", repo: input.repo, title: input.title, body: input.body },
  });
}

export async function requestGithubComment(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { repo: string; issueNumber: number; body: string },
) {
  return requestExternalAction(store, actor, secret, {
    action: { type: "github.create_comment", connectorId: "github", repo: input.repo, issueNumber: input.issueNumber, body: input.body },
  });
}
