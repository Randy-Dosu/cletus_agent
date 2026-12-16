import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Render model output as untrusted Markdown: no raw HTML or remote images. */
export function ChatAnswer({ content }: { content: string }) {
  return (
    <div className="chat-answer">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
