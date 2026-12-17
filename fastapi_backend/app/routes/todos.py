"""Authenticated Daymark workspace API; all records are scoped to the owner."""
from datetime import date, datetime, timezone, timedelta
from hashlib import sha256
import json
from calendar import monthrange
from typing import Literal
from uuid import UUID, uuid4
from unicodedata import normalize

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, AfterValidator, field_validator
from typing import Annotated
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models import TodoProject, TodoTask, TodoOrganizer, TodoOfflineReceipt, User
from app.users import current_active_user

router = APIRouter(tags=["todos"])
Color = Literal["blue", "violet", "orange", "green", "pink"]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)
]


Tag = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
]
TagList = Annotated[list[Tag], Field(max_length=12), AfterValidator(lambda tags: list(dict.fromkeys(tags)))]
ShortId = Annotated[str, StringConstraints(min_length=1, max_length=100)]
ShortText = Annotated[str, StringConstraints(max_length=240)]


class ChecklistItem(BaseModel):
    id: ShortId
    title: Title
    done: bool = False


class GitHubIssueRef(BaseModel):
    id: str = Field(pattern=r"^[0-9]{1,30}$")
    repository: str = Field(pattern=r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", max_length=200)
    number: int = Field(ge=1)
    url: str = Field(pattern=r"^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+$", max_length=300)


class TaskDetails(BaseModel):
    completion_version: str | None = None
    github_issue: GitHubIssueRef | None = None
    tags: TagList = Field(default_factory=list)
    checklist: list[ChecklistItem] = Field(default_factory=list, max_length=60)
    time: str = Field(default="", pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$|^$")
    estimate: int = Field(default=0, ge=0, le=720)
    repeat: Literal["none", "daily", "weekdays", "weekly", "monthly"] = "none"
    stage: Literal["todo", "doing"] = "todo"
    starred: bool = False
    section: str = Field(default="", max_length=80)
    reminder: bool = False
    reminder_minutes: int = Field(default=0, ge=0, le=1440)
    trashed_at: str | None = Field(default=None, max_length=60)
    created_at: str = Field(default="", max_length=60)
    source_task_id: str | None = Field(default=None, max_length=100)


class ProjectDetails(BaseModel):
    tags: TagList = Field(default_factory=list)
    description: str = Field(default="", max_length=4000)
    sections: list[Name] = Field(default_factory=list, max_length=30)
    starred: bool = False


class Habit(BaseModel):
    tags: TagList = Field(default_factory=list)
    id: ShortId
    title: Title
    color: Color
    days: list[date] = Field(max_length=5000)
    archived: bool = False


class Goal(BaseModel):
    tags: TagList = Field(default_factory=list)
    id: ShortId
    title: Title
    description: str = Field(max_length=4000)
    target: int = Field(ge=1, le=100000)
    progress: int = Field(ge=0, le=100000)
    due: str = Field(max_length=10)
    project_id: str | None = Field(max_length=100)


class Note(BaseModel):
    tags: TagList = Field(default_factory=list)
    id: ShortId
    title: ShortText
    body: str = Field(max_length=20000)
    updated: datetime
    pinned: bool = False


class FocusSession(BaseModel):
    tags: TagList = Field(default_factory=list)
    id: ShortId
    task_id: str | None = Field(max_length=100)
    title: ShortText
    minutes: int = Field(ge=1, le=720)
    finished: datetime


class SavedFilter(BaseModel):
    id: ShortId
    name: Name
    priority: int = Field(ge=0, le=4)
    tag: str = Field(max_length=40)
    project_id: str = Field(max_length=100)
    status: Literal["any", "open", "done", "doing"]
    due: Literal["any", "today", "overdue", "undated"]


class CatalogTagInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Tag
    color: Color = "blue"

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value):
        if not isinstance(value, str):
            return value
        name = normalize("NFC", value.strip().lstrip("#").strip())
        if "," in name or "،" in name:
            raise ValueError("A tag name cannot include commas")
        return name


class CatalogTag(CatalogTagInput):
    id: UUID


class OrganizerInput(BaseModel):
    tag_catalog: list[CatalogTag] = Field(default_factory=list, max_length=300)
    model_config = ConfigDict(extra="forbid")
    habits: list[Habit] = Field(default_factory=list, max_length=100)
    goals: list[Goal] = Field(default_factory=list, max_length=100)
    notes: list[Note] = Field(default_factory=list, max_length=300)
    sessions: list[FocusSession] = Field(default_factory=list, max_length=3000)
    filters: list[SavedFilter] = Field(default_factory=list, max_length=50)
    dailyGoal: int = Field(default=5, ge=1, le=100)
    dismissedReminders: list[Annotated[str, StringConstraints(max_length=300)]] = Field(
        default_factory=list, max_length=2000
    )


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Name
    color: Color = "blue"
    details: ProjectDetails = Field(default_factory=ProjectDetails)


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
    details: TaskDetails = Field(default_factory=TaskDetails)


class TaskRead(TaskInput):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    completed_at: datetime | None


def task_revision(task: TodoTask) -> str:
    payload = TaskRead.model_validate(task).model_dump(mode="json")
    return sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class WorkspaceRead(BaseModel):
    owner_id: UUID
    task_revisions: dict[UUID, str] = Field(default_factory=dict)
    tasks: list[TaskRead]
    projects: list[ProjectRead]
    organizer: OrganizerInput = Field(default_factory=OrganizerInput)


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
        select(TodoTask)
        .where(TodoTask.id == task_id, TodoTask.user_id == user_id)
        .with_for_update()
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
    organizer = await db.get(TodoOrganizer, user.id)
    task_rows = tasks.all()
    return WorkspaceRead(
        owner_id=user.id,
        task_revisions={t.id: task_revision(t) for t in task_rows},
        tasks=[TaskRead.model_validate(t) for t in task_rows],
        projects=[ProjectRead.model_validate(p) for p in projects],
        organizer=OrganizerInput.model_validate(organizer.data if organizer else {}),
    )


def validate_task_schedule(data: TaskInput):
    if data.details.reminder and (not data.due_date or not data.details.time):
        raise HTTPException(422, "A task reminder requires a date and time")


@router.post("/tasks", response_model=TaskRead, status_code=201)
async def create_task(
    data: TaskInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    validate_task_schedule(data)
    if data.project_id:
        await owned_project(db, user.id, data.project_id)
    task = TodoTask(
        **data.model_dump(exclude={"details": {"completion_version"}}),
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
    validate_task_schedule(data)
    if data.project_id:
        await owned_project(db, user.id, data.project_id)
    was_completed = task.completed
    prior_version = (task.details or {}).get("completion_version")
    if "completion_version" in data.details.model_fields_set and data.details.completion_version != prior_version:
        raise HTTPException(409, "Task completion changed; reload before saving")
    if task.completed != data.completed:
        task.completed_at = datetime.now(timezone.utc) if data.completed else None
    for key, value in data.model_dump().items():
        if key == "details" and "details" not in data.model_fields_set:
            continue
        if key == "details" and "github_issue" not in data.details.model_fields_set:
            value["github_issue"] = (task.details or {}).get("github_issue")
        setattr(task, key, value)
    task.details = {**(task.details or {}), "completion_version": str(uuid4()) if was_completed != task.completed else prior_version}
    await add_recurrence_if_needed(db, user.id, task, was_completed)
    await db.commit()
    await db.refresh(task)
    return task


class CompletionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    owner_id: UUID
    completed: bool
    base_version: UUID | None
    mutation_id: UUID


@router.patch("/tasks/{task_id}/completion", response_model=TaskRead)
async def set_task_completion(
    task_id: UUID,
    data: CompletionInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    if data.owner_id != user.id:
        raise HTTPException(403, "Pending change belongs to another account")
    task = await owned_task(db, user.id, task_id)
    details = TaskDetails.model_validate(task.details or {})
    if details.trashed_at:
        raise HTTPException(409, "Task is in trash")
    mutation = str(data.mutation_id)
    if details.completion_version == mutation and task.completed == data.completed:
        return task
    base = str(data.base_version) if data.base_version else None
    if details.completion_version != base or details.completion_version == mutation:
        raise HTTPException(409, "Completion has changed on the server")
    was_completed = task.completed
    if was_completed != data.completed:
        task.completed_at = datetime.now(timezone.utc) if data.completed else None
    task.completed = data.completed
    task.details = {**(task.details or {}), "completion_version": mutation}
    await add_recurrence_if_needed(db, user.id, task, was_completed)
    await db.commit()
    await db.refresh(task)
    return task


async def add_recurrence_if_needed(db: AsyncSession, user_id: UUID, task: TodoTask, was_completed: bool):
    details = TaskDetails.model_validate(task.details or {})
    if (
        not was_completed
        and task.completed
        and details.repeat != "none"
        and not details.trashed_at
    ):
        successor = await db.scalar(
            select(TodoTask.id)
            .where(
                TodoTask.user_id == user_id,
                TodoTask.details["source_task_id"].as_string() == str(task.id),
            )
            .limit(1)
        )
        if successor is None:
            base = task.due_date or datetime.now(timezone.utc).date()
            if details.repeat == "monthly":
                year, month = (
                    (base.year + 1, 1)
                    if base.month == 12
                    else (base.year, base.month + 1)
                )
                next_date = date(year, month, min(base.day, monthrange(year, month)[1]))
            else:
                next_date = base + timedelta(
                    days=7 if details.repeat == "weekly" else 1
                )
                while details.repeat == "weekdays" and next_date.weekday() >= 5:
                    next_date += timedelta(days=1)
            next_details = details.model_dump()
            next_details.update(
                stage="todo",
                source_task_id=str(task.id),
                github_issue=None,
                completion_version=None,
                created_at=datetime.now(timezone.utc).isoformat(),
            )
            next_details["checklist"] = [
                {**item, "done": False} for item in next_details["checklist"]
            ]
            db.add(
                TodoTask(
                    user_id=user_id,
                    title=task.title,
                    description=task.description,
                    project_id=task.project_id,
                    priority=task.priority,
                    due_date=next_date,
                    completed=False,
                    details=next_details,
                )
            )


class OfflineEditableFields(BaseModel):
    # Omitted fields are left alone. Null explicitly clears only date/project.
    model_config = ConfigDict(extra="forbid")
    title: Title | None = None
    description: str | None = Field(default=None, max_length=4000)
    due_date: date | None = None
    priority: int | None = Field(default=None, ge=1, le=4, strict=True)
    project_id: UUID | None = None

    @field_validator("title", "description", "priority")
    @classmethod
    def validate_non_nullable(cls, value):
        if value is None:
            raise ValueError("This field cannot be cleared")
        return value


class OfflineOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    owner_id: UUID
    operation_id: UUID
    task_id: UUID
    action: Literal["create", "rename", "trash", "edit", "tag"]
    title: Title | None = None
    expected_title: Title | None = None
    base_revision: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    changes: OfflineEditableFields | None = None
    expected: OfflineEditableFields | None = None
    tag_id: UUID | None = None
    tagged: bool | None = Field(default=None, strict=True)
    expected_tagged: bool | None = Field(default=None, strict=True)

    def fingerprint(self) -> str:
        # Keep deployed create/rename/trash receipts replayable across versions.
        if self.action not in {"edit", "tag"}:
            serial = self.model_dump_json(
                exclude={"changes", "expected", "tag_id", "tagged", "expected_tagged"}
            )
        else:
            serial = json.dumps(self.model_dump(mode="json", exclude_unset=True), sort_keys=True, separators=(",", ":"))
        return sha256(serial.encode()).hexdigest()


def offline_edit_fields(data: OfflineOperation) -> tuple[dict, dict]:
    if any(field in data.model_fields_set for field in ("title", "expected_title", "base_revision")):
        raise HTTPException(422, "Edit does not accept legacy operation fields")
    if data.changes is None or data.expected is None:
        raise HTTPException(422, "Edit requires new and expected values")
    changes = data.changes.model_dump(exclude_unset=True)
    expected = data.expected.model_dump(exclude_unset=True)
    if not changes or changes.keys() != expected.keys() or any(changes[k] == expected[k] for k in changes):
        raise HTTPException(422, "Edit requires matching, changed fields")
    return changes, expected


@router.post("/offline/task-operations")
async def offline_task_operation(
    data: OfflineOperation,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    if data.owner_id != user.id:
        raise HTTPException(403, "Pending change belongs to another account")
    # Serialize retries for the account on PostgreSQL; keep receipt and change
    # in the same transaction. The receipt survives subsequent task deletion.
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    if data.action != "edit" and {"changes", "expected"} & data.model_fields_set:
        raise HTTPException(422, "Unexpected edit fields")
    tag_fields = {"tag_id", "tagged", "expected_tagged"}
    if data.action == "tag":
        if ({"title", "expected_title", "base_revision"} & data.model_fields_set or
                data.tag_id is None or data.tagged is None or data.expected_tagged is None or
                data.tagged == data.expected_tagged):
            raise HTTPException(422, "Tag operation requires a catalog ID and changed membership")
    elif tag_fields & data.model_fields_set:
        raise HTTPException(422, "Unexpected tag fields")
    fingerprint = data.fingerprint()
    receipt = await db.get(TodoOfflineReceipt, (user.id, data.operation_id))
    if receipt is not None:
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, "Operation ID has different content")
        return {"applied": True, "replayed": True}
    if data.action == "create":
        if data.title is None or data.expected_title is not None or data.base_revision is not None:
            raise HTTPException(422, "Create requires only the new title")
        if await db.get(TodoTask, data.task_id) is not None:
            raise HTTPException(409, "Task ID already exists")
        db.add(TodoTask(
            id=data.task_id, user_id=user.id, title=data.title, description="",
            priority=4, completed=False, details={}
        ))
    else:
        changes, expected = offline_edit_fields(data) if data.action == "edit" else ({}, {})
        target_project = changes.get("project_id")
        if target_project is not None:
            # Protect the new parent from concurrent deletion until commit.
            parent = await db.scalar(select(TodoProject.id).where(
                TodoProject.id == target_project, TodoProject.user_id == user.id
            ).with_for_update(read=True, key_share=True))
            if parent is None:
                raise HTTPException(404, "Project not found")
        task = await owned_task(db, user.id, data.task_id)
        details = TaskDetails.model_validate(task.details or {})
        if details.trashed_at:
            raise HTTPException(409, "Task is in trash")
        if data.action == "edit":
            mismatches = [field for field in expected if getattr(task, field) != expected[field]]
            if mismatches:
                raise HTTPException(409, {"code": "task_fields_changed", "fields": mismatches})
            # These dependencies are not editable in this slice. Keep them intact
            # and leave the entire draft pending rather than silently dropping data.
            if "due_date" in changes and details.reminder and not changes["due_date"]:
                raise HTTPException(409, {"code": "date_required_by_reminder", "fields": ["due_date"]})
            if "project_id" in changes and details.section:
                raise HTTPException(409, {"code": "project_has_section", "fields": ["project_id"]})
            for field, value in changes.items():
                setattr(task, field, value)
        elif data.action == "tag":
            # Online catalog writes and this journal share the owner lock. Match
            # IDs rather than names so a deleted/recreated tag cannot be resurrected.
            organizer = await db.get(TodoOrganizer, user.id)
            catalog = OrganizerInput.model_validate(organizer.data if organizer else {}).tag_catalog
            tag = next((entry for entry in catalog if entry.id == data.tag_id), None)
            if tag is None:
                raise HTTPException(409, {"code": "tag_unavailable"})
            if (tag.name in details.tags) != data.expected_tagged:
                raise HTTPException(409, {"code": "task_tag_changed"})
            if data.tagged and len(details.tags) >= 12:
                raise HTTPException(409, {"code": "task_tag_limit"})
            tags = [*details.tags, tag.name] if data.tagged else [
                name for name in details.tags if name != tag.name
            ]
            # Keep unrelated tags and raw detail fields untouched.
            task.details = {**(task.details or {}), "tags": tags}
        elif data.action == "rename":
            if data.title is None or data.expected_title is None or data.base_revision is not None:
                raise HTTPException(422, "Rename requires the old and new titles")
            if task.title != data.expected_title:
                raise HTTPException(409, "Task title changed on another device")
            task.title = data.title
        else:
            if data.base_revision is None or data.title is not None or data.expected_title is not None:
                raise HTTPException(422, "Move to trash requires the task revision")
            if task_revision(task) != data.base_revision:
                raise HTTPException(409, "Task changed on another device")
            task.details = {**(task.details or {}), "trashed_at": datetime.now(timezone.utc).isoformat()}
    db.add(TodoOfflineReceipt(user_id=user.id,operation_id=data.operation_id,fingerprint=fingerprint))
    await db.commit()
    return {"applied": True, "replayed": False}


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
    if "details" in data.model_fields_set:
        project.details = data.details.model_dump()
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


@router.put("/organizer", response_model=OrganizerInput)
async def save_organizer(
    data: OrganizerInput,
    db: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
):
    for goal in data.goals:
        if goal.progress > goal.target:
            raise HTTPException(422, "Goal progress exceeds target")
    # Catalog is independently managed; never overwrite it with an older client snapshot.
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    organizer = await db.get(TodoOrganizer, user.id)
    data.tag_catalog = OrganizerInput.model_validate(organizer.data if organizer else {}).tag_catalog
    payload = data.model_dump(mode="json")
    if organizer is None:
        db.add(TodoOrganizer(user_id=user.id, data=payload))
    else:
        organizer.data = payload
    await db.commit()
    return data


async def catalog_locked(db, user):
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    row = await db.get(TodoOrganizer, user.id)
    data = OrganizerInput.model_validate(row.data if row else {})
    if row is None:
        row = TodoOrganizer(user_id=user.id, data={})
        db.add(row)
    return row, data


@router.get("/tags", response_model=list[CatalogTag])
async def list_catalog_tags(db: AsyncSession = Depends(get_async_session),
                            user: User = Depends(current_active_user)):
    row = await db.get(TodoOrganizer, user.id)
    return OrganizerInput.model_validate(row.data if row else {}).tag_catalog


@router.post("/tags", response_model=CatalogTag, status_code=201)
async def create_catalog_tag(data: CatalogTagInput, db: AsyncSession = Depends(get_async_session),
                             user: User = Depends(current_active_user)):
    row, organizer = await catalog_locked(db, user)
    if any(t.name == data.name for t in organizer.tag_catalog):
        raise HTTPException(409, "Tag already exists")
    if len(organizer.tag_catalog) >= 300:
        raise HTTPException(409, "Tag library limit reached")
    tag = CatalogTag(id=uuid4(), **data.model_dump())
    organizer.tag_catalog.append(tag)
    row.data = organizer.model_dump(mode="json")
    await db.commit()
    return tag


@router.put("/tags/{tag_id}", response_model=CatalogTag)
async def update_catalog_tag(tag_id: UUID, data: CatalogTagInput,
                             db: AsyncSession = Depends(get_async_session),
                             user: User = Depends(current_active_user)):
    row, organizer = await catalog_locked(db, user)
    tag = next((t for t in organizer.tag_catalog if t.id == tag_id), None)
    if tag is None:
        raise HTTPException(404, "Tag not found")
    if tag.name != data.name:
        raise HTTPException(422, "Tag names are stable; create a new tag instead")
    tag.color = data.color
    row.data = organizer.model_dump(mode="json")
    await db.commit()
    return tag


@router.delete("/tags/{tag_id}", status_code=204)
async def delete_catalog_tag(tag_id: UUID, db: AsyncSession = Depends(get_async_session),
                             user: User = Depends(current_active_user)):
    row, organizer = await catalog_locked(db, user)
    if not any(t.id == tag_id for t in organizer.tag_catalog):
        raise HTTPException(404, "Tag not found")
    organizer.tag_catalog = [t for t in organizer.tag_catalog if t.id != tag_id]
    row.data = organizer.model_dump(mode="json")
    await db.commit()
    return Response(status_code=204)
