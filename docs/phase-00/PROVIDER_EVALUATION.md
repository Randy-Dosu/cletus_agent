# Phase 0 — Provider Evaluation Matrix

Status: candidate baseline. Live validation of terms, account eligibility, regional availability and pricing is an owner task before production credentials are created (OPEN_QUESTIONS.md).

## LLM providers
| Criterion | OpenAI API | Anthropic API | OpenRouter |
|---|---|---|---|
| Primary integration | OpenAI-compatible chat completions | Messages API | OpenAI-compatible aggregation |
| Data controls to confirm | no-training default for API, retention window, region | no-training default for API, retention, region | per-route provider policies vary; minimisation required |
| Suitability | primary candidate | primary candidate | optional fallback only with its own approval |
| Cost model | per-token input/output | per-token input/output | per-token with routing premium |
| Integration status | adapter included (`OPENAI_API_KEY`) | adapter included (`ANTHROPIC_API_KEY`) | adapter via base URL (`OPENROUTER_API_KEY`) |

Policy: one primary provider and at most one fallback in MVP. An approval names one provider; a fallback requires its own consent. All calls flow through the single LLM privacy gateway.

## Speech providers
| Criterion | OpenAI audio | Provider-neutral fallback |
|---|---|---|
| STT/TTS | whisper + TTS endpoints | browser SpeechRecognition/SpeechSynthesis for demo/dev only |
| Voice cloning | provider eligibility and consent terms must be confirmed before enabling | disabled by default until validated |
| Data handling | treat source samples and transcripts as sensitive; explicit approval required before upload | no external transfer |

## Storage / backend
Supabase (Auth, Postgres, private Storage). Confirm region (`OPEN_QUESTIONS.md`), backup retention, and subprocessors before storing real user data.

## Integration providers
- Google Calendar / Gmail / Drive: OAuth with narrow scopes, server-side token storage, revocation.
- GitHub: OAuth/PAT scoped minimum; no push without approval.
- WhatsApp Business Platform / Instagram: only official APIs where account eligibility is confirmed; no personal-account scraping.

## Selection rule
Free/open tiers are preferred for development. No paid tier is enabled without owner cost acceptance recorded in `docs/phase-00/COST_MODEL.md` and `DECISIONS.md`.
