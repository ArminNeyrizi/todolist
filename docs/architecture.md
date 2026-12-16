# Daymark architecture

Daymark is an API-first personal and team productivity workspace. Web, Android, Windows and future iOS applications are independent clients of the same FastAPI service, not separate databases.

```mermaid
flowchart LR
  W[Next.js web / PWA] --> B[Web session proxy]
  B --> A[FastAPI REST]
  D[Android Kotlin / Compose] --> A
  X[Windows C# / WinUI] --> A
  I[iOS Swift / SwiftUI] --> A
  E[External agents / MCP] --> A
  A --> N[(Neon PostgreSQL)]
  A --> P[Optional external providers]
```

| Boundary | Responsibility |
|---|---|
| Client | UI, navigation, local cache, locale, alarms, offline guest state |
| Web proxy | Web-only session cookies; forwards authenticated requests to FastAPI |
| FastAPI | Authentication, authorization, validation, recurrence, mutations, audit activity, integration scopes |
| PostgreSQL / Alembic | Durable shared state; migrations are owned by the backend |
| Native notification adapter | Scheduling, cancellation, permissions, sound, snooze using OS APIs |

Production web: https://todolist-hazel-eight-55.vercel.app. API: https://todolist-api-phi.vercel.app.

## Repository map

- `fastapi_backend/app/routes/`: domain REST endpoints; `todos.py`, `time.py`, `teams.py`, `team_work.py`, `integrations.py`.
- `fastapi_backend/app/models.py`, `team_models.py`: persistence; `alembic_migrations/versions/`: schema history.
- `nextjs-frontend/components/daymark/`: web screens, domain types, scheduling and state adapters. The web code is a reference implementation, **not** an API dependency.
- `docs/`: native-facing contract, data semantics, release and test requirements.

## Dependency and security rules

All clients use HTTPS to FastAPI. No database URL, database password, OAuth client secret, AI provider key or Telegram secret belongs in an app binary. A personal workspace is scoped to the current user; teams are scoped to active membership and role. Never merge guest, personal and team data without an explicit user action. A group is organizational, not a private permission boundary. API keys and MCP OAuth credentials have their own scopes and are not native login credentials.

Use the same domain rules across clients. Keep networking, persistence, notification scheduling and presentation separate. Do not copy web DOM/components into a native UI.
