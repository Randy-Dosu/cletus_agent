"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePrefs } from "@/components/Prefs";
import { PrivacyTab } from "./privacy-tab";
import { AccountTab } from "./account-tab";
import { BudgetTab } from "./budget-tab";
import { MembersTab } from "./members-tab";
import { CalendarTab } from "./calendar-tab";
import { NotificationsTab } from "./notifications-tab";
import { VoiceTab } from "./voice-tab";
import { OwnerControls } from "./owner-controls";
import { OpsPanel } from "./ops-panel";
import { PolicySimulator } from "./policy-sim";

const TABS = ["privacy", "account", "budget", "members", "calendar", "notifications", "voice", "advanced"] as const;
type Tab = (typeof TABS)[number];

interface Me {
  user: { id: string; role: string; language: string; displayName: string; email: string };
  workspace: { settings: { defaultProvider?: string | null } } | null;
}

function SettingsInner() {
  const { t } = usePrefs();
  const params = useSearchParams();
  const requested = params.get("tab");
  const [tab, setTab] = useState<Tab>(TABS.includes((requested || "") as Tab) ? (requested as Tab) : "privacy");
  const [me, setMe] = useState<Me | null>(null);
  const [members, setMembers] = useState<Array<{ userId: string; displayName: string | null }>>([]);
  const [verticalTabs, setVerticalTabs] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1100px)");
    const update = () => setVerticalTabs(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (requested && TABS.includes(requested as Tab) && requested !== tab) setTab(requested as Tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.user) setMe(d); }).catch(() => undefined);
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.members) setMembers((d.members as Array<{ id: string; userId?: string; displayName: string | null }>).map((m) => ({ userId: m.userId || m.id, displayName: m.displayName })));
      })
      .catch(() => undefined);
  }, []);

  const select = useCallback((next: Tab) => {
    setTab(next);
    const url = next === "privacy" ? "/app/settings" : `/app/settings?tab=${next}`;
    window.history.replaceState(null, "", url);
  }, []);

  const isOwner = me?.user.role === "owner";
  const visibleTabs: Tab[] = isOwner ? [...TABS] : TABS.filter((x) => x !== "advanced");

  useEffect(() => {
    if (me && !isOwner && tab === "advanced") select("privacy");
  }, [me, isOwner, tab, select]);

  // Deep links to later tabs should reveal the selected item in the compact tab strip.
  useEffect(() => {
    if (verticalTabs) return;
    const list = document.querySelector<HTMLElement>(".settings-tabs");
    const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !selected) return;
    const bounds = list.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.left < bounds.left) list.scrollLeft -= bounds.left - item.left;
    else if (item.right > bounds.right) list.scrollLeft += item.right - bounds.right;
  }, [tab, verticalTabs, isOwner]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const forward = verticalTabs ? "ArrowDown" : "ArrowRight";
    const backward = verticalTabs ? "ArrowUp" : "ArrowLeft";
    if (e.key !== forward && e.key !== backward && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const idx = visibleTabs.indexOf(tab);
    const next = e.key === "Home" ? visibleTabs[0]
      : e.key === "End" ? visibleTabs[visibleTabs.length - 1]
      : visibleTabs[(idx + (e.key === forward ? 1 : visibleTabs.length - 1)) % visibleTabs.length];
    select(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  const labels: Record<Tab, string> = {
    privacy: t("settings.tabPrivacy"),
    account: t("settings.tabAccount"),
    budget: t("settings.tabBudget"),
    members: t("settings.tabMembers"),
    calendar: t("settings.tabCalendar"),
    notifications: t("settings.tabNotifications"),
    voice: t("settings.tabVoice"),
    advanced: t("settings.tabAdvanced"),
  };
  return (
    <div className="page settings-page">
      <div className="page-head">
        <h1 className="page-title">{t("settings.title")}</h1>
      </div>

      <div className="settings-layout">
        <div className="settings-tabs" role="tablist" aria-label={t("settings.title")} aria-orientation={verticalTabs ? "vertical" : "horizontal"} onKeyDown={onKeyDown}>
          {visibleTabs.map((x) => (
            <button
              key={x}
              id={`tab-${x}`}
              type="button"
              role="tab"
              aria-selected={tab === x}
              aria-controls={`panel-${x}`}
              tabIndex={tab === x ? 0 : -1}
              className={`settings-tab${tab === x ? " active" : ""}`}
              onClick={() => select(x)}
            >
              {labels[x]}
            </button>
          ))}
        </div>

        <div id={`panel-${tab}`} className="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
          {tab === "privacy" && <PrivacyTab />}
          {tab === "account" && <AccountTab />}
          {tab === "budget" && <BudgetTab isOwner={Boolean(isOwner)} />}
          {tab === "members" && <MembersTab />}
          {tab === "calendar" && <CalendarTab />}
          {tab === "notifications" && <NotificationsTab members={members} />}
          {tab === "voice" && <VoiceTab />}
          {tab === "advanced" && isOwner && (
            <div className="col" style={{ gap: 16 }}>
              <OwnerControls />
              <OpsPanel />
              <PolicySimulator />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 24 }}>Loading…</p>}>
      <SettingsInner />
    </Suspense>
  );
}
