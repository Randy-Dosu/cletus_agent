"use client";
import { useCallback, useEffect, useState } from "react";
import { usePrefs } from "@/components/Prefs";

interface Me {
  user: { role: string };
  workspace: { id: string; name: string; settings: { monthlyBudgetUsd: number; emergencyStop?: boolean } } | null;
}

export function BudgetTab({ isOwner }: { isOwner: boolean }) {
  const { t, lang } = usePrefs();
  const [me, setMe] = useState<Me | null>(null);
  const [spent, setSpent] = useState<number | null>(null);
  const [budget, setBudget] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/me");
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.user) {
      setMe(data);
      setBudget(String(data.workspace?.settings.monthlyBudgetUsd ?? 10));
    }
    const ops = await fetch("/api/admin/ops");
    if (ops.ok) {
      const d = await ops.json().catch(() => ({}));
      if (typeof d?.snapshot?.spend?.spentUsd === "number") setSpent(d.snapshot.spend.spentUsd);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/workspace", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ monthlyBudgetUsd: Number(budget) }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Update failed");
      return;
    }
    setMsg(t("settings.saved"));
    load();
  }

  if (!me) return <p className="muted">{t("common.loading")}</p>;
  const ceiling = me.workspace?.settings.monthlyBudgetUsd ?? 10;
  const pct = ceiling > 0 && spent !== null ? Math.min(100, Math.round((spent / ceiling) * 100)) : null;
  const meterClass = pct === null ? "meter" : pct >= 100 ? "meter meter-danger" : pct >= 70 ? "meter meter-warn" : "meter";

  return (
    <div className="col" style={{ gap: 16 }}>
      <section className="card">
        <h3>{t("settings.tabBudget")}</h3>
        <p className="muted small">{t("settings.budgetSub")}</p>
        {pct !== null && (
          <>
            <div className="row between" style={{ marginBottom: 6 }}>
              <span className="small">{t("settings.budgetUsed", { pct })}</span>
              <span className="small muted">${(spent ?? 0).toFixed(2)} / ${ceiling.toFixed(2)}</span>
            </div>
            <div className={meterClass} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("settings.budgetUsed", { pct })}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>
              {lang === "es" ? "Aviso al 70 %. Las respuestas se pausan al 100 % y las tareas y recordatorios siguen funcionando." : "Warning at 70%. Replies pause at 100%, and tasks and reminders keep working."}
            </p>
          </>
        )}
      </section>

      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}

      <section className="card">
        {isOwner ? (
          <form onSubmit={save} className="row" style={{ alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
            <div className="field" style={{ width: 200, marginBottom: 0 }}>
              <label htmlFor="budget">{t("settings.budgetCeiling")}</label>
              <input id="budget" type="number" min={0} step={1} value={budget} onChange={(e) => setBudget(e.target.value)} />
            </div>
            <button className="btn btn-primary" disabled={busy}>{busy ? t("common.working") : t("settings.budgetSave")}</button>
          </form>
        ) : (
          <p className="tiny muted" style={{ margin: 0 }}>{t("settings.budgetOwnerOnly")}</p>
        )}
      </section>
      <p className="tiny muted" style={{ marginBottom: 0 }}>
        {lang === "es" ? "El uso se calcula por mes natural en tu zona horaria del espacio de trabajo." : "Usage is counted by calendar month in the workspace time zone."}
      </p>
    </div>
  );
}
