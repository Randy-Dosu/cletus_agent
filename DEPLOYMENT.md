# Deployment and Operations

Separate development, staging and production Supabase projects and provider credentials. Initial topology: Windows desktop/local agent, backend API/orchestrator/workers, Supabase Auth/Postgres/private Storage and approved external LLM/speech providers.

Prefer free/open-source tools and free tiers during development. Document service limits, overages, regions, subprocessors, retention, backup and pricing before production. Do not silently incur paid usage. Keep secrets server-side; sign installers where feasible; pin and scan dependencies; provide rollback.

Define backup frequency, retention, recovery point/time objectives and test restores. Monitor failed jobs, provider errors, queue depth, local agent connectivity, unusual tool actions, approvals and budgets without logging raw sensitive content.
