# External LLM Privacy Policy — approve_sensitive

Applies to every external LLM provider and to other AI assistants accessed through APIs, browser sessions or desktop automation.

## Classes
**Public/non-sensitive:** intentionally public or non-identifying information. May be sent automatically to an owner-approved provider for an authorized task.
**Private/sensitive:** personal files, private conversations, contact details, unpublished work, confidential projects, account data and other information whose disclosure could harm or surprise the user. Requires explicit approval before transmission.
**Restricted secrets:** passwords, API keys, access tokens, session cookies, private keys, recovery codes, authentication seeds and equivalent credentials. Never send to an external LLM, even if a broad approval is offered.
**Unknown/mixed:** treat as sensitive and pause.

## Approval request
Show provider/model, purpose, data categories and source items, proposed excerpt or faithful preview, minimization/redaction, known retention/training settings (or disclose uncertainty), scope and expiry. Approval is one-time and bound to the exact request/provider. It does not authorize future requests or other providers.

## Enforcement
All external calls pass through one backend gateway. Agents cannot call providers directly. Gateway checks classification, secret detection, user policy, provider allowlist, approval and quota. Fail closed if policy/classification is unavailable. Record decision metadata, not full sensitive prompts.

## Limitation
Content sent to an external provider leaves Cletus-controlled infrastructure and is processed under that provider's policies and contractual settings. Cletus can govern what it sends but cannot guarantee provider handling beyond documented commitments.
