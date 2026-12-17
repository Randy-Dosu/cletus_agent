"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AudioLines,
  Bot,
  Brain,
  Calendar,
  FolderKanban,
  Inbox,
  Library,
  ListChecks,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Plug,
  MonitorSmartphone,
  Settings,
  Telescope,
  Files,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { BrandMark } from "@/components/BrandMark";

export type NavIcon =
  | "chat"
  | "tasks"
  | "approvals"
  | "activity"
  | "files"
  | "settings"
  | "library"
  | "memory"
  | "projects"
  | "agents"
  | "calendar"
  | "research"
  | "integrations"
  | "devices"
  | "voice"
  | "members";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  badge?: number;
}

const ICONS: Record<NavIcon, LucideIcon> = {
  chat: MessageSquare,
  tasks: ListChecks,
  approvals: Inbox,
  activity: Activity,
  files: Files,
  settings: Settings,
  library: Library,
  memory: Brain,
  projects: FolderKanban,
  agents: Bot,
  calendar: Calendar,
  research: Telescope,
  integrations: Plug,
  devices: MonitorSmartphone,
  voice: AudioLines,
  members: Users,
};

export const PRIMARY_HREFS = ["/app/assistant", "/app/tasks", "/app/approvals", "/app/prep", "/app/activity", "/app/files", "/app/settings"];

