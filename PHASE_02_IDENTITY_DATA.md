# Phase 2 — Identity, Tenancy and Data Foundation

## Goal
Build secure user identity, trusted-user access and private data storage.

## Work packages
1. Configure Supabase Auth and account recovery.
2. Define owner, trusted-user, workspace-member and service identities.
3. Implement invitation, acceptance, suspension and revocation.
4. Create workspace, membership, project and permission schema.
5. Implement RLS policies for every exposed table.
6. Create private Storage buckets and signed upload/download flows.
7. Implement audit events for login, permission, file and administrative actions.
8. Add MFA/passkey support where provider and platform support it.
9. Create export and deletion workflows.
10. Add cross-tenant, revoked-user and object-level authorization tests.

## Deliverables
Auth flows, user settings, workspace management, invitations, database migrations, RLS policies, private storage and audit viewer.

## Acceptance gate
A trusted user cannot access another user's private conversations, memory, files or voice assets. Revoked access stops working immediately or within a documented short revocation window. Service-role credentials never reach clients.

## Exit criteria
RLS and storage security tests pass in staging; restore procedure is tested.
