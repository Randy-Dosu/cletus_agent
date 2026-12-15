import { describe, expect, it } from "vitest";
import { chatWelcome } from "../lib/greeting";

const at = (hour: number) => new Date(2026, 11, 15, hour, 0);

describe("personalized chat welcome", () => {
  it("greets the signed-in user using the viewer's local time", () => {
    expect(chatWelcome(at(5), "Randy", "en")).toBe("Good morning, Randy. How may I help you?");
    expect(chatWelcome(at(12), "Randy", "en")).toBe("Good afternoon, Randy. What's on your mind?");
    expect(chatWelcome(at(17), "Randy", "en")).toBe("Good evening, Randy. How can I help?");
    expect(chatWelcome(at(22), "Randy", "en")).toBe("Good night, Randy. What are you up to?");
    expect(chatWelcome(at(4), "Randy", "en")).toContain("Good night, Randy");
  });

  it("uses the account timezone rather than the browser's hour", () => {
    const sameInstant = new Date("2026-12-15T13:30:00.000Z");
    expect(chatWelcome(sameInstant, "Randy", "en", "Africa/Accra")).toContain("Good afternoon, Randy");
    expect(chatWelcome(sameInstant, "Randy", "en", "America/Los_Angeles")).toContain("Good morning, Randy");
    expect(chatWelcome(sameInstant, "Randy", "en", "Asia/Tokyo")).toContain("Good night, Randy");
    expect(chatWelcome(at(9), "Randy", "en", "Invalid/Zone")).toContain("Good morning, Randy");
  });

  it("respects Spanish and uses a natural greeting without a name", () => {
    expect(chatWelcome(at(9), "  María  ", "es")).toBe("Buenos días, María. ¿En qué te puedo ayudar?");
    expect(chatWelcome(at(23), null, "en")).toBe("Good night, night owl. What are you up to?");
    expect(chatWelcome(at(10), "", "es")).toBe("Buenos días. ¿En qué te puedo ayudar?");
  });
});
