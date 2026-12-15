# Windows Desktop Agent

Purpose: perform approved local operations while cloud services handle identity, planning, policy and coordination.

## Connection
Agent initiates outbound TLS connection; no inbound public remote-control port. Register each device. Use short-lived revocable credentials, command IDs, expiry, integrity protection and scope. Recheck authorization at execution time.

## MVP capabilities
Read/list and create/edit files within approved folders; open allowlisted applications; launch approved browser workflows; run narrow predefined developer commands inside approved project folders after approval.

## Restrictions
Standard user, not administrator. No unrestricted PowerShell/cmd in MVP. No credential store, browser cookie, password manager, private key or OS secret access. No path traversal outside allowed roots. No silent install, registry/system changes or privilege elevation. Show active status and provide pause/stop.

Use path canonicalization, symlink/junction checks, typed arguments, timeouts, output limits and safe working directories. Provide device revocation and activity history.
