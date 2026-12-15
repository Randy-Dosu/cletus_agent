"use client";
import { uiLabel } from "@/lib/ui-labels";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePrefs } from "@/components/Prefs";
import { Toggle } from "./notifications-tab";

interface VoiceAsset {
  id: string;
  name: string;
  language: string;
  status: string;
  createdAt: string;
}

export function VoiceTab() {
  const { t, lang, readAloud, setReadAloud, spokenLang, setSpokenLang, speechSupported } = usePrefs();
  const [voices, setVoices] = useState<Array<{ name: string; lang: string }>>([]);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [assets, setAssets] = useState<VoiceAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cletus.voiceName");
      if (saved) setSelectedVoice(saved);
    } catch {
      /* ignore */
    }
    const loadVoices = () => {
      if (typeof window === "undefined" || !window.speechSynthesis) return;
      const v = window.speechSynthesis.getVoices().map((x) => ({ name: x.name, lang: x.lang }));
      if (v.length) setVoices(v);
    };
    loadVoices();
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const loadAssets = useCallback(async () => {
    const res = await fetch("/api/voice-assets");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setAssets(data.assets || []);
  }, []);
  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  function testReader() {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const code = spokenLang === "auto" ? lang : spokenLang;
    const u = new SpeechSynthesisUtterance(code === "es" ? "Hola. Así suena tu asistente Cletus." : "Hello. This is how your Cletus assistant sounds.");
    u.lang = code === "es" ? "es-ES" : "en-US";
    const v = window.speechSynthesis.getVoices().find((x) => x.name === selectedVoice);
    if (v) u.voice = v;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  function saveVoice(name: string) {
    setSelectedVoice(name);
    try {
      window.localStorage.setItem("cletus.voiceName", name);
    } catch {
      /* ignore */
    }
  }

  async function deleteAsset(id: string) {
    const res = await fetch(`/api/voice-assets/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d?.error?.message || "Could not delete the recording");
      return;
    }
    loadAssets();
  }

  const code = spokenLang === "auto" ? lang : spokenLang;
  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(code === "es" ? "es" : "en"));

  return (
    <div className="col" style={{ gap: 16 }}>
      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      <section className="card">
        <h3>{t("settings.voiceLangTitle")}</h3>
        <p className="muted small">{t("settings.voiceLangSub")}</p>
        <div className="pill-row" role="radiogroup" aria-label={t("settings.voiceLangTitle")}>
          {([["auto", t("settings.voiceAuto")], ["en", "English"], ["es", "Español"]] as const).map(([val, label]) => (
            <button key={val} type="button" role="radio" aria-checked={spokenLang === val} className={`pill${spokenLang === val ? " active" : ""}`} onClick={() => setSpokenLang(val)}>
              {label}
            </button>
          ))}
        </div>
        <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
          {speechSupported === false
            ? t("chat.micUnsupported")
            : lang === "es" ? "El dictado y la lectura en voz alta usan este idioma. Se guarda en este navegador." : "Dictation and read-aloud use this language. Saved in this browser."}
        </p>
      </section>

      <section className="card">
        <h3>{t("settings.voiceReadTitle")}</h3>
        <p className="muted small">{t("settings.voiceReadSub")}</p>
        <div className="setting-row">
          <div className="setting-main">
            <span className="setting-title">{t("settings.voiceReadTitle")}</span>
            <span className="setting-sub">{lang === "es" ? "Usa la voz de tu dispositivo" : "Uses your device's voice"}</span>
          </div>
          <div className="setting-control">
            <Toggle checked={readAloud} onChange={setReadAloud} label={t("settings.voiceReadTitle")} />
          </div>
        </div>
        {readAloud && (
          <>
            <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
              <label htmlFor="voice-pick" className="small">{lang === "es" ? "Voz" : "Voice"}</label>
              <select id="voice-pick" value={selectedVoice} onChange={(e) => saveVoice(e.target.value)} style={{ maxWidth: 280 }}>
                <option value="">{lang === "es" ? "Predeterminada del dispositivo" : "Device default"}</option>
                {(langVoices.length ? langVoices : voices).map((v) => (
                  <option key={`${v.name}-${v.lang}`} value={v.name}>{v.name} ({v.lang})</option>
                ))}
              </select>
              <button type="button" className="btn btn-sm" onClick={testReader}>{t("settings.playSample")}</button>
            </div>
            <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
              {lang === "es"
                ? "No siempre hay voces de alta calidad en el sintetizador del dispositivo. Si suena robótico, puedes leer en pantalla o cambiar de voz."
                : "High-quality voices are not always available from the device's speech engine. If a message sounds robotic, read it on screen or pick a different voice."}
            </p>
          </>
        )}
      </section>

      <section className="card">
        <h3>{t("settings.voiceProviderTitle")}</h3>
        <p className="muted small">{t("settings.voiceProviderSub")}</p>
        <div className="setting-row" style={{ borderBottom: 0 }}>
          <div className="setting-main">
            <span className="setting-title">{lang === "es" ? "Dictado" : "Dictation"}</span>
            <span className="setting-sub">{lang === "es" ? "Servicio de voz de tu navegador. El audio no se envía a Cletus." : "Your browser's speech service. Audio is not sent to Cletus."}</span>
          </div>
          <div className="setting-control">
            <span className={`status ${speechSupported ? "status-ok" : "status-muted"}`}>
              {speechSupported ? (lang === "es" ? "Disponible" : "Available") : lang === "es" ? "No disponible" : "Not available"}
            </span>
          </div>
        </div>
        <p className="tiny muted" style={{ marginBottom: 0 }}>
          {lang === "es"
            ? "Cletus no guarda audio sin procesar. Las grabaciones guardadas solo existen si las subes como muestra de voz del propietario."
            : "Cletus does not store raw audio. Saved recordings exist only when you upload an owner voice sample."}
        </p>
        <p className="tiny" style={{ marginTop: 6, marginBottom: 0 }}>
          <Link href="/app/voice">{lang === "es" ? "Abrir la página de voz (muestra de voz del propietario)" : "Open the Voice page (owner voice sample)"}</Link>
        </p>
      </section>

      <section className="card">
        <h3>{t("settings.voiceRecordingsTitle")}</h3>
        <p className="muted small">{t("settings.voiceRecordingsSub")}</p>
        {!assets ? (
          <p className="muted small" style={{ marginBottom: 0 }}>{t("common.loading")}</p>
        ) : assets.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0 }}>{lang === "es" ? "No hay grabaciones guardadas." : "No saved recordings."}</p>
        ) : (
          <div>
            {assets.map((a) => (
              <div key={a.id} className="task-row">
                <span className="task-text">{a.name}</span>
                <span className="task-due">{a.language} · {new Date(a.createdAt).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB")}</span>
                <span className={`status ${a.status === "active" ? "status-ok" : "status-muted"}`}>{uiLabel(a.status, lang)}</span>
                <button type="button" className="btn-link danger-link" onClick={() => deleteAsset(a.id)}>{t("common.delete")}</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
