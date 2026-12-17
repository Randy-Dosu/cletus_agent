import { checkDomainRateLimit, connectorRequest, CletusError, ErrorCodes, isCletusError } from "@cletus/core";

const MAX_ARCHIVE = 3 * 1024 * 1024;
export function validGithubRepo(repo: string): boolean {
  if (repo.length > 201 || !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)) return false;
  return repo.split("/").every((part) => part !== "." && part !== "..");
}

/** Fetch the selected default-branch commit; the credential only goes to api.github.com. */
export async function fetchGithubSnapshot(repo: string, token: string, fetcher: typeof fetch = fetch) {
  if (!validGithubRepo(repo)) throw new CletusError(ErrorCodes.VALIDATION, "Repository must be owner/name", 400);
  const [owner, name] = repo.split("/");
  const apiPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  let head;
  try { head = await connectorRequest("github", `https://api.github.com${apiPath}/commits/HEAD`, token, {
    fetcher, maxRedirects: 0, maxBytes: 512_000, timeoutMs: 12_000, headers: { accept: "application/vnd.github+json" },
  }); } catch (err) {
    if (isCletusError(err)) throw err;
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub request failed or timed out", 502);
  }
  const sha = (head.json as { sha?: unknown } | null)?.sha;
  if (!head.ok || typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Cannot read the repository default branch; check repository access.", 502);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    if (!checkDomainRateLimit("api.github.com")) throw new CletusError(ErrorCodes.RATE_LIMITED, "GitHub request limit reached", 429);
    const response = await fetcher(`https://api.github.com${apiPath}/zipball/${sha}`, {
      redirect: "manual", signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "CletusProjectImporter/1.0" },
    });
    if (response.status !== 302 && response.status !== 301 && response.status !== 307) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub could not create the repository archive.", 502);
    const location = response.headers.get("location");
    let next: URL;
    try { next = new URL(location || ""); } catch { throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Invalid GitHub archive redirect", 502); }
    const expectedPrefix = `/${owner}/${name}/`.toLowerCase();
    if (next.protocol !== "https:" || next.hostname !== "codeload.github.com" || next.port || next.username || next.password || !next.pathname.toLowerCase().startsWith(expectedPrefix)) throw new CletusError(ErrorCodes.SSRF_BLOCKED, "GitHub archive redirect was blocked", 403);
    if (!checkDomainRateLimit("codeload.github.com")) throw new CletusError(ErrorCodes.RATE_LIMITED, "GitHub archive request limit reached", 429);
    const archive = await fetcher(next.toString(), { redirect: "manual", signal: controller.signal, headers: { "user-agent": "CletusProjectImporter/1.0" } });
    if (!archive.ok || !archive.body) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Could not download the GitHub archive.", 502);
    if (Number(archive.headers.get("content-length") || 0) > MAX_ARCHIVE) throw new CletusError(ErrorCodes.VALIDATION, "Repository archive exceeds 3 MB", 413);
    const reader = archive.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_ARCHIVE) { await reader.cancel().catch(() => undefined); throw new CletusError(ErrorCodes.VALIDATION, "Repository archive exceeds 3 MB", 413); }
      chunks.push(value);
    }
    const zip = Buffer.concat(chunks);
    if (zip.length < 4 || zip.readUInt32LE(0) !== 0x04034b50) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub returned an invalid ZIP archive", 502);
    return { sha, zip };
  } catch (err) {
    if (isCletusError(err)) throw err;
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub archive request failed or timed out", 502);
  } finally { clearTimeout(timer); }
}

/** Accept only canonical github.com repository URLs or repository names, never arbitrary URLs. */
export function parseGithubRepo(input: string): string | null {
  const value = input.trim();
  if (validGithubRepo(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port || url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 2) return null;
    const repo = `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`;
    return validGithubRepo(repo) ? repo : null;
  } catch { return null; }
}

