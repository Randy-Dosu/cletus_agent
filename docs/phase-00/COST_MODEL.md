# Phase 0 — Cost Model (Proposed)

All numbers are planning placeholders in USD; the owner must confirm before production billing.

## Fixed monthly baseline (development / private alpha)
| Item | Tier | Est. monthly |
|---|---|---|
| Supabase | Free (paused when idle), Pro later | $0 -> $25 |
| Vercel hosting | Hobby for dev/staging | $0 (upgrade for production SLA later) |
| Domain / email | existing | $0-$15 |
| Monitoring | open-source / free tier | $0 |

## Variable usage (per active user per month, planning assumptions)
| Service | Assumption | Ceiling |
|---|---|---|
| LLM input tokens | 400k tokens | included in per-user budget |
| LLM output tokens | 80k tokens | included |
| Speech-to-text | 30 min | included |
| Text-to-speech | 20k characters | included |
| Storage | 500 MB quota per user (MVP limit) | hard quota |

## Budget controls implemented
- Per-user monthly spend ceiling stored in workspace settings, default $10 (proposed).
- Warning event at 70% of budget, hard stop at 100%.
- Usage ledger records provider, tokens/characters, estimated cost and correlation ID without storing sensitive prompts.
- Gateway fails closed when the budget is exhausted or the usage service is unavailable.

## Unknowns to validate
Exact token prices and speech prices at contracting time, Supabase region pricing, Vercel bandwidth, and voice-cloning provider fees. Record accepted figures in `DECISIONS.md`.
