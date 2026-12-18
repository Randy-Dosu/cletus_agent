import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseStore } from "../lib/store/supabase-store";

afterEach(() => vi.unstubAllGlobals());
describe("Supabase ordered recent queries", () => {
  it("queries the newest live rows with project and workspace filters", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const store = new SupabaseStore({ url: "https://example.invalid", serviceKey: "test" });
    await store.listRecent("messages", { workspaceId: "ws", projectId: "p", kind: "project_supervisor_turn" }, 100);
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.searchParams.get("workspace_id")).toBe("eq.ws");
    expect(url.searchParams.get("data->>projectId")).toBe("eq.p");
    expect(url.searchParams.get("data->>deletedAt")).toBe("is.null");
    expect(url.searchParams.get("order")).toBe("created_at.desc,id.desc");
    expect(url.searchParams.get("limit")).toBe("100");
  });
});
