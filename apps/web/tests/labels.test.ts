import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { STRINGS, translate } from "../lib/i18n";
import { PAGE_LABELS, pageLabel } from "../lib/page-labels";
import { uiLabel } from "../lib/ui-labels";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceFiles = ["app", "components", "lib"].flatMap((dir) => {
  function visit(path: string): string[] {
    return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
      const next = join(path, entry.name);
      return entry.isDirectory() ? visit(next) : /\.tsx?$/.test(entry.name) ? [next] : [];
    });
  }
  return visit(join(root, dir));
});

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("website labels", () => {
  it("localizes legacy page copy and enum badges without changing API values", () => {
    for (const [english, spanish] of Object.entries(PAGE_LABELS)) {
      expect(spanish.trim(), english).not.toBe("");
      expect(pageLabel(english, "es"), english).toBe(spanish);
    }
    expect(pageLabel("Agents, workflows &amp; reviews", "en")).toBe("Agents, workflows & reviews");
    expect(uiLabel("awaiting_approval", "es")).toBe("Esperando aprobación");
    expect(uiLabel("files.write", "es")).toBe("Gestionar archivos");
    expect(uiLabel("new_status", "en")).toBe("New status");
    const memory = readFileSync(join(root, "app/app/memory/page.tsx"), "utf8");
    const agents = readFileSync(join(root, "app/app/agents/page.tsx"), "utf8");
    expect(memory).toContain("value={c}");
    expect(agents).toContain("value={r.role}");
  });

  it("has real English and Spanish labels with matching interpolation placeholders", () => {
    for (const [key, entry] of Object.entries(STRINGS)) {
      for (const lang of ["en", "es"] as const) {
        expect(entry[lang].trim(), `${lang}: ${key}`).not.toBe("");
        expect(translate(lang, key), `${lang}: ${key}`).not.toBe(key);
      }
      expect(placeholders(entry.en), key).toEqual(placeholders(entry.es));
    }
  });

  it("resolves every literal translation call and supplies its required values", () => {
    let checked = 0;
    for (const file of sourceFiles) {
      const code = readFileSync(file, "utf8");
      const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "pageLabel" && ts.isStringLiteral(node.arguments[0])) {
          const key = node.arguments[0].text;
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          expect(PAGE_LABELS[key], `${file}:${line}: ${key}`).toBeDefined();
        }
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t" && ts.isStringLiteral(node.arguments[0])) {
          const key = node.arguments[0].text;
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          expect(STRINGS[key], `${file}:${line}: ${key}`).toBeDefined();
          const keys = placeholders(STRINGS[key].en);
          const values = node.arguments[1];
          const given = values && ts.isObjectLiteralExpression(values)
            ? values.properties.map((p) => p.name?.getText(source)).sort()
            : [];
          expect(given, `${file}:${line}: ${key} variables`).toEqual(keys);
          checked++;
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
    expect(checked).toBeGreaterThan(200);
  });
});
