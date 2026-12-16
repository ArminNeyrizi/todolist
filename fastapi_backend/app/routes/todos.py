"""Authenticated Daymark workspace API; all records are scoped to the owner."""
from datetime import date, datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing import Annotated
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models import TodoProject, TodoTask, User
from app.users import current_active_user

router = APIRouter(tags=["todos"])
Color = Literal["blue", "violet", "orange", "green", "pink"]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)
]


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Name
    color: Color = "blue"


class ProjectRead(ProjectInput):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class TaskInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Title
    description: str = Field(default="", max_length=4000)
    due_date: date | None = None
    priority: int = Field(default=4, ge=1, le=4)
    project_id: UUID | None = None
    completed: bool = False


class TaskRead(TaskInput):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    completed_at: datetime | None


class WorkspaceRead(BaseModel):
    tasks: list[TaskRead]
    projects: list[ProjectRead]


async def owned_project(db: AsyncSession, user_id: UUID, project_id: UUID):
    result = await db.execute(
        select(TodoProject).where(
            TodoProject.id == project_id, TodoProject.user_id == user_id
        )
    )
    project = result.scalar_one_or_none()
    if project is None:
        raise HTTPException(404, "Project not found")
    return project


async def owned_task(db: AsyncSession, user_id: UUID, task_id: UUID):
    result = await db.execute(
        select(TodoTask).where(TodoTask.id == task_id, TodoTask.user_id == user_id)
    )
    task = result.scalar_one_or_none()
    if task is None:
        raise HTTPException(404, "Task not found")
    return task


@router.get("/workspace", response_model=WorkspaceRead)
async def workspace(
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    tasks = await db.scalars(
        select(TodoTask)
        .where(TodoTask.user_id == user.id)
        .order_by(TodoTask.created_at)
    )
    projects = await db.scalars(
        select(TodoProject)
        .where(TodoProject.user_id == user.id)
        .order_by(TodoProject.name)
    )
    return WorkspaceRead(
        tasks=[TaskRead.model_validate(t) for t in tasks],
        projects=[ProjectRead.model_validate(p) for p in projects],
    )


@router.post("/tasks", response_model=TaskRead, status_code=201)
async def create_task(
    data: TaskInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    if data.project_id:
        await owned_project(db, user.id, data.project_id)
    task = TodoTask(
        **data.model_dump(),
        user_id=user.id,
        completed_at=datetime.now(timezone.utc) if data.completed else None,
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return task


@router.put("/tasks/{task_id}", response_model=TaskRead)
async def update_task(
    task_id: UUID,
    data: TaskInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    task = await owned_task(db, user.id, task_id)
    if data.project_id:
        await owned_project(db, user.id, data.project_id)
    if task.completed != data.completed:
        task.completed_at = datetime.now(timezone.utc) if data.completed else None
    for key, value in data.model_dump().items():
        setattr(task, key, value)
    await db.commit()
    await db.refresh(task)
    return task


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(
    task_id: UUID,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    task = await owned_task(db, user.id, task_id)
    await db.delete(task)
    await db.commit()
    return Response(status_code=204)


@router.post("/projects", response_model=ProjectRead, status_code=201)
async def create_project(
    data: ProjectInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    project = TodoProject(**data.model_dump(), user_id=user.id)
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project


@router.put("/projects/{project_id}", response_model=ProjectRead)
async def update_project(
    project_id: UUID,
    data: ProjectInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    project = await owned_project(db, user.id, project_id)
    project.name, project.color = data.name, data.color
    await db.commit()
    await db.refresh(project)
    return project


@router.delete("/projects/{project_id}", status_code=204)
async def delete_project(
    project_id: UUID,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    project = await owned_project(db, user.id, project_id)
    await db.execute(
        update(TodoTask)
        .where(TodoTask.user_id == user.id, TodoTask.project_id == project_id)
        .values(project_id=None)
    )
    await db.delete(project)
    await db.commit()
    return Response(status_code=204)
