# MVP Scope

## Goal
Prove that Cletus is useful every day without sending private data anywhere the user did not agree to.

## In the MVP (web app, English and Spanish text)
| # | Capability | Release | Phase |
|---|---|---|---|
| M1 | Sign-in with MFA | Alpha | 2 |
| M2 | Chat with history, export and deletion | Alpha | 3 |
| M3 | LLM privacy gateway, approval inbox, audit view | Alpha | 3 |
| M4 | Plans with progress and cancellation, on a durable job queue | Alpha | 3 |
| M5 | Tasks, due dates, reminders, quiet hours (in-app and email notification) | Alpha | 7A |
| M6 | Invite up to 5 trusted users with private data by default | Beta | 2 |
| M7 | Upload PDF, DOCX, TXT, Markdown, CSV; summarise and ask with page or section references; keyword search | Beta | 4 |
| M8 | Google Calendar: read events; create or edit with approval | Beta | 8A |

## Not in the MVP
Windows desktop app and local agent; developer commands; voice, transcription and voice cloning; OCR, images, audio, video, archives, Office generation; embeddings and semantic search; Gmail, WhatsApp, Instagram, GitHub; browser automation and scraping; long-term memory; proactive monitoring and briefings; shared projects; multi-agent workflows; mobile; local models; payments.

Database structures may allow for later features, but no user-facing code for them ships in the MVP.

## MVP limits (proposed)
- Upload: 10 MB per file, 500 MB per user.
- LLM spend: hard monthly ceiling set in Phase 0; calls stop at 100%, warn at 70%.
- One primary LLM provider and at most one fallback. An approval names one provider, so a fallback needs its own consent.

## Success measures (proposed targets, measured over 4 weeks of Beta)
| Measure | Target |
|---|---|
| Requests completed with verified result | at least 90% |
| Sensitive or secret items sent without consent in the labelled test set | 0 |
| Cross-user access in tests | 0 |
| Reminders delivered within 5 minutes of due time | at least 99% |
| Approval prompts per active user per day | 5 or fewer |
| Weekly active testers out of those invited | at least 60% |

## MVP exit
All Alpha and Beta gates pass, targets are met or the owner records an exception, and the privacy notice is published.
