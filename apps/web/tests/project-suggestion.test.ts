import { describe, expect, it } from "vitest";
import { validateSuggestedReplacement } from "../lib/project-suggestion";

describe("AI replacement validation", () => {
  it("accepts complete text while rejecting empty, binary, oversized and patch outputs", () => {
    expect(validateSuggestedReplacement("const x = 1;\n")).toBeNull();
    expect(validateSuggestedReplacement(" ")).toMatch(/empty/);
    expect(validateSuggestedReplacement("x\0y")).toMatch(/binary/);
    expect(validateSuggestedReplacement("é".repeat(6001))).toMatch(/12 KB/);
    expect(validateSuggestedReplacement("--- a/file\n+++ b/file\n@@ -1 +1 @@\n-old\n+new")).toMatch(/Diffs/);
    expect(validateSuggestedReplacement("@@ -2,3 +2,4 @@\n+x")).toMatch(/Diffs/);
  });
});
