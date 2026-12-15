# Data Governance

## Data domains
Identity, conversations, tasks, memory, uploaded files, generated artifacts, audio/transcripts/voice assets, integration content/tokens, audit and usage metadata.

## Classification
Use `public`, `internal`, `sensitive`, `restricted_secret`. Unknown defaults to sensitive. Derived content inherits the highest source classification unless a verified safe transformation justifies a lower class.

## Storage and access
Supabase is the selected cloud backend. Use RLS, private buckets, encryption in transit and provider-supported encryption at rest. Personal memory and conversations are private by default. Shared project content is visible only to assigned members. Voice assets are owner-only.

## Retention and deletion
Define retention by data class before production. Provide export, correction and deletion for files, memory, transcripts, conversations and voice assets. Deletion should propagate to chunks, embeddings and derived indexes where feasible. Document backup expiry.

## External processing
Apply `approve_sensitive`. No private content to external LLM without explicit approval; restricted secrets prohibited. Do not train models on private content by default. Optional analytics/training requires separate opt-in.
