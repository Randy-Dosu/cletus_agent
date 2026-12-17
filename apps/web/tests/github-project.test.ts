import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimitsForTest } from "@cletus/core";
import { fetchGithubSnapshot, validGithubRepo } from "../lib/github-project";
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
