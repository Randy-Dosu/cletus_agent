import { CletusError, ErrorCodes, Permission, can, fetchWithPolicy, getConnectorAccessToken, isolateUntrustedContent, redactSecrets, type GatewayActor, type Store } from "@cletus/core";

/** Only canonical GitHub repository links are accepted; no credentials, ports or paths. */
export function parseGithubRepo(value: unknown): { fullName: string; url: string } {
  if (typeof value !== "string" || value.length > 250) throw new CletusError(ErrorCodes.VALIDATION, "Enter a GitHub repository URL.", 400);
  let url: URL; try { url = new URL(value.trim()); } catch { throw new CletusError(ErrorCodes.VALIDATION, "Enter a valid GitHub repository URL.", 400); }
  const match = url.pathname.match(/^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/);
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" || url.port || url.username || url.password || url.search || url.hash || !match || match[2] === "." || match[2] === "..") throw new CletusError(ErrorCodes.VALIDATION, "Use a link like https://github.com/owner/repository, without extra paths or credentials.", 400);
  const fullName = `${match[1]}/${match[2]}`;
  return { fullName, url: `https://github.com/${fullName}` };
}

type Options = { fetcher?: typeof fetch; activityOnly?: boolean };
type Snapshot = { repo: string; capturedAt: string; defaultBranch: string; private: boolean; commits: string[]; issues: string[]; pulls: string[]; files: Array<{ path: string; excerpt: string }>; warnings: string[] };

/** Bounded, on-demand read. A workspace credential is only used by its owner, never shared via a project. */
export async function githubSnapshot(store: Store, actor: GatewayActor, repoUrl: string, secret: string, opts: Options = {}): Promise<Snapshot> {
  if (!can(actor, Permission.GITHUB_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "GitHub read permission is required.", 403);
  const repo = parseGithubRepo(repoUrl); const base = `https://api.github.com/repos/${repo.fullName}`;
  let token: string | undefined;
  async function request(path: string) {
    const response = await fetchWithPolicy(base + path, { allowedDomains: ["api.github.com"], maxRedirects: 0, maxBytes: 1_000_000, timeoutMs: 12000, fetcher: opts.fetcher, headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    let data: unknown; try { data = JSON.parse(response.body); } catch { data = null; }
    return { status: response.status, ok: response.ok, data };
  }
  let metadata = await request("");
  if (!metadata.ok) {
    const connection = await getConnectorAccessToken(store, actor.workspaceId, "github", secret, { fetcher: opts.fetcher });
    if (!connection || connection.integration.connectedBy !== actor.id) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Repository unavailable. For a private repository, connect your own GitHub account in Integrations and ensure it has read access.", 404);
    token = connection.token;
    metadata = await request("");
  }
  if (!metadata.ok || !metadata.data || typeof metadata.data !== "object") throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub could not read this repository (HTTP ${metadata.status}). Check its link and access.`, 502);
  const info = metadata.data as Record<string, unknown>; const branch = typeof info.default_branch === "string" ? info.default_branch.slice(0, 200) : "main";
  const snapshot: Snapshot = { repo: repo.fullName, capturedAt: new Date().toISOString(), defaultBranch: branch, private: info.private === true, commits: [], issues: [], pulls: [], files: [], warnings: [] };
  const paths = ["/commits?per_page=10", "/issues?state=all&per_page=20", "/pulls?state=all&per_page=20", ...(opts.activityOnly ? [] : [`/git/trees/${encodeURIComponent(branch)}?recursive=1`])];
  const responses = await Promise.allSettled(paths.map((p) => request(p)));
  const get = (i: number): unknown => { const r = responses[i]; if (r.status === "fulfilled" && r.value.ok) return r.value.data; snapshot.warnings.push(["Recent commits", "Issues", "Pull requests", "File tree"][i] + " unavailable"); return null; };
  const clean = (value: unknown, length = 150) => typeof value === "string" ? redactSecrets(value).text.replace(/[\r\n]+/g, " ").slice(0, length) : "";
  const commits = get(0); if (Array.isArray(commits)) snapshot.commits = commits.slice(0, 10).map((item) => `${clean(item.sha, 8)} ${clean(item.commit?.message)} (${clean(item.commit?.author?.date, 30)})`);
  const issues = get(1); if (Array.isArray(issues)) snapshot.issues = issues.filter((x) => !x.pull_request).slice(0, 20).map((i) => `#${Number(i.number) || 0} ${clean(i.title)} [${clean(i.state, 20)}]`);
  const pulls = get(2); if (Array.isArray(pulls)) snapshot.pulls = pulls.slice(0, 20).map((i) => `#${Number(i.number) || 0} ${clean(i.title)} [${clean(i.state, 20)}]`);
  if (opts.activityOnly) return snapshot;
  const tree = get(3) as { tree?: Array<{ path?: string; type?: string; size?: number }>; truncated?: boolean } | null;
  if (tree?.truncated) snapshot.warnings.push("GitHub file tree was truncated");
  const candidates = new Set(["README.md", "readme.md", "package.json", "src/index.ts", "src/index.js", "src/app.ts", "src/app.js", "app/page.tsx", "src/app/page.tsx"]);
  const files = (Array.isArray(tree?.tree) ? tree.tree : []).filter((x) => x.type === "blob" && typeof x.path === "string" && candidates.has(x.path) && (x.size ?? 0) <= 50000).slice(0, 4);
  for (const file of files) {
    try {
      const r = await request(`/contents/${file.path!.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`);
      const body = r.data as { encoding?: string; content?: string } | null;
      if (!r.ok || body?.encoding !== "base64" || typeof body.content !== "string") { snapshot.warnings.push(`Could not read ${file.path}`); continue; }
      const text = Buffer.from(body.content, "base64").toString("utf8");
      snapshot.files.push({ path: file.path!, excerpt: redactSecrets(text).text.slice(0, 5000) });
    } catch { snapshot.warnings.push(`Could not read ${file.path}`); }
  }
  if (!snapshot.files.length) snapshot.warnings.push("No supported sample files could be read; code was not reviewed");
  return snapshot;
}

export function snapshotContext(snapshot: Snapshot): string {
  return isolateUntrustedContent(JSON.stringify(snapshot), "github-repository-snapshot");
}
