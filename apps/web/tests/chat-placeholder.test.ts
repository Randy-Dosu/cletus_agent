import { describe, expect, it } from "vitest";
import { translate } from "../lib/i18n";

describe("chat input copy", () => {
  it("keeps the composer prompt short in English and Spanish", () => {
    expect(translate("en", "chat.placeholder")).toBe("Message Cletus");
    expect(translate("es", "chat.placeholder")).toBe("Escribe a Cletus");
  });

  it("retains the separate safety message for blocked secrets", () => {
    expect(translate("en", "chat.secretBody")).toContain("not sent");
    expect(translate("es", "chat.secretBody")).toContain("no se envió");
  });
});
