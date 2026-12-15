"use client";
import { useEffect, useState } from "react";
import { pageLabel } from "@/lib/page-labels";
import type { Lang } from "@/lib/i18n";

/**
 * Demo-mode strip. Shown only when the app runs on the local JSON store with the offline model.
 * It sits above the shell so the sidebar stays a clean 240px column beneath it.
 */
export function DemoBanner() {
  const [demo, setDemo] = useState<boolean | null>(null);
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    const update = () => setLang(document.documentElement.lang === "es" ? "es" : "en");
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setDemo(Boolean(d?.mode === "demo")))
      .catch(() => setDemo(null));
  }, []);
  if (!demo) return null;
  return (
    <div className="banner banner-warn" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0, padding: "6px 16px", textAlign: "center", fontSize: 13 }} role="note">
      <strong>{pageLabel("Demo mode", lang)}</strong> {pageLabel("— local data store, offline model. No data leaves this process.", lang)}
    </div>
  );
}
