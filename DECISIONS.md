# Architecture Decision Records

1. Private by default; owner controls disclosure and access.
2. External LLM policy is `approve_sensitive`: public/non-sensitive automatic to approved providers; sensitive requires explicit approval; restricted secrets never sent; unknown is sensitive.
3. Supabase cloud backend for Auth, Postgres and Storage; acknowledge cloud processing.
4. Windows desktop + web initially, cloud backend and outbound-connected local Windows agent; mobile later.
5. External LLMs only initially; no local model runtime.
6. Free/open-source preferred; paid services require cost review and owner acceptance.
7. Voice cloning limited to owner's own voice with consent and protected storage.
8. Separate trusted-user accounts with granular permissions and shared projects; owner retains authority.
9. Official APIs first; authorized browser/desktop automation fallback.
