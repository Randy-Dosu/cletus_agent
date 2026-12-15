import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { translate } from "../lib/i18n";
import { AppNav } from "../components/AppNav";
import { AccountTab } from "../app/app/settings/account-tab";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/settings", useRouter: () => router }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => createElement("a", { href }, children) }));
vi.mock("@/components/BrandMark", () => ({ BrandMark: () => createElement("span", null, "Cletus") }));
vi.mock("@/components/Prefs", () => ({ usePrefs: () => ({ lang: "en", t: (key: Parameters<typeof translate>[1]) => translate("en", key), setLang: vi.fn(), theme: "system", setTheme: vi.fn() }) }));

const navProps = {
  primary: [{ href: "/app/settings", label: "Settings", icon: "settings" as const }],
  tools: [], budgetPct: 0, budgetExhausted: false,
  workspaceName: "Test workspace", displayName: "Test user", role: "owner", userLanguage: "en",
};

function signOutButton(view: ReturnType<typeof create>) {
  return view.root.findAllByType("button").find((button) => button.findAllByType("span").some((span) => span.children.includes("Sign out")))!;
}

describe("sign-out confirmation", () => {
  it("requires acceptance from the sidebar and mobile sheet before ending the session", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("window", { confirm, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    router.push.mockClear(); router.refresh.mockClear();
    let view!: ReturnType<typeof create>;
    try {
      act(() => { view = create(createElement(AppNav, navProps)); });
      await act(async () => { signOutButton(view).props.onClick(); });
      expect(confirm).toHaveBeenCalledWith(translate("en", "auth.confirmSignOut"));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();

      act(() => view.root.findAllByProps({ "aria-haspopup": "dialog" })[0].props.onClick());
      const sheet = view.root.findByProps({ className: "sheet" });
      const mobileSignOut = sheet.findAllByType("button").find((button) => button.findAllByType("svg").length > 0 && button.children.some((child) => child === "Sign out"));
      await act(async () => { mobileSignOut!.props.onClick(); });
      expect(fetchMock).not.toHaveBeenCalled();

      confirm.mockReturnValue(true);
      await act(async () => { mobileSignOut!.props.onClick(); });
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/auth/logout", { method: "POST" });
      expect(router.push).toHaveBeenCalledWith("/login");
      expect(router.refresh).toHaveBeenCalledOnce();
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("also protects the Account settings sign-out button", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("window", { confirm });
    const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => url === "/api/me" ? { user: { id: "u1", email: "user@example.test", displayName: "Test", language: "en", timezone: "UTC", role: "owner", mfaEnabled: false } } : {} }));
    vi.stubGlobal("fetch", fetchMock);
    router.push.mockClear(); router.refresh.mockClear();
    let view!: ReturnType<typeof create>;
    try {
      await act(async () => { view = create(createElement(AccountTab)); });
      const button = view.root.findAllByType("button").find((b) => b.children.includes("Sign out on this browser"))!;
      await act(async () => { button.props.onClick(); });
      expect(confirm).toHaveBeenCalledWith(translate("en", "auth.confirmSignOut"));
      expect(fetchMock).toHaveBeenCalledTimes(1); // /api/me only
      expect(router.push).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await act(async () => { button.props.onClick(); });
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
      expect(router.push).toHaveBeenCalledWith("/login");
    } finally {
      if (view) act(() => view.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("has a Spanish confirmation prompt", () => {
    expect(translate("es", "auth.confirmSignOut")).toBe("¿Seguro que quieres cerrar sesión en este navegador?");
  });
});
