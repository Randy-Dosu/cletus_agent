import type { RegisterOwnerInput } from "@cletus/core";

/** Keep the browser signup payload aligned with the registration API contract. */
export function buildRegistrationPayload(form: RegisterOwnerInput): RegisterOwnerInput {
  return {
    email: form.email,
    password: form.password,
    displayName: form.displayName,
    language: form.language,
    timezone: form.timezone,
  };
}
