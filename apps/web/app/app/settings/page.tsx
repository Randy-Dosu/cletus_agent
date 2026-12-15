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

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const idx = TABS.indexOf(tab);
    const next = TABS[(idx + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    select(next);
    const el = document.getElementById(`tab-${next}`);
    el?.focus();
  }

  const isOwner = me?.user.role === "owner";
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
  const visibleTabs: Tab[] = isOwner ? [...TABS] : TABS.filter((x) => x !== "advanced");

  return (
    <div className="page" style={{ maxWidth: 880 }}>
      <div className="page-head">
        <h1 className="page-title">{t("settings.title")}</h1>
      </div>

      <div className="tabs" role="tablist" aria-label={t("settings.title")} onKeyDown={onKeyDown}>
        {visibleTabs.map((x) => (
          <button
            key={x}
            id={`tab-${x}`}
            type="button"
            role="tab"
            aria-selected={tab === x}
            aria-controls={`panel-${x}`}
            tabIndex={tab === x ? 0 : -1}
            className={`tab${tab === x ? " active" : ""}`}
            onClick={() => select(x)}
          >
            {labels[x]}
          </button>
        ))}
      </div>

      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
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
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 24 }}>Loading…</p>}>
      <SettingsInner />
    </Suspense>
  );
}
