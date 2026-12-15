import { redirect } from "next/navigation";
import { Permission, can, type Workspace } from "@cletus/core";
import { getAuthContext } from "@/lib/session";
import { getStore } from "@/lib/store";
import { AppNav, type NavItem } from "@/components/AppNav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const store = getStore();
  const ws = await store.get<Workspace>("workspaces", ctx.actor.workspaceId);

  const pendingApprovals = (await store.list("approvals", { workspaceId: ctx.actor.workspaceId, status: "pending" })).length;
  const pendingTasks = (await store.list("tasks", { workspaceId: ctx.actor.workspaceId, ownerId: ctx.user.id })).filter(
    (t) => !t.deletedAt && ["awaiting_approval", "running", "queued"].includes(String((t as { status?: string }).status)),
  ).length;

  const items: NavItem[] = [
    { href: "/app", label: "Home" },
    { href: "/app/assistant", label: "Assistant", badge: pendingTasks || undefined },
    { href: "/app/approvals", label: "Approvals", badge: pendingApprovals || undefined },
    { href: "/app/tasks", label: "Tasks" },
    { href: "/app/files", label: "Files" },
    { href: "/app/library", label: "Library" },
    { href: "/app/memory", label: "Memory" },
    { href: "/app/projects", label: "Projects" },
    { href: "/app/agents", label: "Agents & Workflows" },
    { href: "/app/calendar", label: "Calendar" },
    { href: "/app/research", label: "Research" },
    { href: "/app/integrations", label: "Integrations" },
    { href: "/app/devices", label: "Devices" },
    { href: "/app/voice", label: "Voice" },
    { href: "/app/activity", label: "Activity" },
  ];
  if (can(ctx.actor, Permission.MEMBERS_INVITE)) items.push({ href: "/app/members", label: "Members" });
  items.push({ href: "/app/settings", label: "Settings" });

  return (
    <div className="shell">
      <AppNav
        items={items}
        displayName={ctx.user.displayName}
        role={ctx.user.role}
        workspaceName={ws?.name || "Workspace"}
      />
      <main className="main">{children}</main>
    </div>
  );
}
