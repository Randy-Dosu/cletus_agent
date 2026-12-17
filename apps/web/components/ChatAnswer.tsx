"use client";
import { isValidElement, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function CodeBlock({ children, onSuggest, targetPath }: { children: ReactNode; onSuggest?: (text: string) => void; targetPath?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [runBusy, setRunBusy] = useState(false);
  const [runResult, setRunResult] = useState<{ output?: string; exitCode?: number | null; truncated?: boolean; error?: string } | null>(null);
  const className = isValidElement<{ className?: string }>(children) ? children.props.className || "" : "";
  const lang = /\blanguage-(?:js|javascript|node)\b/i.test(className) ? "javascript" : /\blanguage-(?:py|python)\b/i.test(className) ? "python" : null;
  const [element, setElement] = useState<HTMLPreElement | null>(null);
  async function copy() {
    try {
      if (!element || !navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(element.textContent || "");
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  async function run() {
    if (!element || !lang || runBusy) return;
    setRunBusy(true); setRunResult(null);
    try {
      const res = await fetch("/api/coding-sandbox", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang, code: element.textContent || "" }) });
      const result = await res.json();
      setRunResult(res.ok ? result : { error: result?.error?.message || "Sandbox run failed" });
    } catch { setRunResult({ error: "Could not reach the sandbox service" }); }
    finally { setRunBusy(false); }
  }
  return (
    <div className="chat-code-block">
      <button type="button" className="btn btn-sm chat-code-copy" onClick={copy}>
        {status === "copied" ? "Copied" : status === "failed" ? "Copy unavailable" : "Copy code"}
      </button>
      <pre ref={setElement}>{children}</pre>
      {onSuggest && targetPath && !/\blanguage-(?:diff|patch)\b/i.test(className) && <button type="button" className="btn btn-sm" onClick={() => { if (element) onSuggest(element.textContent || ""); }}>Preview as replacement for {targetPath}</button>}
      {lang && <div className="small" style={{ marginBottom: 12 }}>
        <button type="button" className="btn btn-sm" onClick={run} disabled={runBusy}>{runBusy ? "Running…" : "Run in sandbox"}</button>
        <span className="muted" style={{ marginLeft: 8 }}>Disposable {lang} sandbox; no network or project files.</span>
        {runResult && <div role="status" style={{ marginTop: 8 }}>
          {runResult.error ? <span>{runResult.error}</span> : <>
            <span>Exit code: {runResult.exitCode ?? "unknown"}{runResult.truncated ? " · Output limit reached; run stopped" : ""}</span>
            <pre>{runResult.output || "(No output)"}</pre>
          </>}
        </div>}
      </div>}
    </div>
  );
}

/** Render model output as untrusted Markdown: no raw HTML or remote images. */
export function ChatAnswer({ content, onSuggest, targetPath }: { content: string; onSuggest?: (text: string) => void; targetPath?: string }) {
  return (
    <div className="chat-answer">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]} components={{ pre: ({ children }) => <CodeBlock onSuggest={onSuggest} targetPath={targetPath}>{children}</CodeBlock> }}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
