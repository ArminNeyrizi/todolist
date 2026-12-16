# Native API contract (v7)

**Base URL:** `https://todolist-api-phi.vercel.app`. Local: `http://localhost:8000`. Use the direct API, **not** the Next.js `/api/daymark` proxy.

Contract sources: [OpenAPI JSON](openapi.json), [live OpenAPI](https://todolist-api-phi.vercel.app/openapi.json), [interactive API](https://todolist-api-phi.vercel.app/docs), and [data model](data-model.md). Existing routes are unprefixed; `/connect/v1` is the integration API only. Some older team/time/integration responses have generic OpenAPI schemas; use the documented response shapes below and the server route implementation until these schemas are fully typed.

## Authentication

1. `POST /auth/register` JSON `{"email":"user@example.com","password":"..."}`.
2. `POST /auth/jwt/login` with `Content-Type: application/x-www-form-urlencoded`, fields `username=<email>&password=<password>`.
3. Login returns `{"access_token":"...","token_type":"bearer"}`. Use `Authorization: Bearer <access_token>` on every protected request.
4. `GET /users/me` gives the account ID and profile. Bearer JWT default lifetime is 3600 seconds. No native refresh endpoint is implemented; on expiry, prompt for sign-in, preserving unsent local work securely. Logout clears credentials, account-scoped caches and pending notifications. JWTs are not immediately revoked by client logout.
5. Password reset/verification routes appear in OpenAPI; delivery requires SMTP configuration.

Use Keychain / Keystore-protected storage / Windows Credential Locker for credentials; never log tokens or embed secrets in code.

For GitHub sign-in and issue integration, see [GitHub OAuth and API](github.md).

## Personal workspace

| Method | Path | Purpose |
|---|---|---|
| GET | /todos/workspace | `{tasks, projects, organizer}` |
| POST | /todos/tasks | Create task, server UUID |
| PUT | /todos/tasks/{id} | Replace task data |
| DELETE | /todos/tasks/{id} | Hard delete |
| POST / PUT / DELETE | /todos/projects or /todos/projects/{id} | Project CRUD |
| PUT | /todos/organizer | Replace organizer document; preserves independent catalog |
| GET / POST | /todos/tags | Read or create standalone tag |
| PUT / DELETE | /todos/tags/{id} | Change tag color or remove saved tag |

Task create example:

```json
{
  "title": "Review circuits",
  "description": "Chapters 1–3",
  "due_date": "2027-01-15",
  "priority": 2,
  "project_id": null,
  "completed": false,
  "details": {
    "tags": ["university", "exam"],
    "time": "09:30",
    "reminder": true,
    "reminder_minutes": 15,
    "estimate": 45,
    "repeat": "none"
  }
}
```

Response (201) contains the submitted data, server UUID `id`, nullable `completed_at`, and defaults for missing detail fields. On update submit the current writable fields including nested details, preserving tags, alarm offset, checklist, recurrence and trash. Do not send read-only fields `id`, `completed_at`. Setting `completed` creates the next occurrence for repeating tasks as appropriate; refetch workspace afterward. Soft trash is implemented by `details.trashed_at` on PUT; DELETE is permanent.

Project payload: `{"name":"University","color":"blue","details":{"tags":["study"],"description":"","sections":[],"starred":false}}`. Organizer contains `habits,goals,notes,sessions,filters,dailyGoal,dismissedReminders`; each nested record has a client-generated ID. Send a complete document to PUT, reading the latest state before a change.

## Personal time planning and tracking

- `GET /time` → `{"user_id":"uuid","entries":[{"id":"uuid","data":{...},"version":1,"updated_at":"..."}]}`.
- `POST /time` → send client-generated `id` (UUID) and `data`. Same UUID and identical payload can safely be retried; same UUID and different payload returns 409.
- `PUT /time/{id}` → send `{"version":1,"data":{...}}`. Use returned version for next update.
- `DELETE /time/{id}` → 204; no version precondition.

```json
{"id":"b4d785dd-0c5d-4c15-b489-b24e80e329cf","data":{"kind":"block","title":"Study","date":"2027-01-15","start":540,"duration":30,"remind":true,"alarm_minutes":5,"tags":["study"]}}
```

`data.kind` is `block`, `log` or `settings`. Logs use an ISO-8601 `started` timestamp and `minutes`; block starts are local minutes after midnight. See schema for recurrence, categories and limits. Settings are single-record per user.

## Team collaboration

- `GET /teams` → `{user_id,teams:[{id,name,description,role,created_at,archived}]}`; POST creates a team.
- `GET /teams/{team_id}` → `{team,user_id,members,groups,projects,tasks,activity}`.
- `POST /teams/{team_id}/groups`, `POST /teams/{team_id}/projects` and PUT by record ID. Both support `tags`; group `members` are user UUIDs, project `group_id` is nullable.
- `POST /teams/{team_id}/tasks` creates a shared task; PUT by task ID requires current `version`. Archive rather than delete shared tasks.
- `GET /teams/my-reminders` → `{reminders:[{id,team_id,team_name,title,due_date,due_time,alarm_minutes}]}`. Only current, assigned, non-archived, unfinished team tasks in a rolling UTC date window (today − 2 through today + 3) appear. Clients using longer local notification horizons should also reconcile team workspace data.
- `GET/POST /teams/{team_id}/tasks/{task_id}/comments`: GET array, POST `{"body":"..."}`.
- `GET/POST /teams/{team_id}/invites`, `POST /teams/join`, member roles and ownership transfer: use OpenAPI. Invite tokens are email-bound and one-time; sharing is manual.

Example team task body:

```json
{"title":"Review design","status":"todo","priority":2,"due_date":"2027-01-15","due_time":"14:00","alarm_minutes":15,"tags":["design","review"],"assignees":[]}
```

Response includes `id,version,created_by,created_at,updated_at,completed_at` plus writable fields. Alarm only reaches assigned users. For PUT, omit those read-only fields but include `version`. Due time is a floating local clock value; not an instant shared across time zones.

### Timesheets and discussions
- `GET /teams/{team_id}/work` returns visible work entries and capacity. POST creates manual log or timer via `start_timer`; `tags` supported. PUT uses latest version; server returns seconds, status, running_since, review metadata and version.
- `POST /teams/{team_id}/work/{id}/action` with `{action,version,note}`: pause, resume, stop, submit, approve, reject, reopen. Server enforces transitions.
- `PUT /teams/{team_id}/capacity/{member_id}`; `GET/POST /teams/{team_id}/messages` and pin/delete by ID.
- Owner/admin/member/viewer permissions are enforced server-side. Do not infer access from visibility of a button.

## Errors and synchronization

Success: 200/201 JSON; 204 has no body. 400 invalid operation, 401 expired/missing credentials, 403 forbidden, 404 absent or outside scope, 409 conflict/limit, 422 invalid payload with string or validation-error-array `detail`, 5xx service error. Handle all types, do not assume every response is JSON.

Use bounded retry with backoff for reads and transient errors. Do not retry non-idempotent creates automatically after ambiguous failures. Versioned mutations: on 409 refetch, show conflict and allow user-directed merge/retry. Personal tasks/projects and organizer are not versioned; refetch before edits and warn on stale data. There is no delta sync, general idempotency key, or real-time event stream today. Poll while active; native clients should refresh on foreground/resume and network recovery.
