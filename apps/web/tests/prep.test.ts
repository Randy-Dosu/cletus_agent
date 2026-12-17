import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { MemoryStore, validateUpload, registerOwner, type LlmProvider, type GatewayActor } from "@cletus/core";
import { parsePptx } from "../lib/files/parsers";
import { generatePrep, parseQuiz, quizView, streak, submitQuiz, visibleQuiz, type PrepQuiz } from "../lib/prep/service";
const actor: GatewayActor = { id: "u1", workspaceId: "ws1", role: "owner", permissions: [] };
const other: GatewayActor = { id: "u2", workspaceId: "ws2", role: "owner", permissions: [] };
const question = { question: "What?", options: ["A", "B", "C", "D"], answer: 1, explanation: "See slide 1." };
const quiz: PrepQuiz = { id: "q1", workspaceId: "ws1", ownerId: "u1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", deletedAt: null, title: "Study", fileId: "private", questions: [question], shared: false };
describe("Cletus Prep", () => {
  it("validates generated quizzes and omits answers and file IDs from quiz views", () => {
    expect(parseQuiz(JSON.stringify({ title: "T", questions: [question] })).questions).toHaveLength(1);
    expect(() => parseQuiz(JSON.stringify({ questions: [{ ...question, answer: 4 }] }))).toThrow();
    expect(() => parseQuiz("not json")).toThrow();
    expect(JSON.stringify(quizView(quiz))).not.toMatch(/explanation|answer|private/);
  });
  it("enforces privacy and scores on the server", async () => {
    const store = new MemoryStore(); await store.insert("prep_quizzes", quiz);
    await expect(visibleQuiz(store, other, quiz.id)).rejects.toThrow();
    await expect(submitQuiz(store, actor, quiz.id, [5])).rejects.toThrow();
    const result = await submitQuiz(store, actor, quiz.id, [1]);
    expect(result.correct).toBe(1); expect(result.review[0].explanation).toBe("See slide 1.");
    await store.update<PrepQuiz>("prep_quizzes", quiz.id, { shared: true });
    expect((await visibleQuiz(store, other, quiz.id)).shared).toBe(true);
    await store.update<PrepQuiz>("prep_quizzes", quiz.id, { shared: false });
    await expect(visibleQuiz(store, other, quiz.id)).rejects.toThrow();
  });
  it("counts unique consecutive UTC activity days, including yesterday", () => {
    const now = new Date("2026-01-04T11:00:00Z");
    expect(streak(["2026-01-03T00:00:00Z", "2026-01-02T23:00:00Z", "2026-01-02T12:00:00Z"], now)).toBe(2);
    expect(streak(["2026-01-02T00:00:00Z"], now)).toBe(0);
  });
  it("sends private study content to the configured provider without approval", async () => {
    const store = new MemoryStore();
    const owner = await registerOwner(store, { email: "prep@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
    const user: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
    const base = { workspaceId: user.workspaceId, ownerId: user.id, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", deletedAt: null };
    await store.insert("files", { ...base, id: "file", filename: "slides.pdf", status: "parsed" });
    await store.insert("file_chunks", { ...base, id: "chunk", fileId: "file", index: 0, page: 1, section: null, text: "A useful source excerpt." });
    let calls = 0;
    const provider: LlmProvider = { id: "openai", label: "test", offline: false, models: ["test"], async chat() { calls++; return { content: "lesson", provider: "openai", model: "test", inputTokens: 1, outputTokens: 1, offline: false }; } };
    const result = await generatePrep(store, user, { mode: "lesson", fileId: "file" }, { env: { LLM_ALLOWED_PROVIDERS: "openai", CLETUS_APP_SECRET: "test-secret-that-is-long-enough-123456" }, providers: new Map([["openai", provider]]) });
    expect(result.status).toBe("answered"); expect(calls).toBe(1);
    expect(await store.list("approvals", { workspaceId: user.workspaceId })).toHaveLength(0);
    await expect(generatePrep(store, other, { mode: "lesson", fileId: "file" })).rejects.toThrow();
  });
  it("extracts only PowerPoint slide text in slide order", async () => {
    const zip = new JSZip();
    const slide = (s: string) => `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>${s}</a:t></p:sld>`;
    zip.file("ppt/slides/slide2.xml", slide("Second &amp; more")); zip.file("ppt/slides/slide1.xml", slide("First")); zip.file("ppt/notesSlides/notesSlide1.xml", slide("Private note"));
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    expect(validateUpload("lecture.pptx", bytes.length, bytes).declaredKind).toBe("pptx");
    const pages = await parsePptx(bytes);
    expect(pages.map((p) => p.text)).toEqual(["First", "Second & more"]);
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
  });
});
