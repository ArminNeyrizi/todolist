import logging

from fastapi import Depends, FastAPI, HTTPException
from fastapi_pagination import add_pagination
from .schemas import UserCreate, UserRead, UserUpdate
from .users import auth_backend, fastapi_users, AUTH_URL_PATH
from fastapi.middleware.cors import CORSMiddleware
from .utils import simple_generate_unique_route_id
from app.routes.items import router as items_router
from app.routes.todos import router as todos_router
from app.routes.teams import router as teams_router
from app.routes.time import router as time_router
from app.routes.team_work import router as team_work_router
from app.routes.integrations import router as integrations_router
from app.routes.github import router as github_router
from app.routes.github_auth import router as github_auth_router
from app.config import settings
from app.database import get_async_session
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

app = FastAPI(
    title="Daymark API",
    version="7.0.0",
    generate_unique_id_function=simple_generate_unique_route_id,
    openapi_url=settings.OPENAPI_URL,
)

# Middleware for CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include authentication and user management routes
app.include_router(
    fastapi_users.get_auth_router(auth_backend),
    prefix=f"/{AUTH_URL_PATH}/jwt",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_register_router(UserRead, UserCreate),
    prefix=f"/{AUTH_URL_PATH}",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_reset_password_router(),
    prefix=f"/{AUTH_URL_PATH}",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_verify_router(UserRead),
    prefix=f"/{AUTH_URL_PATH}",
    tags=["auth"],
)
app.include_router(
    fastapi_users.get_users_router(UserRead, UserUpdate),
    prefix="/users",
    tags=["users"],
)

# Include items routes
app.include_router(items_router, prefix="/items")
app.include_router(todos_router, prefix="/todos")
app.include_router(teams_router, prefix="/teams")
app.include_router(time_router, prefix="/time")
app.include_router(team_work_router, prefix="/teams")
app.include_router(integrations_router)
app.include_router(github_router)
app.include_router(github_auth_router)
add_pagination(app)

@app.get("/", tags=["system"])
async def api_root():
    return {"name": "Daymark API", "version": "7.0.0", "docs": "/docs"}


@app.get("/health", tags=["system"])
async def health(db: AsyncSession = Depends(get_async_session)):
    try:
        await db.execute(text('SELECT 1 FROM todo_organizers LIMIT 1'))
        await db.execute(text('SELECT 1 FROM dm_teams LIMIT 1'))
        await db.execute(text('SELECT 1 FROM dm_time_entries LIMIT 1'))
        await db.execute(text('SELECT tags FROM dm_team_work_logs LIMIT 1'))
        await db.execute(text('SELECT 1 FROM dm_integrations LIMIT 1'))
        await db.execute(text('SELECT due_time, alarm_minutes FROM dm_team_tasks LIMIT 1'))
    except Exception as exc:
        original = getattr(exc, "orig", exc)
        logging.getLogger("daymark").error("Database health check failed: %s / %s / %s", type(exc).__name__, type(original).__name__, getattr(original, "sqlstate", None))
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {"status": "ok", "database": "ok"}
