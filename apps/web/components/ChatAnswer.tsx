"use client";
import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function CodeBlock({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [element, setElement] = useState<HTMLPreElement | null>(null);
  async function copy() {
    try {
      if (!element || !navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(element.textContent || "");
      setStatus("copied");
    } catch { setStatus("failed"); }
  }
  return <div className="chat-code-block">
    <button type="button" className="btn btn-sm chat-code-copy" onClick={copy}>
      {status === "copied" ? "Copied" : status === "failed" ? "Copy unavailable" : "Copy code"}
    </button>
    <pre ref={setElement}>{children}</pre>
  </div>;
}

/** Render model output as untrusted Markdown: no raw HTML or remote images. */
export function ChatAnswer({ content }: { content: string }) {
  return <div className="chat-answer">
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]} components={{ pre: ({ children }) => <CodeBlock>{children}</CodeBlock> }}>
      {content}
    </ReactMarkdown>
  </div>;
}
