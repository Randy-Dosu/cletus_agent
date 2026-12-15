"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Push-to-talk dictation (design spec pp.17-19). Uses the browser's on-device speech recognition:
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
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const startedAt = useRef(0);
  const lastResultAt = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gotAnyText = useRef(false);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setState("unsupported");
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recRef.current?.abort?.();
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

  const finish = useCallback(() => {
    stopTimer();
    recRef.current = null;
    if (gotAnyText.current && liveText.trim()) {
      setReviewText(liveText.trim());
      setState("review");
      announce?.("Dictation ready. Review the text, then press Send.");
    } else {
      setReviewText("");
      setState("nothing_heard");
      announce?.("We did not hear anything.");
    }
  }, [announce, liveText, stopTimer]);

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
    gotAnyText.current = false;
    lastResultAt.current = Date.now();
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript + " ";
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean) {
        gotAnyText.current = true;
        lastResultAt.current = Date.now();
      }
      setLiveText(clean);
    };
    rec.onerror = (e) => {
      stopTimer();
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        recRef.current = null;
        setState("blocked");
        announce?.("Microphone blocked.");
      } else if (e?.error === "no-speech") {
        finish();
      } else {
        finish();
      }
    };
    rec.onend = () => {
      finish();
    };
    recRef.current = rec;
    startedAt.current = Date.now();
    setElapsed(0);
    setLiveText("");
    try {
      rec.start();
    } catch {
      setState("blocked");
      return;
    }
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
    if (!recRef.current) {
      finish();
      return;
    }
    setState("processing");
    recRef.current.stop();
  }, [finish]);

  const cancel = useCallback(() => {
    gotAnyText.current = false;
    try {
      recRef.current?.abort?.();
    } catch {
      /* ignore */
    }
    stopTimer();
    recRef.current = null;
    setLiveText("");
    setReviewText("");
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
