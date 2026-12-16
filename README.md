# Daymark

A personal task workspace — built for clarity and focused work. Daymark is the working name for this project.

## Daymark 7.0

- Create independent, colored tags and use them before attaching them to tasks.
- GitHub OAuth sign-in, explicit identity linking and repository authorization; fine-grained token alternative.
- Browse and manage GitHub issues, comments, labels and assignees; import issues as linked personal tasks.
- [GitHub setup and API guide](docs/github.md).

## Daymark 6.0

- Always-visible task date, time, alarm (up to 24 hours before), and tags.
- Personal tag center across tasks, projects, habits, notes, goals, focus sessions, time blocks and logs; team-local tags for groups, projects, tasks and timesheets.
- Assigned team-task reminders, with browser notification permission and optional sound while the app runs.
- [Native client architecture](docs/architecture.md) · [API contract](docs/api-contract.md) · [Data and scheduling](docs/data-model.md) · [Android/Windows/iOS guide](docs/native-development.md) · [Testing and releases](docs/testing-release.md) · [OpenAPI JSON](docs/openapi.json).

## Daymark 4.0

- Today, inbox, upcoming and completed views, project lists and calendar
- Create, edit, complete, prioritize, search and delete tasks
- Custom projects, color, sections, progress, and favorites
- Kanban, weekly and monthly planner, priority matrix, reusable filters, bulk actions, and trash
- Task checklists, tags, recurring schedules, estimates, reminders while the app is open, and quick capture
- Habit tracking, measurable goals, notes, charts, and completion targets
- Custom focus timer and session records
- JSON backup and restore for local workspaces, CSV exports, and an installable PWA with an offline guest shell
- Responsive interface, light/dark themes, English and Persian (RTL)
- Local guest workspace with optional sample data; a separate, authenticated cloud workspace with FastAPI and PostgreSQL

## Professional time tracking and teamwork (v4)

- Personal time audit by custom date range, project, category, billable status and search; deep-work share, estimated versus recorded time, planning capacity, distractions and optional energy ratings; filtered CSV export. Personal stopwatch state persists in the same browser.
- Automatic planning respects configurable workdays, a daily planning budget and buffers between tasks. Manual plans remain flexible.
- Team timesheets: task-linked manual records and a server-persisted timer with start, pause, resume and stop. One active/paused team timer per account; time is capped at 24 hours per entry, recorded against its selected work date. Drafts are editable by the worker, then submitted, approved or returned with review notes. Administrators may approve records, including their own. Approved records are visible to team members; draft and submitted records are visible only to their worker and administrators.
- Weekly member capacity, workload by due task, split estimates for multiple assignees, approved estimate-vs-actual reports, billable minutes and filtered timesheet CSV.
- Team deadline calendar, task dependency links (cycle and tenant checks, visual blocked warning; not enforced as a completion lock), project discussion channels with posting, pinned messages and moderation. Discussions and team timesheets refresh while the app is open (20-second polling).
- Existing personal data stays private and is not included in team timesheets. No email or push delivery, payroll, invoicing, file attachment storage, private group permissions or WebSocket chat. Personal timer state is device-local; team timer state is server-side. Production has not been tested with a real multi-user browser session.

## Time management and team collaboration

- Daily hourly timeline, weekly schedule, task-linked time blocks, overlapping-slot warnings, repeating blocks, skipped occurrences, drag and drop, automatic priority-based scheduling and rescheduling of unfinished blocks.
- Configurable Pomodoro work, short and long breaks, cycle counts, auto-start, focus mode, session history, stopwatch, manual logs, daily time goals, planned-versus-tracked reports, time by project, CSV time reports and calendar ICS export.
- Independent time record storage with version checks for authenticated accounts; guest mode retains time data in the same browser.
- Teams and groups, shared projects, assignees, team board (to do, doing, review, done), checklist, priority, estimate, due date, comments, archive/restore and searchable task views.
- Team owner/admin/member/viewer permissions, ownership transfer, email-bound single-use invitation codes, membership management and activity history. Invitations are copied and shared manually; SMTP is not configured. Groups organize projects and people, but all team members can view team content.
- Shared team updates refresh every 20 seconds while the workspace is open, plus manual refresh. Task version checks reject conflicting writes. No background push service, private group memberships, file attachments, or WebSocket chat are included.

## Live applications

- [Daymark web](https://todolist-hazel-eight-55.vercel.app/)
- [FastAPI API reference](https://todolist-api-phi.vercel.app/docs)

## Stack

Next.js 16, React 19, TypeScript, Tailwind CSS, FastAPI, Pydantic, asynchronous SQLAlchemy, Alembic and PostgreSQL.

## Run locally

### Frontend (no database required for guest mode)

```sh
cd nextjs-frontend
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. Guest-mode tasks and projects stay in the current browser using localStorage.

### Authenticated workspace

Use a running PostgreSQL server (local PostgreSQL or a compatible hosted provider such as Neon). Copy `fastapi_backend/.env.example` to `fastapi_backend/.env`, set the database URL, replace all secret placeholders with unique random secrets, set the frontend URL, and restrict `CORS_ORIGINS` to your frontend's origin. Configure email separately to enable account recovery.

```sh
cd fastapi_backend
uv sync --frozen
uv run alembic upgrade head
uv run fastapi dev app/main.py
```

Copy `nextjs-frontend/.env.example` to `nextjs-frontend/.env.local` and set `API_BASE_URL` to the FastAPI server (for example, `http://localhost:8000`). Restart the frontend and create an account.

The cloud workspace uses authenticated, owner-scoped API endpoints under `/todos` and `/time`, plus membership-scoped endpoints under `/teams`. Database migrations `d3a4b9c76210` and `d4b6c8e90124` are additive. If deploying with a limited database role, grant it SELECT, INSERT, UPDATE, DELETE on the `dm_*` tables after running Alembic. FastAPI's interactive API docs are available at `/docs` when enabled. Cloud data is stored in an independent Neon PostgreSQL database. Guest data remains separate and is not automatically uploaded to the cloud. Native Android and Windows clients, background push notifications, email recovery, and offline cloud synchronization are not included in this release. The PWA is installable on supported devices.

## Foundation

Based on [Vinta Software's Next.js FastAPI Template](https://github.com/vintasoftware/nextjs-fastapi-template). See the [upstream documentation](https://vintasoftware.github.io/nextjs-fastapi-template/) for infrastructure and deployment instructions. The original license and template attribution are retained.
