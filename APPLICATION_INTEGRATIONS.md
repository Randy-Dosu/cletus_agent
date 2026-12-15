# Application Integrations

## Order of preference
Official API/OAuth -> documented webhook/export -> authorized isolated browser automation -> desktop UI automation only when necessary and permitted.

## Candidate connectors
Gmail/other email, Google and Microsoft calendars, Google Drive/Microsoft 365, WhatsApp Business Platform where applicable, Instagram APIs subject to Meta permissions/account limits, GitHub, VS Code, Chrome/Chromium, office applications and other AI assistants.

## Rules
Validate API availability, account eligibility, scopes, platform terms, regional access, rate limits and costs. Do not overpromise personal WhatsApp automation or restricted Instagram operations. Never bypass CAPTCHA, paywalls, authentication or access controls.

Draft before sending. Confirm exact account, recipient/audience, content, attachments and timing before external writes. AI-to-AI workflows apply privacy checks separately to every provider; one approval does not authorize another provider. Scraping must respect site access rules and protect against SSRF and prompt injection.
