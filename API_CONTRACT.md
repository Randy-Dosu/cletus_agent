# API Contract — Proposed Boundaries

Authenticated, versioned endpoints; exact routes may change during implementation.

Conversation: `POST/GET /v1/conversations`, `POST /v1/conversations/{id}/messages`.
Tasks: `POST /v1/tasks`, `GET /v1/tasks/{id}`, `POST /v1/tasks/{id}/cancel`, `/approve`, `/reject`.
Files: `POST /v1/files/upload-intent`, `/complete`, `GET /v1/files/{id}`, `/process`, `DELETE /v1/files/{id}`.
Memory: `GET /v1/memory`, `PATCH/DELETE /v1/memory/{id}`.
Integrations: `POST /v1/integrations/{provider}/connect`, `DELETE /v1/integrations/{id}`.
Devices: `POST /v1/devices/register`, `POST /v1/devices/{id}/revoke`.
Voice: `POST /v1/audio/transcriptions`, `/summaries`, `/speech`, `POST /v1/voice-assets`, `DELETE /v1/voice-assets/{id}`.

Requirements: validate schemas; server-side authorization; idempotency for task creation/external writes; stable error codes; correlation IDs; approval bound to exact action hash, actor and expiry; never return provider credentials; client-supplied roles/classification are not authoritative.