export function validGithubFilePath(path: string): boolean {
  if (!path || path.length > 240 || path.startsWith("/") || path.includes("\\") || /[\x00-\x1f\x7f]/.test(path)) return false;
  const parts = path.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.toLowerCase().startsWith(".env") || [".git", ".hg", ".svn", "node_modules"].includes(p.toLowerCase()) || /\.(pem|key|p12|pfx)$/i.test(p))) return false;
  return !(parts[0].toLowerCase() === ".github" && parts[1]?.toLowerCase() === "workflows");
}

const isSha = (s: unknown): s is string => typeof s === "string" && /^[a-f0-9]{40}$/i.test(s);
async function githubJson(path: string, token: string, options: { fetcher?: typeof fetch; method?: "GET" | "PUT"; body?: string } = {}) {
  try {
    const res = await connectorRequest("github", `https://api.github.com${path}`, token, { fetcher: options.fetcher, method: options.method, body: options.body, maxRedirects: 0, maxBytes: 512_000, timeoutMs: 12_000, headers: { accept: "application/vnd.github+json" } });
    if (!res.ok) {
      if (res.status === 409 || res.status === 422) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub rejected the change; the file may have changed. Re-import and review it again.", 409);
      throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub request failed (${res.status}); check repository permissions and branch protection.`, 502);
    }
    return res.json as Record<string, unknown>;
  } catch (err) {
    if (isCletusError(err)) throw err;
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub request failed or timed out", 502);
  }
}

/** Verify the source snapshot and the current default branch contain the same existing file. */
export async function prepareGithubFileChange(input: { repo: string; path: string; commit: string }, token: string, fetcher?: typeof fetch) {
  if (!validGithubRepo(input.repo) || !validGithubFilePath(input.path) || !isSha(input.commit)) throw new CletusError(ErrorCodes.VALIDATION, "Invalid repository, file path or commit", 400);
  const [owner, name] = input.repo.split("/");
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const repoInfo = await githubJson(base, token, { fetcher });
  const branch = repoInfo.default_branch;
  if (typeof branch !== "string" || !branch || branch.length > 255 || /[\x00-\x1f\x7f]/.test(branch)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Cannot determine the default branch", 502);
  const path = input.path.split("/").map(encodeURIComponent).join("/");
  const original = await githubJson(`${base}/contents/${path}?ref=${encodeURIComponent(input.commit)}`, token, { fetcher });
  const current = await githubJson(`${base}/contents/${path}?ref=${encodeURIComponent(branch)}`, token, { fetcher });
  if (original.type !== "file" || current.type !== "file" || !isSha(original.sha) || !isSha(current.sha)) throw new CletusError(ErrorCodes.VALIDATION, "Only existing regular files can be updated", 400);
  if (original.sha !== current.sha) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "The GitHub file changed since import. Re-import and review it again.", 409);
  return { branch, blob: original.sha };
}

export async function writeGithubFile(input: { repo: string; path: string; branch: string; blob: string; content: string }, token: string, fetcher?: typeof fetch) {
  if (!validGithubRepo(input.repo) || !validGithubFilePath(input.path) || !isSha(input.blob) || !input.branch || input.branch.length > 255 || /[\x00-\x1f\x7f]/.test(input.branch) || Buffer.byteLength(input.content) > 12_000 || input.content.includes("\0")) throw new CletusError(ErrorCodes.VALIDATION, "Invalid GitHub file update", 400);
  const [owner, name] = input.repo.split("/");
  const path = input.path.split("/").map(encodeURIComponent).join("/");
  const result = await githubJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${path}`, token, { fetcher, method: "PUT", body: JSON.stringify({ message: `Update ${input.path} via Cletus`, content: Buffer.from(input.content, "utf8").toString("base64"), sha: input.blob, branch: input.branch }) });
  const commit = (result.commit as { sha?: unknown } | undefined)?.sha;
  if (!isSha(commit)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "GitHub did not return a commit ID; verify the repository before retrying.", 502);
  return { commit };
}
