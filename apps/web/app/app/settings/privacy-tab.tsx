"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, Download, Lock, Trash2, X } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { fmtDate } from "@/lib/format";

interface ProviderOption {
  id: string;
  label: string;
  models: string[];
  offline: boolean;
}

interface Me {
  user: { id: string; email: string; role: string; deletionScheduledAt?: string | null; mfaEnabled: boolean };
  workspace: { id: string; name: string; settings: { monthlyBudgetUsd: number; defaultProvider?: string | null; defaultModel?: string | null; retentionDays?: Record<string, number> } } | null;
}

export function PrivacyTab() {
  const { t, lang } = usePrefs();
  const [me, setMe] = useState<Me | null>(null);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    const [meRes, wsRes] = await Promise.all([fetch("/api/me"), fetch("/api/workspace")]);
    const meData = await meRes.json().catch(() => ({}));
    const wsData = await wsRes.json().catch(() => ({}));
    if (meRes.ok && meData.user) setMe(meData);
    if (wsRes.ok) setProviders(wsData.providers || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function chooseProvider(p: ProviderOption, model: string | null) {
    setChoosing(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/workspace", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ defaultProvider: p.id, defaultModel: model }),
    });
    const data = await res.json().catch(() => ({}));
    setChoosing(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not change the provider");
      return;
    }
    setMsg(lang === "es" ? `Proveedor permitido: ${p.label}${model ? ` · ${model}` : ""}` : `Allowed provider: ${p.label}${model ? ` · ${model}` : ""}`);
    setPickerOpen(false);
    load();
  }

  async function clearProvider() {
    setChoosing(true);
    const res = await fetch("/api/workspace", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ defaultProvider: null, defaultModel: null }) });
    setChoosing(false);
    if (res.ok) {
      setMsg(lang === "es" ? "Se usará el proveedor predeterminado del propietario." : "The owner's default provider will be used.");
      setPickerOpen(false);
      load();
    }
  }

  async function exportData() {
    setExporting(true);
    setError(null);
    try {
      const res = await fetch("/api/account/export");
      if (!res.ok) throw new Error("export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cletus-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg(lang === "es" ? "Exportación descargada." : "Export downloaded.");
    } catch {
      setError(lang === "es" ? "No se pudo exportar. Inténtalo de nuevo." : "Could not export. Try again.");
    } finally {
      setExporting(false);
    }
  }

  async function scheduleDeletion(e: React.FormEvent) {
    e.preventDefault();
    setDeleteBusy(true);
    setError(null);
    const res = await fetch("/api/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmEmail: deleteEmail }),
    });
    const data = await res.json().catch(() => ({}));
    setDeleteBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not schedule deletion");
      return;
    }
    setDeleteOpen(false);
    setDeleteEmail("");
    load();
  }

  async function cancelDeletion() {
    setDeleteBusy(true);
    const res = await fetch("/api/account", { method: "DELETE" });
    setDeleteBusy(false);
    if (res.ok) {
      setMsg(lang === "es" ? "Eliminación cancelada." : "Deletion cancelled.");
      load();
    }
  }

  if (!me) return <p className="muted">{t("common.loading")}</p>;

  const isOwner = me.user.role === "owner";
  const allowed = providers;
  const currentProvider = me.workspace?.settings.defaultProvider
    ? allowed.find((p) => p.id === me.workspace?.settings.defaultProvider)
    : null;
  const currentModel = me.workspace?.settings.defaultModel || null;
  const currentLabel = currentProvider ? `${currentProvider.label}${currentModel ? ` · ${currentModel}` : ""}` : (lang === "es" ? "Predeterminado del propietario" : "Owner default");
  const scheduledAt = me.user.deletionScheduledAt;

  return (
    <div className="col" style={{ gap: 16 }}>
      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}

      <section className="card">
        <div className="setting-row" style={{ paddingTop: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{t("settings.privateTitle")}</span>
            <span className="setting-sub">{t("settings.privateSub")}</span>
          </div>
          <div className="setting-control">
            <span className="status status-ok"><Check aria-hidden="true" /> {t("settings.privateOn")}</span>
          </div>
        </div>
        <div className="setting-row" style={{ paddingBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{t("settings.secretsTitle")}</span>
            <span className="setting-sub">{t("settings.secretsSub")}</span>
          </div>
          <div className="setting-control">
            <span className="status status-muted"><Lock aria-hidden="true" /> {t("settings.locked")}</span>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="setting-row" style={{ borderBottom: 0, paddingBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{t("settings.providerTitle")}</span>
            <span className="setting-sub">{t("settings.providerSub")}</span>
            <span className="setting-value">{currentLabel}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)} disabled={!isOwner && allowed.length === 0}>
              {t("common.change")}
            </button>
          </div>
        </div>
        {!isOwner && (
          <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
            {lang === "es" ? "Solo el propietario puede cambiar el proveedor permitido." : "Only the owner can change the allowed provider."}
          </p>
        )}
      </section>

      <section className="card">
        <div className="setting-row" style={{ borderBottom: 0, paddingBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{t("settings.exportTitle")}</span>
            <span className="setting-sub">{t("settings.exportSub")}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn btn-sm" onClick={exportData} disabled={exporting}>
              <Download width={14} height={14} aria-hidden="true" /> {exporting ? t("common.working") : t("common.export")}
            </button>
          </div>
        </div>
      </section>

      <section className="card setting-danger-card">
        <div className="setting-row" style={{ borderBottom: 0, paddingBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{t("settings.deleteTitle")}</span>
            <span className="setting-sub">{t("settings.deleteSub")}</span>
            {scheduledAt && (
              <span className="setting-value danger-text">
                {t("settings.deleteScheduled", { date: fmtDate(scheduledAt, lang, { day: "numeric", month: "long", year: "numeric" }) })}
              </span>
            )}
          </div>
          <div className="setting-control">
            {scheduledAt ? (
              <button type="button" className="btn btn-sm" onClick={cancelDeletion} disabled={deleteBusy}>
                {lang === "es" ? "Cancelar eliminación" : "Cancel deletion"}
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 width={14} height={14} aria-hidden="true" /> {t("settings.deleteBtn")}
              </button>
            )}
          </div>
        </div>
      </section>

      <p className="tiny muted" style={{ marginBottom: 0 }}>
        {lang === "es"
          ? "Los ajustes de esta página son controles de privacidad. Tu contenido privado siempre se pregunta antes de salir."
          : "The controls on this page are privacy controls. Your private content is always confirmed before it leaves."}
      </p>

      {pickerOpen && (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setPickerOpen(false); }}>
          <div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="provider-pick-title">
            <div className="row between" style={{ marginBottom: 8 }}>
              <h2 id="provider-pick-title" style={{ margin: 0 }}>{t("settings.providerTitle")}</h2>
              <button type="button" className="icon-btn" onClick={() => setPickerOpen(false)} aria-label={t("common.close")}><X aria-hidden="true" /></button>
            </div>
            <p className="muted small">
              {lang === "es"
                ? "Elige entre los proveedores que el propietario ya ha permitido. Las claves nunca se muestran aquí."
                : "Choose from providers the owner has already allowed. Keys are never shown here."}
            </p>
            <div className="col" style={{ gap: 8 }}>
              {allowed.map((p) => (
                <div key={p.id} className="card card-tight" style={{ padding: 12 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <div>
                      <strong>{p.label}</strong>
                      {p.offline && <span className="badge" style={{ marginLeft: 8 }}>{lang === "es" ? "Sin conexión" : "Offline"}</span>}
                      <div className="tiny muted">{p.id}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={choosing || (currentProvider?.id === p.id && !currentModel)}
                      onClick={() => chooseProvider(p, p.models.length > 1 ? p.models[0] : null)}
                    >
                      {currentProvider?.id === p.id && !currentModel ? (lang === "es" ? "En uso" : "In use") : (lang === "es" ? "Usar" : "Use")}
                    </button>
                  </div>
                  {p.models.length > 1 && (
                    <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                      {p.models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`pill${currentProvider?.id === p.id && currentModel === m ? " active" : ""}`}
                          disabled={choosing}
                          onClick={() => chooseProvider(p, m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {allowed.length === 0 && (
                <p className="muted small">{lang === "es" ? "No hay proveedores permitidos configurados." : "No allowed providers are configured."}</p>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setPickerOpen(false)} disabled={choosing}>{t("common.cancel")}</button>
              <button type="button" className="btn" onClick={clearProvider} disabled={choosing || !me.workspace?.settings.defaultProvider}>
                {lang === "es" ? "Restablecer al predeterminado" : "Reset to owner default"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteOpen && (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !deleteBusy) setDeleteOpen(false); }}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title">
            <h2 id="delete-account-title">{t("settings.deleteDialogTitle")}</h2>
            <p className="muted small">{t("settings.deleteDialogBody")}</p>
            <form onSubmit={scheduleDeletion}>
              <div className="field">
                <label htmlFor="del-email">{t("settings.deleteConfirmLabel")}</label>
                <input id="del-email" type="email" autoComplete="off" placeholder={me.user.email} value={deleteEmail} onChange={(e) => setDeleteEmail(e.target.value)} required />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>{t("common.cancel")}</button>
                <button type="submit" className="btn btn-danger" disabled={deleteBusy || deleteEmail.trim().toLowerCase() !== me.user.email.toLowerCase()}>
                  {deleteBusy ? t("common.working") : t("settings.deleteConfirm")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
