# Daymark

A personal task workspace — built for clarity and focused work. Daymark is the working name for this project.

## Daymark 2.0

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

The cloud workspace uses authenticated, owner-scoped API endpoints under `/todos`. FastAPI's interactive API docs are available at `/docs` when enabled. Cloud data is stored in an independent Neon PostgreSQL database. Guest data remains separate and is not automatically uploaded to the cloud. Native Android and Windows clients, background push notifications, email recovery, and offline cloud synchronization are not included in this release. The PWA is installable on supported devices.

## Foundation

Based on [Vinta Software's Next.js FastAPI Template](https://github.com/vintasoftware/nextjs-fastapi-template). See the [upstream documentation](https://vintasoftware.github.io/nextjs-fastapi-template/) for infrastructure and deployment instructions. The original license and template attribution are retained.
