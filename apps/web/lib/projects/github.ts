import { CletusError, ErrorCodes, Permission, can, fetchWithPolicy, getConnectorAccessToken, isolateUntrustedContent, redactSecrets, type GatewayActor, type Integration, type Store } from "@cletus/core";

/** Only canonical GitHub repository links are accepted; no credentials, ports or paths. */
export function parseGithubRepo(value: unknown): { fullName: string; url: string } {
  if (typeof value !== "string" || value.length > 250) throw new CletusError(ErrorCodes.VALIDATION, "Enter a GitHub repository URL.", 400);
  let url: URL; try { url = new URL(value.trim()); } catch { throw new CletusError(ErrorCodes.VALIDATION, "Enter a valid GitHub repository URL.", 400); }
  const match = url.pathname.match(/^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/);
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" || url.port || url.username || url.password || url.search || url.hash || !match || match[2] === "." || match[2] === "..") throw new CletusError(ErrorCodes.VALIDATION, "Use a link like https://github.com/owner/repository, without extra paths or credentials.", 400);
  const fullName = `${match[1]}/${match[2]}`;
  return { fullName, url: `https://github.com/${fullName}` };
}

export function parseGithubBranch(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > 200 || value !== value.trim() || /[\x00-\x20\x7f~^:?*\[\\]/.test(value) || value.includes("..") || value.includes("@{") || value === "@" || value.startsWith("/") || value.endsWith("/") || value.endsWith(".") || value.split("/").some((part) => !part || part.startsWith(".") || part.endsWith(".lock"))) {
    throw new CletusError(ErrorCodes.VALIDATION, "Enter a valid GitHub branch name, such as feature/login.", 400);
  }
  return value;
}

type Options = { fetcher?: typeof fetch; activityOnly?: boolean; branch?: unknown };
type Snapshot = { repo: string; capturedAt: string; defaultBranch: string; reviewedBranch: string; commitSha?: string; private: boolean; commits: string[]; issues: string[]; pulls: string[]; files: Array<{ path: string; excerpt: string }>; warnings: string[] };

/** Bounded, on-demand read. A workspace credential is only used by its owner, never shared via a project. */
export async function githubSnapshot(store: Store, actor: GatewayActor, repoUrl: string, secret: string, opts: Options = {}): Promise<Snapshot> {
  if (!can(actor, Permission.GITHUB_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "GitHub read permission is required.", 403);
  const requestedBranch = parseGithubBranch(opts.branch);
  const repo = parseGithubRepo(repoUrl); const base = `https://api.github.com/repos/${repo.fullName}`;
  // Prefer the requesting user's own connection, even for public repositories, to avoid
  // anonymous GitHub API limits. Never decrypt or send a teammate's credential.
  const integrations = await store.list<Integration>("integrations", { workspaceId: actor.workspaceId, provider: "github" });
  const ownConnection = integrations.find((i) => !i.deletedAt && i.status === "connected" && i.connectedBy === actor.id);
  const access = ownConnection ? await getConnectorAccessToken(store, actor.workspaceId, "github", secret, { fetcher: opts.fetcher }) : null;
  let token = access?.integration.connectedBy === actor.id ? access.token : undefined;
  async function request(path: string) {
    const response = await fetchWithPolicy(base + path, { allowedDomains: ["api.github.com"], maxRedirects: 0, maxBytes: 1_000_000, timeoutMs: 12000, fetcher: opts.fetcher, headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    let data: unknown; try { data = JSON.parse(response.body); } catch { data = null; }
    return { status: response.status, ok: response.ok, data };
  }
  const metadata = await request("");
  if (!metadata.ok && !token) {
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, metadata.status === 403 || metadata.status === 429 ? "GitHub is rate-limiting this request. Connect your own GitHub account or try again later." : "Repository unavailable. For a private repository, connect your own GitHub account in Integrations and ensure it has read access.", metadata.status === 403 || metadata.status === 429 ? 429 : 404);
  }
  if (!metadata.ok || !metadata.data || typeof metadata.data !== "object") throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub could not read this repository (HTTP ${metadata.status}). Check its link and access.`, 502);
  const info = metadata.data as Record<string, unknown>;
  const defaultBranch = typeof info.default_branch === "string" ? info.default_branch.slice(0, 200) : "main";
  const branch = requestedBranch ?? defaultBranch;
  let commitSha: string | undefined;
  if (!opts.activityOnly) {
    const ref = await request(`/branches/${encodeURIComponent(branch)}`);
    if (ref.status === 404 || ref.status === 422) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub could not find branch "${branch}". Check its name and your repository access.`, 404);
    if (!ref.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub could not read the requested branch (HTTP ${ref.status}). Try again or check your access.`, 502);
    const sha = (ref.data as { commit?: { sha?: unknown } } | null)?.commit?.sha;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub did not return a valid branch commit. Please try again.", 502);
    commitSha = sha;
  }
  const snapshot: Snapshot = { repo: repo.fullName, capturedAt: new Date().toISOString(), defaultBranch, reviewedBranch: branch, commitSha, private: info.private === true, commits: [], issues: [], pulls: [], files: [], warnings: ["Issues and pull requests are repository-wide, not necessarily specific to this branch"] };
  const ref = commitSha ?? branch;
  const paths = [`/commits?per_page=10&sha=${encodeURIComponent(ref)}`, "/issues?state=all&per_page=20", "/pulls?state=all&per_page=20", ...(opts.activityOnly ? [] : [`/git/trees/${encodeURIComponent(ref)}?recursive=1`])];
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
  const contents = await Promise.allSettled(files.map(async (file) => {
    const r = await request(`/contents/${file.path!.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
    const body = r.data as { encoding?: string; content?: string } | null;
    if (!r.ok || body?.encoding !== "base64" || typeof body.content !== "string") throw new Error("File unavailable");
    return { path: file.path!, excerpt: redactSecrets(Buffer.from(body.content, "base64").toString("utf8")).text.slice(0, 5000) };
  }));
  contents.forEach((result, i) => { if (result.status === "fulfilled") snapshot.files.push(result.value); else snapshot.warnings.push(`Could not read ${files[i].path}`); });
  if (!snapshot.files.length) snapshot.warnings.push("No supported sample files could be read; code was not reviewed");
  return snapshot;
}

export function snapshotContext(snapshot: Snapshot): string {
  return isolateUntrustedContent(JSON.stringify(snapshot), "github-repository-snapshot");
}
