import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatAnswer } from "../components/ChatAnswer";

describe("assistant responses", () => {
  it("only offers complete-file previews when a project target is selected", () => {
    const content = "```js\nconst value = 1;\n```\n\n```diff\n-old\n+new\n```";
    expect(renderToStaticMarkup(createElement(ChatAnswer, { content }))).not.toContain("Preview as replacement");
    const html = renderToStaticMarkup(createElement(ChatAnswer, { content, targetPath: "src/app.js", onSuggest: () => {} }));
    expect(html.match(/Preview as replacement/g)).toHaveLength(1);
    expect(html).toContain("src/app.js");
  });
  it("renders useful Markdown without raw HTML or remote images", () => {
    const html = renderToStaticMarkup(createElement(ChatAnswer, { content: "**Answer**\n\n- One\n- Two\n\n```js\nconst x = 1;\n```\n\n<img src=\"https://example.com/tracker\" />\n\n![track](https://example.com/tracker)" }));
    expect(html).toContain("<strong>Answer</strong>");
    expect(html).toContain("<li>One</li>");
    expect(html).toContain("<pre>");
    expect(html).toContain("Copy code");
    expect(html).toContain("Run in sandbox");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("example.com/tracker");
  });
});
