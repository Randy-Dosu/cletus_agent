"use client";
import "./voice.css";
import { Mic, Send, Volume2 } from "lucide-react";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useEffect, useRef, useState } from "react";

// Minimal typings for browser SpeechRecognition (processing depends on the browser).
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
  const { lang, t } = usePrefs();
  const [language, setLanguage] = useState<"en" | "es">(lang);
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setSupported(false);
  }, []);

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

  return (
    <div className="page voice-page">
      <div className="page-head voice-page-head">
        <div>
          <div className="phase">{pageLabel("Voice", lang)}</div>
          <h1 className="page-title">{pageLabel("Voice &amp; speech", lang)}</h1>
          <p className="page-sub">{t("voice.subtitle")}</p>
        </div>
        <div className="voice-language">
          <label htmlFor="voice-language">{pageLabel("Language", lang)}</label>
          <select id="voice-language" value={language} onChange={(e) => setLanguage(e.target.value as "en" | "es")}>
            <option value="en">English</option>
            <option value="es">Español</option>
          </select>
        </div>
      </div>

      {error && <div className="banner banner-danger voice-feedback" role="alert">{error}</div>}
      {notice && <div className="banner banner-ok voice-feedback" role="status">{notice}</div>}

      <div className="voice-layout">
        <section className="card voice-panel" aria-labelledby="voice-input-title">
          <div className="voice-panel-head">
            <span className="voice-panel-icon" aria-hidden="true"><Mic /></span>
            <h2 id="voice-input-title">{pageLabel("Voice input", lang)}</h2>
          </div>
          {!supported && <p className="small muted">{t("voice.unsupported")}</p>}
          <div className="voice-recorder">
            <button type="button" className={`btn ${recording ? "btn-danger" : "btn-primary"}`} onClick={recording ? stopRecording : startRecording} disabled={!supported}>
              <Mic aria-hidden="true" />{recording ? pageLabel("Stop recording", lang) : pageLabel("Start voice input", lang)}
            </button>
            {recording && <span className="badge badge-danger voice-recording" role="status"><span aria-hidden="true" className="voice-live-dot" />{t("voice.recording")}</span>}
          </div>
          <div className="field voice-transcript">
            <label htmlFor="voice-transcript">{t("voice.transcript")}</label>
            <textarea id="voice-transcript" placeholder={pageLabel("Transcript appears here…", lang)} value={transcript} onChange={(e) => setTranscript(e.target.value)} />
          </div>
          <div className="voice-actions">
            <button type="button" className="btn" onClick={speak} disabled={!transcript.trim()}><Volume2 aria-hidden="true" />{pageLabel("Speak transcript", lang)}</button>
            <button type="button" className="btn btn-primary" onClick={sendToAssistant} disabled={!transcript.trim() || busy}><Send aria-hidden="true" />{pageLabel("Send to assistant", lang)}</button>
          </div>
          <p className="voice-note">{t("voice.browserNote")}</p>
        </section>


      </div>
    </div>
  );
}
