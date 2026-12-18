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

## Task create, rename and move to trash (next slice)
On a supported browser with Web Locks, the unlocked offline view can create a basic task in Inbox, rename one existing task, or move an existing task to trash. A task accepts one pending CRUD edit at a time in this increment. Changes stay in a separate encrypted account-scoped journal, including after a close and reopen. A recovery conflict is shown rather than overwriting a newer title or trashing a changed task. Deletion in this view is reversible trash, not permanent deletion.

The API requires the authenticated owner, records a content-bound operation receipt and the mutation in one transaction, and replays previously accepted requests without recreating a removed task. PostgreSQL migration d7aa170214e1 is required before enabling the endpoint. Keep a test DB and preview separate from production. The browser refreshes its encrypted snapshot on successful reconnect so the next offline open sees server-confirmed changes.

## Existing tags on personal tasks (draft)
Refresh the encrypted offline copy while online before editing tags. The offline vault stores the same account's existing catalog IDs, names and colors with the task's current tag names. Existing catalog tags can be added or removed from a saved personal task, one pending change per task. A name from an older task that's no longer in the catalog remains visible but cannot be edited offline.

The journal sends a catalog UUID, expected membership, and intended membership. It does not create tags or reuse a new tag with the same name if an old one was deleted. The server checks authenticated ownership, catalog availability, and the expected membership before changing just that tag; other tags and task details are preserved. A conflicting change stays encrypted locally until the user resolves it; reconnecting under a different account locks the vault instead of uploading. The existing receipt transaction makes retries idempotent and adds no migration beyond the base offline draft stack.

Catalog editing, team tags, and assigning tags to a not-yet-synced new task still require an online step.
