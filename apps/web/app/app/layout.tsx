import { redirect } from "next/navigation";
import { Permission, can, getMonthlySpend, type Workspace } from "@cletus/core";
import { getAuthContext } from "@/lib/session";
import { getStore } from "@/lib/store";
import { AppNav, type NavItem } from "@/components/AppNav";
import { PrefsProvider } from "@/components/Prefs";
import { AlertsHost } from "@/components/AlertsHost";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const store = getStore();
  const ws = await store.get<Workspace>("workspaces", ctx.actor.workspaceId);

  const pendingApprovals = (await store.list("approvals", { workspaceId: ctx.actor.workspaceId, status: "pending" })).filter((a) => !a.deletedAt).length;

  const primary: NavItem[] = [
    { href: "/app/assistant", label: "Chat", icon: "chat" },
    { href: "/app/tasks", label: "Tasks", icon: "tasks" },
    { href: "/app/approvals", label: "Approvals", icon: "approvals", badge: pendingApprovals || undefined },
    { href: "/app/prep", label: "Cletus Prep", icon: "library" },
    { href: "/app/activity", label: "Activity", icon: "activity" },
    { href: "/app/files", label: "Files", icon: "files" },
    { href: "/app/settings", label: "Settings", icon: "settings" },
  ];

  const tools: NavItem[] = [
    { href: "/app/library", label: "Library", icon: "library" },
    { href: "/app/memory", label: "Memory", icon: "memory" },
    { href: "/app/projects", label: "Projects", icon: "projects" },
    { href: "/app/agents", label: "Agents & Workflows", icon: "agents" },
    { href: "/app/calendar", label: "Calendar", icon: "calendar" },
    { href: "/app/research", label: "Research", icon: "research" },
    { href: "/app/integrations", label: "Integrations", icon: "integrations" },
    { href: "/app/devices", label: "Devices", icon: "devices" },
    { href: "/app/voice", label: "Voice", icon: "voice" },
  ];
  if (can(ctx.actor, Permission.MEMBERS_INVITE)) tools.push({ href: "/app/members", label: "Members", icon: "members" });

  const ceiling = ws?.settings.monthlyBudgetUsd ?? 10;
  const spent = await getMonthlySpend(store, ctx.actor.workspaceId).catch(() => 0);
  const budgetPct = ceiling > 0 ? Math.min(999, Math.round((spent / ceiling) * 100)) : 0;

  return (
    <PrefsProvider>
      <div className="shell">
        <AppNav
          primary={primary}
          tools={tools}
          budgetPct={budgetPct}
          budgetExhausted={budgetPct >= 100}
          workspaceName={ws?.name || "Workspace"}
          displayName={ctx.user.displayName}
          role={ctx.user.role}
          userLanguage={ctx.user.language}
        />
        <main className="main" id="main-content" tabIndex={-1}>
          {children}
        </main>
        <AlertsHost pendingApprovals={pendingApprovals} />
      </div>
    </PrefsProvider>
  );
}
