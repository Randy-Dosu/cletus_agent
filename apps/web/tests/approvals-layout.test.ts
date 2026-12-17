import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../app/app/approvals/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("Approvals layout", () => {
  it("provides a responsive queue, detail panel and empty state", () => {
    expect(page).toContain('className="page approvals-page"');
    expect(page).toContain('className="approvals-queue"');
    expect(page).toContain('className="card approvals-empty"');
    expect(css).toMatch(/\.approvals-page \.approvals-grid\s*\{[^}]*minmax\(235px, 0\.9fr\)/);
    expect(css).toMatch(/@media \(max-width: 767px\)\s*\{[\s\S]*?\.approvals-page \.approvals-grid\s*\{\s*grid-template-columns: minmax\(0, 1fr\)/);
  });
  it("keeps the request preview visible and prevents decisions on expired requests", () => {
    expect(page).toContain('selected.dataSummary.minimizedPreview');
    expect(page).toContain('aria-pressed={isSel}');
    expect(page.match(/disabled=\{busy \|\| Date.parse\(selected.expiresAt\) <= now\}/g)).toHaveLength(2);
    expect(page).not.toContain('showExact');
  });
});
