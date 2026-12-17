import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimitsForTest } from "@cletus/core";
import { fetchGithubSnapshot, validGithubRepo, parseGithubRepo, validGithubFilePath, prepareGithubFileChange, writeGithubFile } from "../lib/github-project";
const sha = "a".repeat(40);
const zip = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2]);
function mockFetch(location = `https://codeload.github.com/owner/repo/legacy.zip/${sha}`) {
  return vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ sha }), { status: 200, headers: { "content-type": "application/json" } }))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }))
    .mockResolvedValueOnce(new Response(zip, { status: 200, headers: { "content-type": "application/zip" } }));
}
beforeEach(() => resetRateLimitsForTest());
describe("GitHub project snapshots", () => {
  it("accepts only canonical GitHub repository URLs", () => {
    expect(parseGithubRepo("https://github.com/owner/repo.git")).toBe("owner/repo");
    expect(parseGithubRepo("https://github.com/owner/repo/")).toBe("owner/repo");
    for (const u of ["http://github.com/owner/repo", "https://github.com.evil.test/owner/repo", "https://github.com/owner/repo/tree/main", "https://github.com/owner/repo?redirect=x", "https://user@github.com/owner/repo"]) expect(parseGithubRepo(u)).toBeNull();
    for (const p of ["../file", ".env", ".github/workflows/a.yml", "dir/secret.key", "a//b"]) expect(validGithubFilePath(p)).toBe(false);
    expect(validGithubFilePath("src/app.js")).toBe(true);
  });
  it("detects conflicts and writes with the exact checked blob SHA", async () => {
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    const f = vi.fn().mockResolvedValueOnce(json({ default_branch: "main" })).mockResolvedValueOnce(json({ type: "file", sha })).mockResolvedValueOnce(json({ type: "file", sha })).mockResolvedValueOnce(json({ commit: { sha: "b".repeat(40) } }));
    const target = await prepareGithubFileChange({ repo: "owner/repo", path: "src/a.js", commit: "c".repeat(40) }, "token", f as unknown as typeof fetch);
    expect(target).toEqual({ branch: "main", blob: sha });
    expect(await writeGithubFile({ repo: "owner/repo", path: "src/a.js", branch: target.branch, blob: target.blob, content: "updated" }, "token", f as unknown as typeof fetch)).toEqual({ commit: "b".repeat(40) });
    expect(f.mock.calls[3][1].method).toBe("PUT");
    expect(JSON.parse(f.mock.calls[3][1].body)).toMatchObject({ branch: "main", sha, content: Buffer.from("updated").toString("base64") });
    const conflict = vi.fn().mockResolvedValueOnce(json({ default_branch: "main" })).mockResolvedValueOnce(json({ type: "file", sha })).mockResolvedValueOnce(json({ type: "file", sha: "d".repeat(40) }));
    await expect(prepareGithubFileChange({ repo: "owner/repo", path: "src/a.js", commit: "c".repeat(40) }, "token", conflict as unknown as typeof fetch)).rejects.toThrow(/changed/);
    expect(conflict).toHaveBeenCalledTimes(3);
  });
  it("pins the default branch and never sends credentials to archive storage", async () => {
    const fetcher = mockFetch();
    const result = await fetchGithubSnapshot("owner/repo", "secret-token", fetcher as unknown as typeof fetch);
    expect(result.sha).toBe(sha); expect(result.zip).toEqual(Buffer.from(zip));
    expect(fetcher.mock.calls[0][0]).toBe("https://api.github.com/repos/owner/repo/commits/HEAD");
    expect(fetcher.mock.calls[1][0]).toBe(`https://api.github.com/repos/owner/repo/zipball/${sha}`);
    expect(fetcher.mock.calls[1][1].headers.authorization).toBe("Bearer secret-token");
    expect(fetcher.mock.calls[2][1].headers.authorization).toBeUndefined();
    expect(fetcher.mock.calls[2][1].redirect).toBe("manual");
  });
  it("blocks untrusted, insecure, and mismatched redirects before fetching", async () => {
    for (const url of ["https://evil.test/archive", "http://codeload.github.com/owner/repo/legacy.zip/x", "https://codeload.github.com/other/repo/legacy.zip/x", "https://codeload.github.com.evil.test/owner/repo/x"]) {
      resetRateLimitsForTest(); const fetcher = mockFetch(url);
      await expect(fetchGithubSnapshot("owner/repo", "secret", fetcher as unknown as typeof fetch)).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
  it("bounds streamed archives and validates repository names", async () => {
    for (const value of ["../repo", "owner/../repo", "owner/repo?x=1", "https://github.com/a/b", "owner/."]) expect(validGithubRepo(value)).toBe(false);
    const fetcher = mockFetch(); fetcher.mockReset().mockResolvedValueOnce(new Response(JSON.stringify({ sha }), { headers: { "content-type": "application/json" } })).mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://codeload.github.com/owner/repo/legacy.zip/x" } })).mockResolvedValueOnce(new Response(new Uint8Array(3 * 1024 * 1024 + 1)));
    await expect(fetchGithubSnapshot("owner/repo", "secret", fetcher as unknown as typeof fetch)).rejects.toThrow(/3 MB/);
  });
});
