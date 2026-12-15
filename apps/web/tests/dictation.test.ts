import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { useDictation } from "../components/useDictation";

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn(() => this.onend?.());
  constructor() { FakeRecognition.instances.push(this); }
  result(...words: string[]) {
    this.onresult?.({ results: words.map((transcript) => [{ transcript }]) });
  }
}

// react-test-renderer lets us exercise the hook's browser callbacks without a real microphone.
let unmount = () => {};
let mic: ReturnType<typeof useDictation>;
const onTranscript = vi.fn();

function Harness() {
  mic = useDictation({ lang: "en", onTranscript });
  return null;
}

beforeEach(() => {
  FakeRecognition.instances = [];
  onTranscript.mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) || null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  vi.stubGlobal("window", { SpeechRecognition: FakeRecognition });
  act(() => {
    const view = create(createElement(Harness));
    unmount = () => view.unmount();
  });
});

afterEach(() => {
  act(() => unmount());
  vi.unstubAllGlobals();
});

describe("microphone dictation", () => {
  it("keeps the latest transcript through onend and sends only after review", () => {
    act(() => mic.press());
    expect(mic.state).toBe("consent");
    act(() => mic.allow());
    expect(mic.state).toBe("recording");
    const rec = FakeRecognition.instances[0];
    expect(rec.lang).toBe("en-US");
    act(() => rec.result("Hello", "Cletus"));
    expect(mic.liveText).toBe("Hello Cletus");
    act(() => mic.stop());
    expect(mic.state).toBe("review");
    expect(mic.reviewText).toBe("Hello Cletus");
    expect(onTranscript).not.toHaveBeenCalled();
    act(() => mic.sendReview());
    expect(onTranscript).toHaveBeenCalledExactlyOnceWith("Hello Cletus");
  });

  it("does not overwrite a permission error when the browser then fires onend", () => {
    act(() => mic.press());
    act(() => mic.allow());
    const rec = FakeRecognition.instances[0];
    act(() => { rec.onerror?.({ error: "not-allowed" }); rec.onend?.(); });
    expect(mic.state).toBe("blocked");
    expect(mic.errorCode).toBe("not-allowed");
  });

  it("ignores late results and end events after cancel", () => {
    act(() => mic.press());
    act(() => mic.allow());
    const rec = FakeRecognition.instances[0];
    act(() => { rec.result("draft"); mic.cancel(); rec.onend?.(); rec.result("late"); });
    expect(mic.state).toBe("idle");
    expect(mic.reviewText).toBe("");
    expect(onTranscript).not.toHaveBeenCalled();
  });
});
