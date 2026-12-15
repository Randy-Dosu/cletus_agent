import { findPII, findSecrets } from "./secrets";
import type { Classification } from "./types";

export interface ClassificationResult {
  classification: Classification;
  /** Human-readable data categories present, e.g. ["email", "personal_finance"]. */
  categories: string[];
  /** Non-secret evidence hints (never the values themselves). */
  signals: string[];
  hasRestrictedSecret: boolean;
}

const SENSITIVE_KEYWORDS: Array<{ category: string; re: RegExp }> = [
  { category: "credentials", re: /\b(password|passcode|api key|api-key|access token|secret key|private key|recovery code|session cookie|bearer)\b/i },
  { category: "personal_finance", re: /\b(bank|iban|account number|routing|invoice|salary|payslip|credit card|mortgage|tax return|ssn)\b/i },
  { category: "health", re: /\b(diagnosis|medical|prescription|patient|therapy|health record|symptom|medication)\b/i },
  { category: "identity_document", re: /\b(passport|national id|driver'?s licen[cs]e|birth certificate|visa application)\b/i },
  { category: "contact_details", re: /\b(phone number|home address|street address|postal address|contact list)\b/i },
  { category: "private_correspondence", re: /\b(private email|personal message|confidential|internal memo|unpublished|draft letter|contract|nda)\b/i },
  { category: "account_data", re: /\b(account balance|login details|username and password|billing address|subscription)\b/i },
  { category: "work_confidential", re: /\b(trade secret|source code|proprietary|client list|employee record|performance review|board meeting)\b/i },
];

const PUBLIC_HINTS = /\b(public|press release|published|open[- ]source|documentation|wikipedia|weather|news article)\b/i;

/**
 * Classify content for the `approve_sensitive` policy.
 * Unknown defaults to sensitive. Restricted secrets are detected separately and blocked outright.
 */
export function classifyContent(text: string): ClassificationResult {
  const secrets = findSecrets(text);
  const pii = findPII(text);
  const categories: string[] = [];
  const signals: string[] = [];

  if (secrets.length > 0) {
    categories.push("credentials");
    signals.push(`restricted_secret:${secrets.map((s) => s.type).join(",")}`);
  }
  if (pii.length > 0) {
    const types = Array.from(new Set(pii.map((p) => p.type)));
    categories.push("contact_details");
    signals.push(`pii:${types.join(",")}`);
  }
  for (const kw of SENSITIVE_KEYWORDS) {
    if (kw.re.test(text)) {
      if (!categories.includes(kw.category)) categories.push(kw.category);
      signals.push(`keyword:${kw.category}`);
    }
  }
  // Personal pronouns + private context phrases
  if (/\b(my|my own|our family|my family|my friend|my boss|my client|I live at|I work at|I earn)\b/i.test(text)) {
    if (!categories.includes("personal_context")) categories.push("personal_context");
    signals.push("keyword:personal_context");
  }
  // Long content with no explicit public marker and no personal markers: treat unknown as sensitive
  const looksPublic = PUBLIC_HINTS.test(text) && categories.length === 0;
  const hasSensitive = categories.length > 0;
  let classification: Classification;
  if (secrets.length > 0) classification = "restricted_secret";
  else if (hasSensitive || !looksPublic) classification = "sensitive";
  else classification = "public";

  return {
    classification,
    categories: Array.from(new Set(categories)),
    signals: Array.from(new Set(signals)),
    hasRestrictedSecret: secrets.length > 0,
  };
}

export function classificationRank(c: Classification): number {
  return c === "restricted_secret" ? 4 : c === "sensitive" ? 3 : c === "internal" ? 2 : 1;
}

/** Derived content inherits the highest source classification. */
export function highestClassification(items: Classification[]): Classification {
  return items.reduce<Classification>((acc, c) => (classificationRank(c) > classificationRank(acc) ? c : acc), "public");
}
