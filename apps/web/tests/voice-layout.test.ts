import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { VOICE_CLONE_STATEMENT } from "@cletus/core";
import { translate } from "../lib/i18n";
import VoicePage from "../app/app/voice/page";

const prefs = vi.hoisted(() => ({ lang: "en" as "en" | "es" }));
const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(prefs.lang, key, vars);
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: prefs.lang, t }) }));
const css = readFileSync(new URL("../app/app/voice/voice.css", import.meta.url), "utf8");

describe("Voice page design", () => {
  it.each([
    ["en", "Dictate, review, send.", "Transcript", "Voice samples"],
    ["es", "Dicta, revisa y envía.", "Transcripción", "Muestras de voz"],
  ] as const)("renders concise %s copy in two focused panels", (lang, intro, transcript, samples) => {
    prefs.lang = lang;
    const html = renderToStaticMarkup(createElement(VoicePage));
    expect(html).toContain(intro);
    expect(html).toContain(`>${transcript}</label>`);
    expect(html).toContain(samples);
    expect(html).toContain('class="voice-layout"');
    expect(html).not.toContain("On-device speech input/output");
    expect(html).not.toContain("Cloning is limited to");
    expect(html).not.toContain("Browser speech recognition runs on-device");
    expect(html).toContain(translate(lang, "voice.consentStatement"));
  });

  it("keeps full ownership consent instead of shortening the required disclosure", () => {
    expect(translate("en", "voice.consentStatement")).toBe(VOICE_CLONE_STATEMENT);
    expect(translate("es", "voice.consentStatement")).toContain("No la usaré para engañar ni suplantar a nadie.");
  });

  it("shows an asset list and keeps upload gated by sample and consent", async () => {
    prefs.lang = "en";
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", { SpeechRecognition: class {} });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({
      statement: VOICE_CLONE_STATEMENT,
      assets: [{ id: "v1", name: "My voice", language: "en", status: "approved", createdAt: "2026-12-15T00:00:00Z", consentRecord: { confirmedByName: "Owner", confirmedAt: "2026-12-15T00:00:00Z" } }],
    }) })));
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(VoicePage)); });
      expect(view.root.findAllByType("ul")).toHaveLength(1);
      expect(view.root.findAllByType("table")).toHaveLength(0);
      const upload = () => view.root.findAllByType("button").find((button) => button.props.className === "btn btn-primary voice-upload-button")!;
      expect(upload().props.disabled).toBe(true);
      act(() => view.root.findAllByType("input").find((input) => input.props.type === "checkbox")!.props.onChange({ target: { checked: true } }));
      expect(upload().props.disabled).toBe(true);
      act(() => view.root.findAllByType("input").find((input) => input.props.type === "file")!.props.onChange({ target: { files: [{ name: "sample.wav" }] } }));
      expect(upload().props.disabled).toBe(false);
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("stacks panels and actions on small screens", () => {
    expect(css).toContain("@media (max-width: 1199px)");
    expect(css).toContain(".voice-layout { grid-template-columns: minmax(0, 1fr); }");
    expect(css).toContain(".voice-actions .btn { flex: 1 1 100%; }");
  });
});