function isActive(pathname: string, href: string): boolean {
  if (href === "/app/assistant") return pathname === "/app" || pathname === "/app/assistant" || pathname.startsWith("/app/assistant/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppNav({
  primary,
  tools,
  budgetPct,
  budgetExhausted,
  workspaceName,
  displayName,
  role,
  userLanguage,
}: {
  primary: NavItem[];
  tools: NavItem[];
  budgetPct: number;
  budgetExhausted: boolean;
  workspaceName: string;
  displayName: string;
  role: string;
  userLanguage: string;
}) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const { t, lang, setLang } = usePrefs();
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // First visit in this browser: use the account's saved language as the default.
  useEffect(() => {
    (window as unknown as { __cletusApplyProfileLang?: (l: string) => void }).__cletusApplyProfileLang?.(userLanguage);
  }, [userLanguage]);

  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSheetOpen(false);
    }
    window.addEventListener("keydown", onKey);
    sheetRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  async function logout() {
    if (!window.confirm(t("auth.confirmSignOut"))) return;
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  // Keep the sidebar label for the six primary destinations translated; other labels arrive pre-translated or as-is.
  function labelFor(item: NavItem): string {
    const map: Record<string, Parameters<typeof t>[0]> = {
      "/app/assistant": "nav.chat",
      "/app/tasks": "nav.tasks",
      "/app/approvals": "nav.approvals",
      "/app/activity": "nav.activity",
      "/app/files": "nav.files",
      "/app/settings": "nav.settings",
      "/app/library": "nav.library",
      "/app/memory": "nav.memory",
      "/app/projects": "nav.projects",
      "/app/agents": "nav.agents",
      "/app/calendar": "nav.calendar",
      "/app/research": "nav.research",
      "/app/integrations": "nav.integrations",
      "/app/devices": "nav.devices",
      "/app/voice": "nav.voice",
      "/app/members": "nav.members",
    };
    const key = map[item.href];
    return key ? t(key) : item.label;
  }

  const approvals = primary.find((i) => i.href === "/app/approvals");
  const approvalCount = approvals?.badge || 0;
  const pct = Math.max(0, Math.min(100, Math.round(budgetPct)));
  const meterClass = budgetExhausted || pct >= 100 ? "meter meter-danger" : pct >= 70 ? "meter meter-warn" : "meter";

  function renderLink(item: NavItem, onNavigate?: () => void) {
    const Icon = ICONS[item.icon] || MessageSquare;
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={`nav-link${active ? " active" : ""}`}
        aria-current={active ? "page" : undefined}
        title={labelFor(item)}
        onClick={onNavigate}
      >
        <Icon aria-hidden="true" />
        <span className="nav-label">{labelFor(item)}</span>
        {item.badge ? (
          <span className="nav-count" aria-label={lang === "es" ? `${item.badge} pendientes` : `${item.badge} waiting`}>
            {item.badge > 99 ? "99+" : item.badge}
          </span>
        ) : null}
      </Link>
    );
  }

  return (
    <>
      <a href="#main-content" className="skip-link">
        {lang === "es" ? "Saltar al contenido" : "Skip to content"}
      </a>

      <aside className="sidebar" aria-label={lang === "es" ? "Navegación principal" : "Primary navigation"}>
        <div className="brand-row" title={workspaceName}>
          <BrandMark />
          <span className="brand-name">Cletus<span className="brand-tagline">A SPACE TO LEARN</span></span>
        </div>

        <nav className="nav-list" aria-label={lang === "es" ? "Destinos" : "Destinations"}>
          {primary.map((it) => renderLink(it))}
          <button
            type="button"
            className="nav-link nav-more"
            onClick={() => setSheetOpen(true)}
            title={t("nav.more")}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
          >
            <MoreHorizontal aria-hidden="true" />
            <span className="nav-label">{t("nav.more")}</span>
          </button>
        </nav>

        <div className="sidebar-foot">
          <div>
            <div className="budget-label">
              {budgetExhausted ? t("sidebar.budgetExhausted") : t("sidebar.budgetUsed", { pct })}
            </div>
            <span className="budget-compact" aria-hidden="true">{pct}%</span>
            <div className={meterClass} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("sidebar.budgetUsed", { pct })}>
              <span style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="lang-switch" role="group" aria-label={t("common.language")}>
            <button type="button" className="lang-btn" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
            <span aria-hidden="true">·</span>
            <button type="button" className="lang-btn" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout} title={`${displayName} · ${role.replace("_", " ")}`} style={{ justifyContent: "flex-start" }}>
            <LogOut aria-hidden="true" />
            <span className="nav-label">{t("nav.signOut")}</span>
          </button>
        </div>
      </aside>

      {/* Phone tab bar: Chat, Tasks, Approvals, More */}
      <nav className="tabbar" aria-label={lang === "es" ? "Navegación" : "Navigation"}>
        {primary.slice(0, 3).map((it) => {
          const Icon = ICONS[it.icon];
          const active = isActive(pathname, it.href);
          return (
            <Link key={it.href} href={it.href} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
              <Icon aria-hidden="true" />
              <span>{labelFor(it)}</span>
              {it.badge ? <span className="tabbar-count">{it.badge > 9 ? "9+" : it.badge}</span> : null}
            </Link>
          );
        })}
        <button type="button" onClick={() => setSheetOpen(true)} aria-haspopup="dialog" aria-expanded={sheetOpen} className={PRIMARY_HREFS.slice(3).some((h) => isActive(pathname, h)) ? "active" : ""}>
          <MoreHorizontal aria-hidden="true" />
          <span>{t("nav.more")}</span>
        </button>
      </nav>

      {sheetOpen && (
        <div className="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setSheetOpen(false); }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={t("nav.moreTitle")} tabIndex={-1} ref={sheetRef}>
            <div className="sheet-head">
              <strong>{t("nav.moreTitle")}</strong>
              <button type="button" className="icon-btn" onClick={() => setSheetOpen(false)} aria-label={t("common.close")}>
                <X aria-hidden="true" />
              </button>
            </div>
            <nav className="nav-list" aria-label={t("nav.moreTitle")}>
              {primary.slice(3).map((it) => renderLink(it, () => setSheetOpen(false)))}
            </nav>
            {tools.length > 0 && (
              <>
                <div className="sheet-group-label">{t("nav.tools")}</div>
                <nav className="nav-list" aria-label={t("nav.tools")}>
                  {tools.map((it) => renderLink(it, () => setSheetOpen(false)))}
                </nav>
              </>
            )}
            <div className="sheet-group-label">{t("common.language")}</div>
            <div className="lang-switch" style={{ padding: "0 12px" }}>
              <button type="button" className="lang-btn" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
              <span aria-hidden="true">·</span>
              <button type="button" className="lang-btn" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button>
            </div>
            <div style={{ padding: "10px 12px" }}>
              <div className="budget-label">{budgetExhausted ? t("sidebar.budgetExhausted") : t("sidebar.budgetUsed", { pct })}</div>
              <div className={meterClass}><span style={{ width: `${pct}%` }} /></div>
            </div>
            <div style={{ padding: "0 12px 12px" }}>
              <button type="button" className="btn btn-sm" onClick={logout} style={{ width: "100%" }}>
                <LogOut aria-hidden="true" /> {t("nav.signOut")}
              </button>
              <p className="tiny muted mt-1" style={{ marginBottom: 0 }}>{displayName} · {role.replace("_", " ")}</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
