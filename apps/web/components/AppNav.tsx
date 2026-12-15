"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  badge?: number;
}

export function AppNav({
  items,
  displayName,
  role,
  workspaceName,
}: {
  items: NavItem[];
  displayName: string;
  role: string;
  workspaceName: string;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <aside className="sidebar">
      <div className="brand">Cletus</div>
      <div className="tiny" style={{ padding: "0 10px 12px", color: "#8f96b3" }}>
        {workspaceName}
        <div style={{ marginTop: 4 }}>
          {displayName} · <span style={{ textTransform: "lowercase" }}>{role.replace("_", " ")}</span>
        </div>
      </div>
      <nav className="col" style={{ gap: 2 }}>
        {items.map((it) => (
          <Link key={it.href} href={it.href} className={pathname === it.href ? "active" : ""}>
            <span>{it.label}</span>
            {it.badge ? <span className="nav-badge">{it.badge}</span> : null}
          </Link>
        ))}
      </nav>
      <div style={{ flex: 1 }} />
      <button className="btn btn-sm" style={{ background: "rgba(255,255,255,0.08)", color: "#fff", borderColor: "transparent" }} onClick={logout}>
        Sign out
      </button>
    </aside>
  );
}
