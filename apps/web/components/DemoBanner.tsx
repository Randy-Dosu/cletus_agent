"use client";
import { useEffect, useState } from "react";

/**
 * Demo-mode strip. Shown only when the app runs on the local JSON store with the offline model.
 * It sits above the shell so the sidebar stays a clean 240px column beneath it.
 */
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
    <div className="banner banner-warn" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0, padding: "6px 16px", textAlign: "center", fontSize: 13 }} role="note">
      <strong>Demo mode</strong> — local data store, offline model. No data leaves this process.
    </div>
  );
}
