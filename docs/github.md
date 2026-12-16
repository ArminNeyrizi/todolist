# GitHub integration and OAuth

Daymark 7 connects each authenticated user to GitHub independently. It never uses the application owner's GitHub credentials for other users.

## Configure production once

1. Open [GitHub OAuth Apps](https://github.com/settings/applications/new). Register an OAuth App with:
   - **Application name:** Daymark
   - **Homepage:** `https://todolist-hazel-eight-55.vercel.app`
   - **Authorization callback URL:** `https://todolist-hazel-eight-55.vercel.app/api/auth/github/callback`
   - **Description:** Personal productivity workspace; sign in and manage your authorized GitHub issues.
2. Generate a client secret. In the **todolist-api** Vercel project, set encrypted/sensitive production environment variables `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Do not commit credentials, send them in chat or expose them to the Next.js browser bundle. Ensure `FRONTEND_URL` matches the registered homepage.
3. Redeploy the backend and check `GET /auth/github/status` gives `{"configured":true}`. Open the web login page and authorize a test account. Existing email/password accounts should sign in normally and link GitHub from the GitHub Issues screen.
4. For local testing, use a separate OAuth app with callback `http://localhost:3000/api/auth/github/callback` and matching backend configuration.

## Permission model

The main GitHub sign-in option explicitly requests `read:user user:email repo`. The user sees the GitHub consent screen; the repo scope is broad read/write access to public and private repositories the user can authorize. Organization approval, SSO policies, user roles and revoked credentials can limit access. A sign-in-only option requests only `read:user user:email` and stores no repository token. Fine-grained PAT connection (selected repositories and Issues read/write) is also supported. No account administration, member management, SSH key, repo deletion, or arbitrary shell access is exposed. Daymark currently implements Issue features, not every GitHub API functionality. For narrower production permissions, migrate to a GitHub App with explicit installation and Issues access.

OAuth uses an expiring single-use state, PKCE S256, a browser HttpOnly state cookie, server-only token exchange, stable GitHub numeric account identity, verified email for new account creation, and Daymark JWT. Email matches never silently link to existing accounts. Existing accounts must explicitly authenticate before linking. GitHub tokens are encrypted via the existing encryption adapter, never returned to the frontend. The backend records the authorized profile and scopes; expiry requires reconnect. Disconnect removes the stored repository credential but keeps the login identity; users can revoke the OAuth app or PAT on GitHub as well. Already imported tasks remain local to the account.

## Native-facing REST contract

Authentication endpoints:
- `GET /auth/github/status`: configuration status.
- `POST /auth/github/start` body `{"access":"repositories"}` or `{"access":"identity"}`: returns provider URL and state. For account linking, use authenticated `POST /auth/github/link`.
- `POST /auth/github/exchange` body `{state,code}` exchanges single-use grant for a Daymark bearer JWT, not a GitHub token. The production callback currently uses the web BFF to bind the returned state to the initiating browser; native clients should use the system browser and an approved app-link/callback exchange architecture, never ship the OAuth client secret. Native-specific redirects and handoff are not yet implemented.

All issue endpoints require Daymark authentication. Base `/integrations/github`:
- `GET /account`: connection metadata; `POST /connect`: optional fine-grained PAT; `DELETE /integrations/providers/github`: disconnect.
- `GET /repositories?page=1`: 50 accessible repositories per page.
- `GET /issues?owner=...&repo=...&state=open&page=1`: 50 upstream records per page, excluding PRs, paginated via has_more.
- `POST /issues`: owner, repo, title, body, labels (GitHub-existing names), assignees (GitHub logins).
- `PUT /issues`: owner, repo, number plus selected mutable fields: title, body, state, labels, assignees.
- `GET /comments?owner=...&repo=...&number=...&page=1`; `POST /comments`: owner, repo, number, body.
- `POST /import`: owner, repo, number, optional project_id; creates a personal task with tags, source URL and stable GitHub issue ID. Repeated import returns existing task. The import is a snapshot, not continuous bidirectional sync; subsequent issue and task changes remain independent.
- GitHub rate limiting, denied permissions, missing resources and expired tokens surface clear errors. Search filters loaded issue page locally. GitHub can ignore labels/assignees depending on permission; returned state is authoritative.

See [OpenAPI](openapi.json) for request/response types. No GitHub token is included in backup/export or returned via the API. Use test accounts/repositories for verification; do not make test changes to user repositories.

## References
- [GitHub OAuth authorization flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
- [OAuth scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)
- [Issue REST API](https://docs.github.com/en/rest/issues/issues)
