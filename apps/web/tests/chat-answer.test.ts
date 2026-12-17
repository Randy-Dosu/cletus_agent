import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatAnswer } from "../components/ChatAnswer";

describe("assistant responses", () => {
  it("renders useful Markdown without raw HTML or remote images", () => {
    const html = renderToStaticMarkup(createElement(ChatAnswer, { content: "**Answer**\n\n- One\n- Two\n\n```js\nconst x = 1;\n```\n\n<img src=\"https://example.com/tracker\" />\n\n![track](https://example.com/tracker)" }));
    expect(html).toContain("<strong>Answer</strong>");
    expect(html).toContain("<li>One</li>");
    expect(html).toContain("<pre>");
    expect(html).toContain("Copy code");
    expect(html).not.toContain("Run in sandbox");
    expect(html).not.toContain("Preview as replacement");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("example.com/tracker");
  });
});
