/** Stable API error codes (API_CONTRACT.md: stable error codes + correlation IDs). */

export const ErrorCodes = {
  UNAUTHENTICATED: "unauthenticated",
  MFA_REQUIRED: "mfa_required",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not_found",
  VALIDATION: "validation_error",
  CONFLICT: "conflict",
  RATE_LIMITED: "rate_limited",
  BUDGET_EXHAUSTED: "budget_exhausted",
  APPROVAL_REQUIRED: "approval_required",
  APPROVAL_EXPIRED: "approval_expired",
  APPROVAL_INVALID: "approval_invalid",
  APPROVAL_CONSUMED: "approval_consumed",
  RESTRICTED_SECRET_BLOCKED: "restricted_secret_blocked",
  POLICY_UNAVAILABLE: "policy_unavailable",
  EMERGENCY_STOP: "emergency_stop_active",
  QUOTA_EXCEEDED: "quota_exceeded",
  UNSUPPORTED_FILE: "unsupported_file",
  MALICIOUS_FILE: "malicious_file_rejected",
  SSRF_BLOCKED: "ssrf_blocked",
  CONNECTOR_ERROR: "connector_error",
  TOOL_DENIED: "tool_denied",
  NOT_IMPLEMENTED: "not_implemented",
  INTERNAL: "internal_error",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export class CletusError extends Error {
  code: ErrorCode;
  status: number;
  details?: Record<string, unknown>;
  constructor(code: ErrorCode, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = "CletusError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
  toJSON(correlationId?: string) {
    return { error: { code: this.code, message: this.message, correlationId, details: this.details } };
  }
}

export function isCletusError(e: unknown): e is CletusError {
  return e instanceof CletusError;
}
