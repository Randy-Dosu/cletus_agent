import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  decryptSecret,
  encryptSecret,
  findSecrets,
  hashPassword,
  minimizeText,
  redactSecrets,
  resolveConfig,
  verifyPassword,
  totpCode,
  verifyTotp,
  generateTotpSecret,
} from "../index";

describe("Phase 1 foundation", () => {
  it("resolves demo mode when no Supabase credentials exist", () => {
    const cfg = resolveConfig({});
    expect(cfg.mode).toBe("demo");
    expect(cfg.demo).toBe(true);
  });

  it("resolves cloud mode when Supabase credentials exist", () => {
    const cfg = resolveConfig({
      NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "svc",
    });
    expect(cfg.mode).toBe("cloud");
    expect(cfg.demo).toBe(false);
  });

  it("redacts restricted secrets and detects them", () => {
    const secret = ["sk", "proj", "A".repeat(30)].join("-");
    const text = `my key is ${secret} and email bob@example.com`;
    const findings = findSecrets(text);
    expect(findings.length).toBe(1);
    const red = redactSecrets(text);
    expect(red.text).not.toContain(secret);
    expect(red.text).toContain("[REDACTED:openai_key]");
    expect(red.types).toContain("openai_key");
    const min = minimizeText(text);
    expect(min.text).not.toContain("bob@example.com");
    expect(min.text).toContain("[email]");
  });

  it("encrypts and decrypts integration tokens with AES-GCM", () => {
    const enc = encryptSecret("refresh-token-value", "server-secret");
    expect(enc).not.toContain("refresh-token-value");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(decryptSecret(enc, "server-secret")).toBe("refresh-token-value");
    expect(() => decryptSecret(enc, "wrong-secret")).toThrow();
  });

  it("hashes and verifies passwords", () => {
    const h = hashPassword("correct horse battery staple");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("correct horse battery staple", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
  });

  it("verifies TOTP codes", () => {
    const s = generateTotpSecret();
    const code = totpCode(s);
    expect(/^\d{6}$/.test(code)).toBe(true);
    expect(verifyTotp(s, code)).toBe(true);
    expect(verifyTotp(s, "000000")).toBe(false);
  });

  it("produces deterministic canonical JSON regardless of key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });
});
