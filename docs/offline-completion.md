# Personal task completion on an unreliable connection

After the signed-in workspace has loaded, a checkbox action writes only the task ID, completion state, account ID, operation ID and predecessor version to the account-specific browser outbox before updating the display. Retry runs while the app is open. The completion endpoint does not replace a task's title, schedule, or notes. It checks owner and predecessor version, and retries of the last applied operation are harmless. Conflicts stop that task's queue; the user can explicitly discard the conflicting sequence and reload the server value.

This first slice does not cache authenticated HTML or API payloads, does not cold-start or refresh a signed-in workspace while offline, and does not apply to recurring or team tasks. If the tab is closed, only the operation is retained; reopen and sign in when online to continue. Clearing site data removes pending operations.
