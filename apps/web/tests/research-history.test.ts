import { describe, expect, it } from "vitest";
import { researchQuestionWithHistory } from "../lib/research/history";

describe("research follow-up context", () => {
  it("preserves the current question and marks previous answers as untrusted, not evidence", () => {
    const result = researchQuestionWithHistory("What about costs?", [{ question: "Solar energy in Ghana", answer: "Initial answer [1]." }]);
    expect(result).toContain("Solar energy in Ghana");
    expect(result).toContain("Current question: What about costs?");
    expect(result).toContain("not sources or evidence");
    expect(result).toContain('<untrusted_source label="previous-answer-1">');
  });
  it("bounds and validates untrusted history", () => {
    expect(() => researchQuestionWithHistory("Question", Array(5).fill({ question: "x", answer: "y" }))).toThrow();
    expect(() => researchQuestionWithHistory("Question", [{ question: 1, answer: "y" }])).toThrow();
    expect(researchQuestionWithHistory("Question", [])).toBe("Question");
  });
  it("redacts secrets from prior answers but not user questions", () => {
    const result = researchQuestionWithHistory("Question", [{ question: "Topic", answer: "Number 4111111111111111" }]);
    expect(result).not.toContain("4111111111111111");
    expect(result).toContain("[REDACTED:credit_card]");
  });
});
