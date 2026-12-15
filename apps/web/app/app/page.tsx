import Link from "next/link";
import { listMembers } from "@cletus/core";
import { getAuthContext } from "@/lib/session";
import { getStore } from "@/lib/store";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AppHome() {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const store = getStore();
  const members = await listMembers(store, ctx.actor.workspaceId);
  const conversations = (await store.list("conversations", { ownerId: ctx.user.id })).filter((c) => !c.deletedAt);
  const tasks = (await store.list("tasks", { workspaceId: ctx.actor.workspaceId })).filter((t) => !t.deletedAt);
  const pendingApprovals = (await store.list("approvals", { workspaceId: ctx.actor.workspaceId, status: "pending" })).filter((a) => !a.deletedAt);

  const cards = [
    { title: "Assistant", body: "Chat with privacy-gated planning and reasoning.", href: "/app/assistant" },
    { title: "Approvals", body: `${pendingApprovals.length} pending exact-request approval(s).`, href: "/app/approvals" },
    { title: "Tasks", body: `${tasks.length} task(s) in this workspace.`, href: "/app/tasks" },
    { title: "Files", body: "Upload and process documents with citations.", href: "/app/files" },
    { title: "Calendar", body: "Read events; create or edit only after approval.", href: "/app/calendar" },
    { title: "Voice", body: "Speech input and output, English and Spanish.", href: "/app/voice" },
  ];

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Workspace</div>
          <h1 className="page-title">Welcome, {ctx.user.displayName}</h1>
          <div className="page-sub">
            {members.length} member(s) · {conversations.length} conversation(s) · signed in as {ctx.user.role.replace("_", " ")}
          </div>
        </div>
        <Link href="/app/assistant" className="btn btn-primary">Open assistant</Link>
      </div>

      {!ctx.user.mfaEnabled && (
        <div className="banner banner-warn" style={{ marginBottom: 16 }}>
          MFA is not enabled for your account. <Link href="/app/settings">Enable two-factor authentication</Link> to protect owner controls.
        </div>
      )}

      <div className="grid grid-2">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="card" style={{ display: "block", color: "inherit" }}>
            <h3 style={{ marginBottom: 4 }}>{c.title}</h3>
            <p className="muted small mb-0">{c.body}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
