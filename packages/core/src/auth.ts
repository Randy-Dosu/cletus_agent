import { createHash } from "node:crypto";
import { randomToken } from "./ids";

export const SESSION_COOKIE = "cletus_session";
export const SESSION_TTL_HOURS = 12;
export const PENDING_MFA_TTL_MINUTES = 10;

/** Session tokens are stored hashed; the raw value lives only in the HttpOnly cookie. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSessionToken(): string {
  return randomToken(32);
}

export function sessionExpiry(hours = SESSION_TTL_HOURS): string {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

export function pendingMfaExpiry(): string {
  return new Date(Date.now() + PENDING_MFA_TTL_MINUTES * 60_000).toISOString();
}

export interface PasswordPolicyResult {
  ok: boolean;
  problems: string[];
}

export const MIN_PASSWORD_LENGTH = 8;

export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  const problems: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) problems.push("Use upper and lower case letters.");
  if (!/\d/.test(password)) problems.push("Include at least one digit.");
  if (/^(?:password|123456|qwerty)/i.test(password)) problems.push("Password is too common.");
  return { ok: problems.length === 0, problems };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomToken(9).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10);
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codeArrayUnique(codes);
}

function codeArrayUnique(arr: string[]): string[] {
  return Array.from(new Set(arr));
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}
