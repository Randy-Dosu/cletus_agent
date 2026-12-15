# Engineering Guidelines

Security/privacy are acceptance criteria, not follow-up tasks. Use typed tool schemas and provider adapters. Never bypass LLM privacy gateway or tool permission service. Keep secrets out of source, client builds, prompts and logs. Version migrations. Add success, failure, denial and adversarial tests. Do not broaden permissions to make a test pass.

PR checklist: requirements updated; authorization/RLS reviewed; classification/disclosure reviewed; scopes/approvals documented; safe audit added; tests added; failure/cancel/recovery paths tested; limitations documented.
