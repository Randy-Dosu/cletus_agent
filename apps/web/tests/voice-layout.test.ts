import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { translate } from "../lib/i18n";
import VoicePage from "../app/app/voice/page";

const prefs = vi.hoisted(() => ({ lang: "en" as "en" | "es" }));
const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(prefs.lang, key, vars);
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: prefs.lang, t }) }));
const css = readFileSync(new URL("../app/app/voice/voice.css", import.meta.url), "utf8");

describe("Voice page", () => {
  it.each([["en", "Dictate, review, send.", "Transcript"], ["es", "Dicta, revisa y envía.", "Transcripción"]] as const)("retains dictation and removes voice samples in %s", (lang, intro, transcript) => {
    prefs.lang = lang;
    const html = renderToStaticMarkup(createElement(VoicePage));
    expect(html).toContain(intro);
    expect(html).toContain(`>${transcript}</label>`);
    expect(html).not.toContain("voice-assets");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("Voice samples");
  });
  it("keeps voice controls responsive", () => {
    expect(css).toContain("@media (max-width: 1199px)");
    expect(css).toContain(".voice-actions .btn { flex: 1 1 100%; }");
  });
});
