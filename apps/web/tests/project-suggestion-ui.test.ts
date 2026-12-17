// @vitest-environment jsdom
import React, { act, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatAnswer } from "../components/ChatAnswer";
import { ProjectSandbox, type ProjectSuggestion, type ProjectTarget } from "../components/ProjectSandbox";

function Harness() {
  const [target, setTarget] = useState<ProjectTarget | null>(null);
  const [suggestion, setSuggestion] = useState<ProjectSuggestion | null>(null);
  const clear = useCallback(() => setSuggestion(null), []);
  return React.createElement(React.Fragment, null,
    React.createElement(ChatAnswer, { content: "```js\nconst x = 2;\n```", targetPath: target?.path, onSuggest: target ? (text) => setSuggestion({ target, text }) : undefined }),
    React.createElement(ProjectSandbox, { lang: "en", onAsk: () => {}, onTargetChange: setTarget, suggestion, clearSuggestion: clear }));
}
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const calls: { test?: string; content?: string }[] = [];
async function click(name: string) {
  const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.includes(name));
  if (!button) throw new Error(`Button not found: ${name}`);
  await act(async () => { button.click(); });
}
beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options && _url === "/api/coding-github") return { ok: true, json: async () => ({ repos: [{ fullName: "owner/repo", private: true, defaultBranch: "main" }] }) };
    if (!options) return { ok: true, json: async () => ({ files: [{ id: "fil_1", filename: "project.zip", kind: "archive", mime: "application/zip", scanStatus: "quarantined" }] }) };
    const payload = JSON.parse(options.body as string); calls.push(payload);
    if (_url === "/api/coding-github/write") return { ok: true, json: async () => payload.action === "prepare" ? ({ approvalId: "apr_1", actionHash: "hash", repo: "owner/repo", path: "src/app.js", branch: "main", baseCommit: "a".repeat(40) }) : ({ repo: "owner/repo", branch: "main", commit: "b".repeat(40) }) };
    if (_url === "/api/coding-github") return { ok: true, json: async () => ({ file: { id: "fil_1" }, repo: "owner/repo", commit: "a".repeat(40) }) };
    return { ok: true, json: async () => payload.test === "read" ? { phase: "inspect", output: "const x = 1;\n", exitCode: 0, truncated: false } : { phase: "edit", output: "ready", exitCode: 0, truncated: false, archive: "UEsDBA==" } };
  }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(React.createElement(Harness)));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
describe("AI project edits", () => {
  it("imports a selected GitHub repository as a project snapshot", async () => {
    await click("Coding project"); await click("Load repositories");
    const select = host.querySelector('[aria-label="GitHub repositories"]') as HTMLSelectElement;
    await act(async () => { select.value = "https://github.com/owner/repo"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Import snapshot");
    expect(calls.at(-1)).toMatchObject({ repo: "https://github.com/owner/repo" });
    expect(host.textContent).toContain("Imported: owner/repo");
    expect((host.querySelector("#coding-project-file") as HTMLSelectElement).value).toBe("fil_1");
  });
  it("requires reviewing the destination and exact content before committing", async () => {
    await click("Coding project"); await click("Load repositories");
    const select = host.querySelector('[aria-label="GitHub repositories"]') as HTMLSelectElement;
    await act(async () => { select.value = "https://github.com/owner/repo"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Import snapshot");
    const path = host.querySelector("#coding-project-path") as HTMLInputElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(path, "src/app.js"); path.dispatchEvent(new Event("input", { bubbles: true })); });
    await click("Read file"); await click("Preview as replacement"); await click("Use replacement in editor");
    await click("Review GitHub change");
    expect(host.textContent).toContain("owner/repo · main · src/app.js");
    expect(calls.filter((call) => (call as {action?: string}).action === "confirm")).toHaveLength(0);
    await click("Confirm commit to GitHub");
    expect(calls.at(-1)).toMatchObject({ action: "confirm", approvalId: "apr_1", actionHash: "hash", content: "const x = 2;\n" });
    expect(host.textContent).toContain("Committed to GitHub");
  });
  it("requires an explicit preview and editor confirmation before creating a ZIP", async () => {
    expect(host.textContent).not.toContain("Preview as replacement");
    await click("Coding project");
    const path = host.querySelector("#coding-project-path") as HTMLInputElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(path, "src/app.js"); path.dispatchEvent(new Event("input", { bubbles: true })); });
    await click("Read file");
    expect((host.querySelector("#coding-project-edit") as HTMLTextAreaElement).value).toBe("const x = 1;\n");
    await click("Preview as replacement");
    expect(host.textContent).toContain("Review complete replacement");
    expect((host.querySelector("#coding-project-edit") as HTMLTextAreaElement).value).toBe("const x = 1;\n");
    expect(calls.filter((call) => call.test === "edit")).toHaveLength(0);
    await click("Use replacement in editor");
    expect((host.querySelector("#coding-project-edit") as HTMLTextAreaElement).value).toBe("const x = 2;\n");
    expect(calls.filter((call) => call.test === "edit")).toHaveLength(0);
    await click("Create edited ZIP");
    expect(calls.at(-1)).toMatchObject({ test: "edit", content: "const x = 2;\n", filePath: "src/app.js", fileId: "fil_1" });
    expect(host.textContent).toContain("Download edited ZIP");
  });
  it("drops a pending suggestion if the target path changes", async () => {
    await click("Coding project");
    const path = host.querySelector("#coding-project-path") as HTMLInputElement;
    const setPath = async (value: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(path, value); path.dispatchEvent(new Event("input", { bubbles: true })); });
    await setPath("a.js"); await click("Read file"); await click("Preview as replacement");
    expect(host.textContent).toContain("Review complete replacement");
    await setPath("b.js");
    expect(host.textContent).not.toContain("Review complete replacement");
    expect(host.textContent).not.toContain("Preview as replacement");
    expect(calls.filter((call) => call.test === "edit")).toHaveLength(0);
  });
});
