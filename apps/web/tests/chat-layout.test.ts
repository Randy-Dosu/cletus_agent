import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/app/assistant/page.tsx", import.meta.url), "utf8");

describe("pinned chat composer layout", () => {
  it("bounds the chat to the viewport and lets only the conversation area scroll", () => {
    expect(css).toMatch(/\.chat-column\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*88px\)/);
    expect(css).toMatch(/\.chat-scroll\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.composer\s*\{[^}]*flex:\s*none/);
    expect(css).toMatch(/@media\s*\(max-width:\s*767px\)[\s\S]*?\.chat-column\s*\{\s*height:\s*calc\(100dvh\s*-\s*96px\s*-\s*env\(safe-area-inset-bottom\)\)/);
  });

  it("renders the composer after, not inside, the scrolling messages panel", () => {
    const scrollStart = page.indexOf('<div className="chat-scroll"');
    const scrollEnd = page.indexOf("{/* Dictation consent card */}", scrollStart);
    const composer = page.indexOf('<form className="composer"', scrollEnd);
    expect(scrollStart).toBeGreaterThan(0);
    expect(scrollEnd).toBeGreaterThan(scrollStart);
    expect(composer).toBeGreaterThan(scrollEnd);
    // Optional plan controls must not appear below the composer and move it upwards.
    expect(page.indexOf('className="btn-link tiny" onClick={makePlan}')).toBeLessThan(composer);
  });
});
