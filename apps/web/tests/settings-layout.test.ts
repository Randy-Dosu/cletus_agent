import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../app/app/settings/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("Settings layout", () => {
  it("keeps navigation and content in separate responsive columns", () => {
    expect(page).toContain('className="settings-layout"');
    expect(page).toContain('className="settings-tabs"');
    expect(page).toContain('className="settings-panel"');
    expect(css).toMatch(/\.settings-layout\s*\{[^}]*grid-template-columns:\s*190px minmax\(0, 1fr\)/);
    expect(css).toMatch(/@media \(max-width: 1099px\)\s*\{[\s\S]*?\.settings-layout\s*\{\s*display:\s*block/);
    expect(css).toMatch(/\.settings-tabs\s*\{[^}]*overflow-x:\s*auto/);
  });

  it("preserves keyboard tab navigation and readable card/row typography", () => {
    expect(page).toContain('aria-orientation={verticalTabs ? "vertical" : "horizontal"}');
    expect(page).toContain('verticalTabs ? "ArrowDown" : "ArrowRight"');
    expect(page).toContain('verticalTabs ? "ArrowUp" : "ArrowLeft"');
    expect(css).toMatch(/\.settings-panel \.col > \.card \+ \.card\s*\{\s*margin-top:\s*0/);
    expect(css).toMatch(/\.settings-panel \.card h3\s*\{[^}]*font-size:\s*18px/);
    expect(css).toMatch(/\.settings-panel \.setting-row\s*\{[^}]*box-shadow:\s*none/);
    expect(css).toMatch(/\.settings-panel \.alert-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  });
});
