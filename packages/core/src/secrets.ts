/**
 * Restricted-secret detection and redaction (LLM_PRIVACY_POLICY.md).
 * Restricted secrets are NEVER sent to an external model, even with approval.
 */

export interface SecretFinding {
  type: string;
  start: number;
  end: number;
  /** Length hint only — never the secret itself in logs/audit. */
  length: number;
}

type Pattern = { type: string; regex: RegExp; validate?: (s: string) => boolean };

const PATTERNS: Pattern[] = [
  { type: "private_key", regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { type: "private_key_header", regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { type: "openai_key", regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g },
  { type: "anthropic_key", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { type: "github_token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g },
  { type: "github_fine_grained", regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { type: "aws_access_key", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { type: "aws_secret_key", regex: /(?:aws)?[_-]?secret(?:[_-]?access)?[_-]?key\s*[:=]\s*["']?[A-Za-z0-9/+=]{32,}["']?/gi },
  { type: "slack_token", regex: /\bxox[abpsr]-[A-Za-z0-9-]{10,}\b/g },
  { type: "jwt", regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { type: "supabase_service_key", regex: /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}\b/g },
  { type: "google_api_key", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { type: "stripe_key", regex: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { type: "password_assignment", regex: /\b(?:password|passwd|pwd|passcode)\s*(?:is|=|:)\s*\S{4,}/gi },
  { type: "secret_assignment", regex: /\b(?:api[_-]?key|secret|token|client[_-]?secret|access[_-]?token|refresh[_-]?token)\s*(?:is|=|:)\s*["']?[A-Za-z0-9_\-./+=]{8,}["']?/gi },
  { type: "recovery_codes", regex: /\b(?:2fa|mfa|backup|recovery)\s+codes?\b[:\s]+(?:[A-Z0-9-]{4,}[\s,]+){2,}/gi },
  { type: "session_cookie", regex: /\b(?:session|sessionid|connect\.sid|JSESSIONID|PHPSESSID)\s*[:=]\s*[A-Za-z0-9_\-%.]{8,}/gi },
  { type: "bearer_token", regex: /\bBearer\s+[A-Za-z0-9_\-.]{16,}\b/g },
  { type: "basic_auth", regex: /\bBasic\s+[A-Za-z0-9+/=]{12,}\b/g },
  { type: "connection_string", regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@]+:[^\s@]+@[^\s]+/gi },
  { type: "credit_card", regex: /\b(?:\d[ -]*?){13,19}\b/g, validate: luhnLike },
  { type: "ssn", regex: /\b\d{3}-\d{2}-\d{4}\b/g },
];

function luhnLike(raw: string): boolean {
  const digits = raw.replace(/[ -]/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function findSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  for (const p of PATTERNS) {
    const re = new RegExp(p.regex.source, p.regex.flags.includes("g") ? p.regex.flags : p.regex.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = m[0];
      if (p.validate && !p.validate(raw)) continue;
      findings.push({ type: p.type, start: m.index, end: m.index + raw.length, length: raw.length });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  // De-duplicate overlapping spans, prefer the longest
  findings.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: SecretFinding[] = [];
  for (const f of findings) {
    const last = merged[merged.length - 1];
    if (last && f.start < last.end) {
      if (f.end > last.end) last.end = f.end;
      continue;
    }
    merged.push({ ...f });
  }
  return merged;
}

export function hasRestrictedSecret(text: string): boolean {
  return findSecrets(text).length > 0;
}

/**
 * Redacts restricted secrets, emails, phone numbers and other identifiers.
 * Deterministic placeholders keep the text usable while removing the value.
 */
export function redactSecrets(text: string): { text: string; count: number; types: string[] } {
  const findings = findSecrets(text);
  const types = Array.from(new Set(findings.map((f) => f.type)));
  let out = "";
  let cursor = 0;
  for (const f of findings) {
    out += text.slice(cursor, f.start) + `[REDACTED:${f.type}]`;
    cursor = f.end;
  }
  out += text.slice(cursor);
  return { text: out, count: findings.length, types };
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g;

export function findPII(text: string): Array<{ type: string; value: string }> {
  const out: Array<{ type: string; value: string }> = [];
  for (const m of text.matchAll(new RegExp(EMAIL_RE.source, "g"))) out.push({ type: "email", value: m[0] });
  for (const m of text.matchAll(new RegExp(PHONE_RE.source, "g"))) out.push({ type: "phone", value: m[0] });
  return out;
}

/** Minimisation/redaction for outbound LLM context. */
export function minimizeText(text: string): { text: string; changed: boolean } {
  let out = redactSecrets(text).text;
  out = out.replace(EMAIL_RE, "[email]");
  out = out.replace(PHONE_RE, "[phone]");
  out = out.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g, "[iban]");
  return { text: out, changed: out !== text };
}
