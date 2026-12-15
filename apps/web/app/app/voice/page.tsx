"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useRef, useState } from "react";

interface VoiceAsset {
  id: string;
  name: string;
  language: string;
  status: string;
  createdAt: string;
  consentRecord?: { confirmedByName: string; confirmedAt: string };
}

// Minimal typings for browser SpeechRecognition (on-device, no audio leaves the browser)
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export default function VoicePage() {
  const { lang } = usePrefs();
  const [language, setLanguage] = useState<"en" | "es">("en");
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const [assets, setAssets] = useState<VoiceAsset[] | null>(null);
  const [statement, setStatement] = useState("");
  const [assetName, setAssetName] = useState("My voice");
  const [consentName, setConsentName] = useState("");
  const [ownership, setOwnership] = useState(false);
  const [sample, setSample] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAssets = useCallback(async () => {
    const res = await fetch("/api/voice-assets");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setAssets(data.assets);
      setStatement(data.statement);
    }
  }, []);

  useEffect(() => {
    loadAssets();
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setSupported(false);
  }, [loadAssets]);

  function startRecording() {
    setError(null);
    setTranscript("");
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError("This browser does not support on-device speech recognition. You can still type in the assistant.");
      return;
    }
    const rec = new Ctor();
    rec.lang = language === "es" ? "es-ES" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript + " ";
      setTranscript(text.trim());
    };
    rec.onerror = () => setError("Speech recognition error. Check microphone permissions.");
    rec.onend = () => setRecording(false);
    recRef.current = rec;
    rec.start();
    setRecording(true);
  }

  function stopRecording() {
    recRef.current?.stop();
    setRecording(false);
  }

  function speak() {
    if (!transcript.trim()) return;
    const w = window as unknown as { speechSynthesis?: SpeechSynthesis };
    if (!w.speechSynthesis) {
      setError("Browser speech synthesis is unavailable.");
      return;
    }
    const u = new SpeechSynthesisUtterance(transcript);
    u.lang = language === "es" ? "es-ES" : "en-US";
    w.speechSynthesis.cancel();
    w.speechSynthesis.speak(u);
  }

  async function sendToAssistant() {
    if (!transcript.trim()) return;
    setBusy(true);
    setError(null);
    const convRes = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const conv = await convRes.json().catch(() => ({}));
    if (!convRes.ok) {
      setBusy(false);
      setError(conv?.error?.message || pageLabel("Could not start conversation", lang));
      return;
    }
    const res = await fetch(`/api/conversations/${conv.conversation.id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: transcript }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || pageLabel("Could not send transcript", lang));
      return;
    }
    setNotice(data.status === "approval_required" ? "Sent — sensitive content paused for approval in Approvals." : "Sent to assistant. Open the Assistant page to see the reply.");
  }

  async function uploadSample(e: React.FormEvent) {
    e.preventDefault();
    if (!sample || !ownership) {
      setError("Attach a sample and confirm it is your own voice.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const fd = new FormData();
    fd.append("audio", sample);
    fd.append("name", assetName);
    fd.append("language", language);
    fd.append("ownershipConfirmed", String(ownership));
    fd.append("consentName", consentName);
    const res = await fetch("/api/voice-assets", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || pageLabel("Upload failed", lang));
      return;
    }
    setNotice(pageLabel("Owner voice asset stored privately (owner-only).", lang));
    setSample(null);
    setConsentName("");
    setOwnership(false);
    loadAssets();
  }

  async function deleteAsset(id: string) {
    if (!confirm(pageLabel("Delete this voice asset and its stored sample?", lang))) return;
    await fetch(`/api/voice-assets/${id}`, { method: "DELETE" });
    loadAssets();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Voice", lang)}</div>
          <h1 className="page-title">{pageLabel("Voice &amp; speech", lang)}</h1>
          <div className="page-sub">{pageLabel("On-device speech input/output in English and Spanish. Recording is always visibly indicated; you can stop at any time.", lang)}</div>
        </div>
        <select className="inline-input" value={language} onChange={(e) => setLanguage(e.target.value as "en" | "es")} style={{ width: 140 }}>
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}

      <div className="card">
        <h3>{pageLabel("Voice input", lang)}</h3>
        {!supported && <p className="small muted">{pageLabel("Speech recognition is not available in this browser; text input remains available everywhere.", lang)}</p>}
        <div className="row">
          <button className={`btn ${recording ? "btn-danger" : "btn-primary"}`} onClick={recording ? stopRecording : startRecording} disabled={!supported}>
            {recording ? pageLabel("Stop recording", lang) : pageLabel("Start voice input", lang)}
          </button>
          {recording && <span className="badge badge-danger">{pageLabel("● recording", lang)}</span>}
          <button className="btn" onClick={speak} disabled={!transcript.trim()}>{pageLabel("Speak transcript", lang)}</button>
          <button className="btn" onClick={sendToAssistant} disabled={!transcript.trim() || busy}>{pageLabel("Send to assistant", lang)}</button>
        </div>
        <textarea className="mt-2" placeholder={pageLabel("Transcript appears here…", lang)} value={transcript} onChange={(e) => setTranscript(e.target.value)} />
        <p className="tiny muted">{pageLabel("Browser speech recognition runs on-device in supported browsers; no audio is uploaded by this page.", lang)}</p>
      </div>

      <div className="card">
        <h3>{pageLabel("Owner voice assets", lang)}</h3>
        <p className="small muted">
          {pageLabel("Cloning is limited to the owner&apos;s own voice. Samples are stored privately (owner-only bucket) with an explicit consent record and can be deleted at any time.", lang)}{" "}</p>
        {assets && assets.length > 0 ? (
          <table>
            <thead><tr><th>{pageLabel("Asset", lang)}</th><th>{pageLabel("Language", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Consent", lang)}</th><th></th></tr></thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td><span className="badge">{a.language}</span></td>
                  <td><span className="badge badge-ok">{uiLabel(a.status, lang)}</span></td>
                  <td className="tiny">{a.consentRecord ? `${a.consentRecord.confirmedByName} · ${new Date(a.consentRecord.confirmedAt).toLocaleDateString()}` : "—"}</td>
                  <td className="right"><button className="btn btn-sm btn-danger" onClick={() => deleteAsset(a.id)}>{pageLabel("Delete", lang)}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">{pageLabel("No voice assets yet.", lang)}</p>
        )}

        <form onSubmit={uploadSample} className="mt-2">
          <div className="row">
            <div className="field grow"><label htmlFor="v-name">{pageLabel("Asset name", lang)}</label><input id="v-name" value={assetName} onChange={(e) => setAssetName(e.target.value)} required /></div>
            <div className="field grow"><label htmlFor="v-consent">{pageLabel("Your full name (consent)", lang)}</label><input id="v-consent" value={consentName} onChange={(e) => setConsentName(e.target.value)} required /></div>
          </div>
          <div className="field">
            <label htmlFor="v-file">{pageLabel("Audio sample (audio/*)", lang)}</label>
            <input id="v-file" type="file" accept="audio/*" onChange={(e) => setSample(e.target.files?.[0] || null)} />
          </div>
          <label className="small" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
            <input type="checkbox" checked={ownership} onChange={(e) => setOwnership(e.target.checked)} style={{ width: "auto", marginTop: 4 }} />
            <span>{statement || pageLabel("I confirm this sample is my own voice and I consent to private owner-only storage.", lang)}</span>
          </label>
          <button className="btn btn-primary mt-2" disabled={busy || !ownership || !sample}>{pageLabel("Upload owner voice sample", lang)}</button>
        </form>
      </div>
    </div>
  );
}
