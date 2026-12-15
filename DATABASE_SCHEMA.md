# Logical Supabase Database Schema

Logical baseline; final SQL, indexes and policies are implementation work.

## Tables
- `profiles`: auth user ID, display name, language, timezone.
- `workspaces`: owner, name, settings.
- `workspace_members`: workspace, user, role, status, inviter.
- `permissions`: subject, resource, action, scope, grantor, expiry/revocation.
- `projects` and `project_members`: shared workspaces and membership.
- `conversations` and `messages`: owner, visibility, content reference, classification.
- `tasks` and `task_steps`: plan, assignee, status, dependencies, tool, risk, approval, result.
- `approvals`: requester, approver, action hash, destination, data summary, status, expiry.
- `files` and `file_chunks`: storage path, owner/project, MIME, size, classification, scan status, extracted chunks/embeddings.
- `memory_items`: user/project scope, type, content reference, source, confidence, expiry/deletion.
- `integrations`: provider, scopes, credential reference, status/revocation.
- `devices`: user, platform, device credential reference, status/revocation.
- `voice_assets`: owner, storage path, consent record, purpose, status/deletion.
- `audit_events`: actor, device, event, target, policy decision, approval and outcome.

## RLS and storage
Enable RLS on every exposed table. Members see only authorized workspace/project resources. Personal memory and conversations remain private. Voice assets owner-only. Audit records immutable to clients. Service-role keys stay server-side. Use private buckets for uploads, artifacts, project knowledge, audio and owner voice assets. Test cross-tenant and revoked access.
