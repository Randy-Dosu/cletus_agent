"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Push-to-talk dictation (design spec pp.17-19). Uses the browser's speech recognition
 * service (which may be remote, depending on browser settings):
 *  - the mic never sends a message on its own: text lands in the review box, the user sends it
 *  - first use in a session asks for consent (session grant, up to 30 minutes)
 *  - recording stops after 60 s of silence or 5 minutes total
 *  - states: idle → consent → recording → processing → review | blocked | nothing_heard
 */
export type MicState = "idle" | "consent" | "recording" | "processing" | "review" | "blocked" | "nothing_heard" | "unsupported";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> & { length: number } }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

const SESSION_MS = 30 * 60_000;
const SILENCE_MS = 60_000;
const MAX_RECORD_MS = 5 * 60_000;

function storageKey() { return "cletus.micSessionUntil"; }

export function useDictation(opts: { lang: "en" | "es"; onTranscript: (text: string) => void; announce?: (msg: string) => void }) {
  const { lang, onTranscript, announce } = opts;
  const [state, setState] = useState<MicState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [liveText, setLiveText] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [whyOpen, setWhyOpen] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  // SpeechRecognition callbacks are registered before React rerenders. Keep the latest
  // transcript in a ref so onend never reads the empty value captured at start.
  const transcriptRef = useRef("");
  const startedAt = useRef(0);
  const lastResultAt = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setState("unsupported");
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      const rec = recRef.current;
      recRef.current = null;
      rec?.abort?.();
    };
  }, []);

  const hasSessionGrant = useCallback(() => {
    try {
      const until = Number(sessionStorage.getItem(storageKey()) || "0");
      return until > Date.now();
    } catch {
      return false;
    }
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const finish = useCallback((rec: SpeechRecognitionLike) => {
    // Cancel/abort and late events from an older recording must not change the UI.
    if (recRef.current !== rec) return;
    stopTimer();
    recRef.current = null;
    const text = transcriptRef.current.trim();
    if (text) {
      setReviewText(text);
      setState("review");
      announce?.("Dictation ready. Review the text, then press Send.");
    } else {
      setReviewText("");
      setState("nothing_heard");
      announce?.("We did not hear anything.");
    }
  }, [announce, stopTimer]);

  const startRecording = useCallback(() => {
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setState("unsupported");
      return;
    }
    const rec = new Ctor();
    rec.lang = lang === "es" ? "es-ES" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    transcriptRef.current = "";
    setErrorCode(null);
    lastResultAt.current = Date.now();
    rec.onresult = (e) => {
      if (recRef.current !== rec) return;
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += `${e.results[i][0]?.transcript || ""} `;
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean) {
        transcriptRef.current = clean;
        lastResultAt.current = Date.now();
        setLiveText(clean);
      }
    };
    rec.onerror = (e) => {
      if (recRef.current !== rec) return;
      if (e?.error === "no-speech") {
        finish(rec);
      } else {
        stopTimer();
        recRef.current = null; // onend follows onerror; keep this error visible.
        setErrorCode(e?.error || "unknown");
        setState("blocked");
        announce?.("Speech recognition failed. Check your microphone and browser settings.");
      }
    };
    rec.onend = () => finish(rec);
    recRef.current = rec;
    startedAt.current = Date.now();
    setElapsed(0);
    setLiveText("");
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setErrorCode("not-allowed");
      setState("blocked");
      return;
    }
    if (recRef.current !== rec) return; // Some browsers fail synchronously from start().
    setState("recording");
    announce?.("Recording. Press Stop when you are done.");
    timerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt.current) / 1000);
      setElapsed(secs);
      if (secs * 1000 >= MAX_RECORD_MS) {
        recRef.current?.stop();
        return;
      }
      if (Date.now() - lastResultAt.current >= SILENCE_MS) {
        recRef.current?.stop();
      }
    }, 500);
  }, [announce, finish, lang, stopTimer]);

  /** Idle mic click (or Ctrl/Cmd+Shift+M). Asks for consent once per 30-minute session. */
  const press = useCallback(() => {
    if (state === "unsupported") return;
    if (state === "recording") {
      // Stop → processing → review happens in onend.
      setState("processing");
      recRef.current?.stop();
      return;
    }
    if (state === "review" || state === "blocked" || state === "nothing_heard" || state === "idle") {
      if (hasSessionGrant()) {
        startRecording();
      } else {
        setWhyOpen(false);
        setState("consent");
      }
    }
  }, [hasSessionGrant, startRecording, state]);

  const allow = useCallback(() => {
    try {
      sessionStorage.setItem(storageKey(), String(Date.now() + SESSION_MS));
    } catch {
      /* ignore */
    }
    startRecording();
  }, [startRecording]);

  const notNow = useCallback(() => setState("idle"), []);

  const stop = useCallback(() => {
    if (!recRef.current) return;
    setState("processing");
    recRef.current.stop();
  }, []);

  const cancel = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    try {
      rec?.abort?.();
    } catch {
      /* ignore */
    }
    stopTimer();
    transcriptRef.current = "";
    setLiveText("");
    setReviewText("");
    setErrorCode(null);
    setState("idle");
  }, [stopTimer]);

  const sendReview = useCallback(() => {
    const text = reviewText.trim();
    if (!text) return;
    onTranscript(text);
    setReviewText("");
    setLiveText("");
    setState("idle");
  }, [onTranscript, reviewText]);

  const recordAgain = useCallback(() => {
    setReviewText("");
    setLiveText("");
    startRecording();
  }, [startRecording]);

  const discard = useCallback(() => {
    setReviewText("");
    setLiveText("");
    setState("idle");
  }, []);

  const dismiss = useCallback(() => setState("idle"), []);

  return {
    state,
    errorCode,
    elapsed,
    liveText,
    reviewText,
    setReviewText,
    whyOpen,
    setWhyOpen,
    press,
    allow,
    notNow,
    stop,
    cancel,
    sendReview,
    recordAgain,
    discard,
    dismiss,
  };
}
