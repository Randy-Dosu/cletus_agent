"use client";

/**
 * Alert sounds and vibration (design spec p.28-29).
 * - Sounds are synthesised with WebAudio (original tones, no assets), each under 2 seconds.
 * - Only one sound plays every 30 seconds; extra alerts merge into "N things need you".
 * - When the Cletus window is focused, there is no sound or vibration — the banner is enough.
 * - Quiet hours silence sound and vibration unless the user lets urgent alerts break through.
 * - Vibration works only where the browser supports navigator.vibrate().
 */
export type AlertEvent = "approval_needed" | "reminder_due" | "task_attention" | "task_finished" | "budget_threshold";

type Pattern = Array<{ freq: number; start: number; dur: number }>;

const PATTERNS: Record<AlertEvent, Pattern> = {
  // Two-note chime
  approval_needed: [
    { freq: 880, start: 0, dur: 0.16 },
    { freq: 1174.66, start: 0.2, dur: 0.28 },
  ],
  // Three-note chime
  reminder_due: [
    { freq: 783.99, start: 0, dur: 0.14 },
    { freq: 987.77, start: 0.18, dur: 0.14 },
    { freq: 1174.66, start: 0.36, dur: 0.3 },
  ],
  // Low single tone
  task_attention: [{ freq: 440, start: 0, dur: 0.5 }],
  // Soft single chime
  task_finished: [{ freq: 659.25, start: 0, dur: 0.4 }],
  budget_threshold: [],
};

const VIBRATION: Record<AlertEvent, number[]> = {
  approval_needed: [90, 60, 90],
  reminder_due: [80, 50, 80, 50, 80],
  task_attention: [240],
  task_finished: [],
  budget_threshold: [],
};

let audioCtx: AudioContext | null = null;
let lastSoundAt = 0;

function ctx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext || w.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  return audioCtx;
}

/** Play the sound for an event. Returns false when skipped (too soon, no AudioContext, or focused window rule). */
export function playAlertSound(event: AlertEvent, volume = 0.6): boolean {
  const pattern = PATTERNS[event];
  if (!pattern || pattern.length === 0) return false;
  const ac = ctx();
  if (!ac) return false;
  const now = Date.now();
  if (now - lastSoundAt < 30_000) return false;
  lastSoundAt = now;
  void ac.resume?.();
  const t0 = ac.currentTime + 0.02;
  const gain = ac.createGain();
  // Triangle waves keep the chimes soft; peak stays modest and total length < 2s.
  gain.gain.value = Math.max(0, Math.min(1, volume)) * 0.22;
  gain.connect(ac.destination);
  for (const note of pattern) {
    const osc = ac.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = note.freq;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t0 + note.start);
    env.gain.exponentialRampToValueAtTime(1, t0 + note.start + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.start + note.dur);
    osc.connect(env);
    env.connect(gain);
    osc.start(t0 + note.start);
    osc.stop(t0 + note.start + note.dur + 0.02);
  }
  return true;
}

/** Play a sample regardless of the 30-second throttle (used by Settings → "Play sample"). */
export function playSample(event: AlertEvent, volume = 0.6): void {
  lastSoundAt = 0;
  playAlertSound(event, volume);
}

export function vibrateFor(event: AlertEvent): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return false;
  const pattern = VIBRATION[event];
  if (!pattern || pattern.length === 0) return false;
  return navigator.vibrate(pattern);
}

export function isWindowFocused(): boolean {
  if (typeof document === "undefined") return false;
  return document.visibilityState === "visible" && document.hasFocus();
}

/** True when "now" (local time) falls in the quiet-hours window; supports overnight ranges like 22:00–07:00. */
export function inQuietHours(start: string | null, end: string | null, now = new Date()): boolean {
  if (!start || !end) return false;
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = toMin(start);
  const e = toMin(end);
  if (s === e) return false;
  return s < e ? cur >= s && cur < e : cur >= s || cur < e;
}

export interface AlertPrefsShape {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  volume: number;
  urgentBreaksQuietHours: boolean;
  events: Record<string, { sound: boolean; vibration: boolean; banner: boolean }>;
}

export function shouldPlaySound(event: AlertEvent, prefs: AlertPrefsShape | undefined, opts: { quietStart: string | null; quietEnd: string | null; urgent: boolean }): boolean {
  if (!prefs || !prefs.soundEnabled) return false;
  const ev = prefs.events?.[event];
  if (ev && !ev.sound) return false;
  if (isWindowFocused()) return false;
  if (inQuietHours(opts.quietStart, opts.quietEnd)) {
    if (!(opts.urgent && prefs.urgentBreaksQuietHours)) return false;
  }
  return true;
}

export function shouldVibrate(event: AlertEvent, prefs: AlertPrefsShape | undefined, opts: { quietStart: string | null; quietEnd: string | null; urgent: boolean }): boolean {
  if (!prefs || !prefs.vibrationEnabled) return false;
  const ev = prefs.events?.[event];
  if (ev && !ev.vibration) return false;
  if (isWindowFocused()) return false;
  if (inQuietHours(opts.quietStart, opts.quietEnd)) {
    if (!(opts.urgent && prefs.urgentBreaksQuietHours)) return false;
  }
  return VIBRATION[event]?.length > 0;
}
