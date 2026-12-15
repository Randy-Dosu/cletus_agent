import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STRINGS, translate } from "../lib/i18n";

const taskPage = readFileSync(new URL("../app/app/tasks/page.tsx", import.meta.url), "utf8");

describe("Tasks page labels", () => {
  it("has English and Spanish text for every translation key used on the page", () => {
    const keys = [...taskPage.matchAll(/\bt\("(tasks\.[\w]+|common\.[\w]+)"/g)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(STRINGS[key], `Missing label for ${key}`).toBeDefined();
      for (const lang of ["en", "es"] as const) {
        expect(translate(lang, key), `${lang}: ${key}`).not.toBe(key);
      }
    }
  });

  it("interpolates the quiet-hours range and completed task title", () => {
    expect(translate("en", "tasks.quietHours", { range: "22:00–07:00" })).toBe("Quiet hours 22:00–07:00");
    expect(translate("es", "tasks.quietHours", { range: "22:00–07:00" })).toBe("Horas silenciosas 22:00–07:00");
    expect(translate("en", "tasks.completedToast", { title: "Prepare report" })).toBe("Prepare report completed");
    expect(translate("es", "tasks.completedToast", { title: "Preparar informe" })).toBe("Preparar informe completada");
  });
});
