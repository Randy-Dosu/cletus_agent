# Phase 5 — Windows Desktop App and Local Agent

## Goal
Let Cletus perform approved actions on the user's Windows computer without granting unrestricted remote control.

## Work packages
1. Build Windows desktop shell: chat, voice controls, uploads, task board, approvals and device status.
2. Implement local agent registration and device revocation.
3. Agent initiates outbound authenticated TLS connection; no inbound public remote-control port.
4. Run under standard user privileges.
5. Implement approved workspace roots and path canonicalization.
6. Add safe file listing, reading, creating and editing.
7. Add allowlisted app launch and approved browser automation.
8. Disable arbitrary shell in MVP; expose only predefined typed developer actions.
9. Add local action preview, timeouts, output limits, cancellation and audit.
10. Add visible pause, stop and emergency disconnect controls.

## Deliverables
Signed or securely packaged desktop build, local agent service/process, device management and initial file/app tools.

## Acceptance gate
Agent cannot escape approved folders, cannot access credential stores, cannot run arbitrary commands, cannot execute after revocation and stops on emergency pause. User can see what it is doing.

## Exit criteria
A user can ask Cletus to create/edit a file in an approved project folder, open an allowlisted app and verify the result.
