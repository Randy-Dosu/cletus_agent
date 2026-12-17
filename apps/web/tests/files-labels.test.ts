import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { translate } from "../lib/i18n";
import FilesPage from "../app/app/files/page";

const prefs = vi.hoisted(() => ({ lang: "en" as "en" | "es" }));
const translateForPrefs = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(prefs.lang, key, vars);
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: prefs.lang, t: translateForPrefs, announce: () => {} }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => createElement("a", { href }, children) }));

const page = readFileSync(new URL("../app/app/files/page.tsx", import.meta.url), "utf8");

describe("Files page labels", () => {
  it.each([
    ["en", "Choose files", "Search files", "Your files are private to your account."],
    ["es", "Elegir archivos", "Buscar archivos", "Tus archivos son privados en tu cuenta."],
  ] as const)("renders the %s picker and page labels without keys", (lang, choose, search, privacy) => {
    prefs.lang = lang;
    const html = renderToStaticMarkup(createElement(FilesPage));
    expect(html).toContain(`>${choose}</button>`);
    expect(html).toContain(`placeholder="${search}"`);
    expect(html).toContain(privacy);
    expect(html).not.toMatch(/\bfile\.choose\b|\bfiles\.choose\b/);
  });

  it.each([
    ["en", "1 file", "Ask about this file", "Delete this file?"],
    ["es", "1 archivo", "Preguntar sobre este archivo", "¿Eliminar este archivo?"],
  ] as const)("renders %s list and dialog labels after loading", async (lang, count, askTitle, deleteTitle) => {
    prefs.lang = lang;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({
      files: [{ id: "fil_1", filename: "demo.pdf", size: 1024, pageCount: 2, status: "parsed", scanStatus: "validated", createdAt: "2026-12-15T00:00:00Z" }],
      usedBytes: 1024, quotaBytes: 1024 * 1024,
    }) })));
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(FilesPage)); });
      const text = () => JSON.stringify(view.toJSON());
      expect(text()).toContain(count);
      expect(text()).not.toContain("file.choose");
      const buttons = () => view.root.findAllByType("button");
      act(() => buttons().find((b) => b.children.includes(lang === "en" ? "Ask" : "Preguntar"))!.props.onClick());
      expect(text()).toContain(askTitle);
      act(() => view.root.findByProps({ "aria-label": lang === "en" ? "Close" : "Cerrar" }).props.onClick());
      act(() => buttons().find((b) => b.children.includes(lang === "en" ? "Delete" : "Eliminar"))!.props.onClick());
      expect(text()).toContain(deleteTitle);
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("shows Choose files, not a translation key, on the file picker", () => {
    expect(translate("en", "files.choose")).toBe("Choose files");
    expect(translate("es", "files.choose")).toBe("Elegir archivos");
    expect(page).toContain('aria-label={t("files.chooseFiles")}');
    expect(page).toContain('uploading ? t("files.uploading", { pct: uploading.pct }) : t("files.choose")');
    expect(page).not.toContain('t("file.choose")');
  });

  it("localizes the search, counts, dialogs, privacy text and errors", () => {
    for (const snippet of [
      'placeholder={t("files.search")}',
      't(visible.length === 1 ? "files.countOne" : "files.countMany", { count: visible.length })',
      't("files.privacyDetail")',
      't("files.askTitle")',
      't("files.deleteConfirmBody", { name: `"${deleteTarget.filename}"` })',
      't("files.uploadFailed")',
    ]) expect(page).toContain(snippet);
    expect(translate("en", "files.countOne", { count: 1 })).toBe("1 file");
    expect(translate("es", "files.countMany", { count: 2 })).toBe("2 archivos");
    expect(translate("es", "files.deleteConfirmBody", { name: '"demo.pdf"' })).toContain('"demo.pdf"');
  });

  it("only offers file extensions that the API supports", () => {
    expect(page).toContain('const ACCEPT = ".pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.json,.zip"');
    expect(translate("en", "files.dropSub")).toContain("10 MB per file");
  });
});
