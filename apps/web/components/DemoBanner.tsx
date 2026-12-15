"use client";
import { useEffect, useState } from "react";

export function DemoBanner() {
  const [demo, setDemo] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setDemo(Boolean(d?.mode === "demo")))
      .catch(() => setDemo(null));
  }, []);
  if (!demo) return null;
  return (
    <div className="banner banner-warn" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0 }}>
      <strong>Demo mode</strong> — local JSON data store, offline deterministic model. No data leaves this process.
      Configure Supabase + provider keys to enable cloud mode.
    </div>
  );
}
