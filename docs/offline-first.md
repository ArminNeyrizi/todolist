# Daymark offline-first rollout

Issue #4 tracks the full scope. Issue #2 and PR #3 shipped a completion-only outbox for an open personal workspace. The next slice adds a standalone offline fallback for the signed-in dashboard.

## Offline fallback
- Activate **Offline on this device** while signed in, online, and on a trusted device. Use a separate passphrase (not your account password). The client never transmits it.
- Only a deliberately limited personal task projection is saved: task titles, dates, status and completion metadata. Indexed account IDs and encrypted ciphertext are local. Public service-worker caches only contain static shells and assets, never authenticated HTML or API data.
- The snapshot uses AES-GCM with a fresh IV, an independent salt per vault and a PBKDF2-derived key; it has no server recovery. Signing out locks the active local vault. Do not clear browser data while changes are pending.
- After configuration, reopen the dashboard offline and unlock the local task list. Non-recurring tasks can be checked/unchecked. On reconnection to the same account, the online dashboard flushes the existing owner-scoped completion outbox. The snapshot can be refreshed by re-opening the offline settings online with the same passphrase.
- This slice does not cache Notes or Review contents, team data, or session credentials. Full offline CRUD, team collaboration, time tracking and external integrations are not enabled by this change.

## Next synchronization slices
Expand by entity rather than serializing the entire organizer: allocate stable local IDs, persist operations and their base revisions, reject stale writes without losing the user's draft, and retain deletion tombstones and idempotency receipts. Verify network loss before and after the server commits, refresh, account switch, and permission changes. External calls still require connectivity and explicit authorization.
