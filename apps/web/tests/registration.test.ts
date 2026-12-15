import { describe, expect, it } from "vitest";
import { buildRegistrationPayload } from "../lib/registration";

describe("owner signup form API contract", () => {
  it("sends displayName, not name, to the registration endpoint", () => {
    const payload = buildRegistrationPayload({
      email: "owner@example.test",
      password: "eight123",
      displayName: "Owner Name",
      language: "es",
      timezone: "UTC",
    });
    expect(JSON.parse(JSON.stringify(payload))).toEqual({
      email: "owner@example.test",
      password: "eight123",
      displayName: "Owner Name",
      language: "es",
      timezone: "UTC",
    });
    expect(payload).not.toHaveProperty("name");
  });
});
