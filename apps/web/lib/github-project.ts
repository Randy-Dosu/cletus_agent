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
