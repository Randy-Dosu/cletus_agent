import { readFileSync } from "node:fs";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { translate } from "../lib/i18n";
import MembersPage from "../app/app/members/page";

const prefs = vi.hoisted(() => ({ lang: "en" as "en" | "es" }));
const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(prefs.lang, key, vars);
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: prefs.lang, t }) }));
const css = readFileSync(new URL("../app/app/members/members.css", import.meta.url), "utf8");
const members = [
  { id: "owner", email: "owner@example.test", displayName: "Owner", role: "owner", status: "active", permissions: [] },
  { id: "trusted", email: "member@example.test", displayName: "Team member", role: "trusted_user", status: "active", permissions: ["chat.use"] },
];

describe("Membership page layout", () => {
  it.each(["en", "es"] as const)("keeps the %s member actions and permissions in their own cards", async (lang) => {
    prefs.lang = lang;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => url === "/api/members" ? { members, canInvite: true } : { ok: true } }));
    vi.stubGlobal("fetch", fetchMock);
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(MembersPage)); });
      const entries = view.root.findAllByType("article");
      expect(entries).toHaveLength(2);
      expect(entries[0].findAllByType("details")).toHaveLength(0);
      expect(entries[1].findAllByType("details")).toHaveLength(1);
      expect(entries[1].findAllByType("summary")[0].children.join(" ")).toContain(lang === "es" ? "Permisos" : "Permissions");
      const buttons = entries[1].findAllByType("button");
      expect(buttons.some((button) => button.children.includes(lang === "es" ? "Suspender" : "Suspend"))).toBe(true);
      const chat = buttons.find((button) => button.children.includes(lang === "es" ? "Usar chat" : "Use chat"))!;
      expect(chat.props["aria-pressed"]).toBe(true);
      await act(async () => { chat.props.onClick(); });
      const patch = fetchMock.mock.calls.find((call) => call[0] === "/api/members/trusted");
      expect(patch).toBeDefined();
      expect(JSON.parse((patch![1] as { body: string }).body)).toEqual({ permissions: [] });
      expect(view.root.findAllByType("fieldset")).toHaveLength(1);
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("keeps permission controls read-only when inviting is not allowed", async () => {
    prefs.lang = "en";
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ members, canInvite: false }) })));
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(MembersPage)); });
      expect(view.root.findAllByType("form")).toHaveLength(0);
      expect(view.root.findAllByType("details")).toHaveLength(1);
      expect(view.root.findAllByType("details")[0].findAllByType("button").every((button) => button.props.disabled)).toBe(true);
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("wraps member information and stacks permissions on phones", () => {
    expect(css).toContain(".members-identity strong, .members-identity span { overflow-wrap: anywhere; }");
    expect(css).toContain(".members-feedback code { overflow-wrap: anywhere;");
    expect(css).toContain("@media (max-width: 600px)");
    expect(css).toContain(".members-permission-grid { grid-template-columns: minmax(0, 1fr); }");
  });
});
