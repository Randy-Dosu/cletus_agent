import { readFileSync } from "node:fs";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import DevicesPage from "../app/app/devices/page";

const prefs = vi.hoisted(() => ({ lang: "en" as "en" | "es" }));
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: prefs.lang }) }));

const css = readFileSync(new URL("../app/app/devices/devices.css", import.meta.url), "utf8");
const devices = [
  { id: "a", name: "Laptop with a long device name", platform: "windows", status: "active", agentVersion: "1.0", lastSeenAt: null, approvedRoots: ["C:/Users/Example/Documents with a long folder name"], allowlistedApps: ["notepad.exe"] },
  { id: "b", name: "Desktop", platform: "linux", status: "paused", agentVersion: "1.0", lastSeenAt: null, approvedRoots: [], allowlistedApps: [] },
];

describe("Devices page layout", () => {
  it.each(["en", "es"] as const)("keeps the %s device controls and details together", async (lang) => {
    prefs.lang = lang;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () =>
      url === "/api/devices" ? { devices } : { device: devices[0], commands: [{ id: "cmd-1", type: "file.list", status: "queued", createdAt: "2026-12-15T00:00:00Z" }] },
    })));
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(DevicesPage)); });
      expect(view.root.findAllByProps({ className: "devices-register-form" })).toHaveLength(1);
      const entries = view.root.findAllByType("article");
      expect(entries).toHaveLength(2);
      const manage = entries[0].findAllByType("button").find((button) => button.children.includes(lang === "es" ? "Gestionar" : "Manage"));
      await act(async () => { manage!.props.onClick(); });
      expect(entries[0].findAllByProps({ className: "device-selected" })).toHaveLength(1);
      expect(entries[1].findAllByProps({ className: "device-selected" })).toHaveLength(0);
      expect(entries[0].findAllByProps({ className: "devices-command-scroll" })).toHaveLength(1);
      const close = entries[0].findAllByType("button").find((button) => button.children.includes(lang === "es" ? "Cerrar" : "Close"));
      act(() => close!.props.onClick());
      expect(view.root.findAllByProps({ className: "device-selected" })).toHaveLength(0);
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("stacks forms on narrow screens and scrolls only the command history table", () => {
    expect(css).toContain(".devices-command-scroll { max-width: 100%; overflow-x: auto;");
    expect(css).toContain("@media (max-width: 700px)");
    expect(css).toContain(".devices-command-form { grid-template-columns: minmax(0, 1fr);");
    expect(css).toContain(".device-entry-facts { grid-template-columns: minmax(0, 1fr);");
  });
});
