# Phase 0 — Compliance and Privacy Inventory

Not legal advice. Owner must confirm applicable law (e.g. GDPR/UK GDPR where users are located, CCPA, Ghana Data Protection Act 843) and platform terms before production.

## Data inventory
| Data | Classification | Purpose | Storage | Retention (proposed, pending owner) |
|---|---|---|---|---|
| Account/profile | sensitive | identity | Supabase | Until deletion + 30 days |
| Conversations | sensitive (private) | assistant history | Supabase/private | User-controlled; default 12 months |
| Uploaded files & chunks | sensitive (unknown default) | document intelligence | Private bucket | Until user deletes; 30-day trash |
| Memory items | sensitive | personalisation | Supabase | Until expiry/deletion |
| Voice samples/assets | sensitive, owner-only | owner voice feature | Private bucket | Until owner deletes; immediate revocation |
| Integration tokens | restricted_secret | connectors | server-side encrypted | Until revoked |
| Audit events | internal (no secret payloads) | security | Supabase | 12 months |
| Usage metadata | internal | budgets | Supabase | 24 months |

## User rights implementation
Export and deletion endpoints exist for conversations, files, memory, voice assets and account data. Deletion propagates to chunks/indexes and marks derived artifacts. Backups expire per Supabase backup retention window (to be documented after provider validation).

## Provider disclosures
External LLM and speech providers are processors; disclosure is governed by `approve_sensitive` (LLM_PRIVACY_POLICY.md). The privacy notice (`/privacy` page, `docs/PRIVACY_NOTICE.md`) states that content sent to an external provider leaves Cletus-controlled infrastructure.

## Open compliance items
- Terms review for each connector and provider.
- Data processing agreement with Supabase / hosting / LLM providers.
- Voice cloning consent record template and anti-impersonation policy.
- Cookie policy (session cookie only by default, no analytics).
