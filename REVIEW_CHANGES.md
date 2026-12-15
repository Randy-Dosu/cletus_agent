# Review Changes (version 1.2)
| Gap found | Fix | Where |
|---|---|---|
| No defined MVP or release mapping | MVP scope, releases, gates | MVP_SCOPE, BUILD_PLAN |
| Approval rules would interrupt nearly every chat | Conversation grant (proposed) | LLM_PRIVACY_POLICY, ADR-11 |
| Audio, OCR, embeddings sent before classification | Consent on the source first | LLM_PRIVACY_POLICY |
| Edited tests could run any code | LX level, sandbox, R5 only | TOOL_PERMISSIONS, SECURITY |
| Leaks through search, URLs, browser | Outbound gateway, untrusted-content rule | ARCHITECTURE, TOOL_PERMISSIONS |
| Missing classification fields and tables | Added | DATABASE_SCHEMA |
| Missing API routes | Added | API_CONTRACT |
| Job queue after features needing it | Moved to Phase 3 | PHASE_03 |
| Gate claimed proof of no leaks | Labelled test set and stated residual risk | PHASE_03, TESTING |
| Live voice versus per-request approval | Session grant (proposed) | ADR-12 |
| Weak voice ownership check | Live random phrase | VOICE_AND_AUDIO |
| Copy versus direct edit; push rules differed | Copy by default; every push approved | TOOL_PERMISSIONS, DESKTOP_AGENT |
| Thin risk, threat, test and checklist coverage | Expanded | RISK_REGISTER, THREAT_MODEL, TESTING, RELEASE_CHECKLIST |
| No targets, retention, recovery or cost structure | Proposed values | MVP_SCOPE, DATA_GOVERNANCE, DEPLOYMENT, COST_MODEL |
| Missing Phase 0 deliverables | Added | USER_STORIES, DATA_FLOWS, PROVIDER_EVALUATION, BACKLOG |
| No incident or compliance document | Added | INCIDENT_RESPONSE, COMPLIANCE |

## Still needs the owner
Accept or reject ADR-10 to 14; assign names, dates and budget; choose providers; confirm proposed numbers; get the compliance items checked.
