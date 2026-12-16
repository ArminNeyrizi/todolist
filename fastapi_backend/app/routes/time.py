"""Per-user time blocks, tracking records, and focus preferences."""
from datetime import date, datetime
from typing import Annotated, Literal, Union
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models import TodoTask, TodoProject, User
from app.routes.todos import Color, Title
from app.team_models import TimeEntry, now
from app.users import current_active_user

router = APIRouter(tags=["time"])
Db = Annotated[AsyncSession, Depends(get_async_session)]
Actor = Annotated[User, Depends(current_active_user)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Block(Strict):
    kind: Literal["block"] = "block"
    title: Title
    date: date
    start: int = Field(ge=0, le=1439)
    duration: int = Field(ge=5, le=1440)
    color: Color = "blue"
    category: Literal["focus", "meeting", "personal", "break", "other"] = "focus"
    task_id: UUID | None = None
    repeat: Literal["none", "daily", "weekdays", "weekly"] = "none"
    until: date | None = None
    completed: list[date] = Field(default_factory=list, max_length=1000)
    skipped: list[date] = Field(default_factory=list, max_length=1000)
    notes: str = Field(default="", max_length=4000)
    remind: bool = False
    tags: list[Annotated[str, Field(min_length=1, max_length=40)]] = Field(default_factory=list, max_length=12)
    alarm_minutes: int | None = Field(default=None, ge=0, le=60)

    @model_validator(mode="after")
    def valid_interval(self):
        if self.start + self.duration > 1440 or (self.until and self.until < self.date):
            raise ValueError("Block must fit within its day and repeat end cannot precede start")
        return self


class Log(Strict):
    kind: Literal["log"] = "log"
    title: Title
    started: datetime
    minutes: int = Field(ge=1, le=720)
    method: Literal["manual", "stopwatch", "pomodoro"] = "manual"
    task_id: UUID | None = None
    project_id: UUID | None = None
    notes: str = Field(default="", max_length=4000)
    category: Literal["focus","meeting","admin","learning","personal","break","other"] = "other"
    tags: list[Annotated[str, Field(min_length=1, max_length=40)]] = Field(default_factory=list, max_length=12)
    billable: bool = False
    distractions: int = Field(default=0, ge=0, le=999)
    energy: int | None = Field(default=None, ge=1, le=5)


class Settings(Strict):
    kind: Literal["settings"] = "settings"
    workStart: int = Field(default=480, ge=0, le=1439)
    workEnd: int = Field(default=1200, ge=1, le=1440)
    focusGoal: int = Field(default=120, ge=5, le=720)
    workMinutes: int = Field(default=25, ge=1, le=120)
    shortBreak: int = Field(default=5, ge=1, le=60)
    longBreak: int = Field(default=15, ge=1, le=120)
    cycles: int = Field(default=4, ge=1, le=12)
    autoBreak: bool = False
    autoFocus: bool = False
    sound: bool = False
    reminderMinutes: int = Field(default=5, ge=0, le=60)
    defaultBlock: int = Field(default=30, ge=5, le=240)
    workDays: list[int] = Field(default_factory=lambda: [1,2,3,4,5], min_length=1, max_length=7)
    bufferMinutes: int = Field(default=0, ge=0, le=60)
    dailyPlanLimit: int = Field(default=720, ge=30, le=1440)

    @model_validator(mode="after")
    def valid_hours(self):
        if any(d < 0 or d > 6 for d in self.workDays) or len(set(self.workDays)) != len(self.workDays):
            raise ValueError("Invalid work days")
        if self.workEnd <= self.workStart:
            raise ValueError("End of day must follow start")
        return self


TimeData = Annotated[Union[Block, Log, Settings], Field(discriminator="kind")]


class EntryInput(Strict):
    id: UUID
    data: TimeData


class EntryUpdate(Strict):
    version: int = Field(ge=1)
    data: TimeData


def read(entry):
    return {"id": entry.id, "data": entry.data, "version": entry.version, "updated_at": entry.updated_at}


async def validate_links(db, user, data):
    if isinstance(data, (Block, Log)) and data.task_id:
        if not await db.scalar(select(TodoTask.id).where(TodoTask.id==data.task_id, TodoTask.user_id==user.id)):
            raise HTTPException(422, "Personal task not found")
    if isinstance(data, Log) and data.project_id:
        if not await db.scalar(select(TodoProject.id).where(TodoProject.id==data.project_id, TodoProject.user_id==user.id)):
            raise HTTPException(422, "Personal project not found")


async def get_owned(db, entry_id, user, lock=False):
    stmt = select(TimeEntry).where(TimeEntry.id==entry_id, TimeEntry.user_id==user.id)
    if lock:
        stmt = stmt.with_for_update()
    entry = await db.scalar(stmt)
    if not entry:
        raise HTTPException(404,"Time record not found")
    return entry


@router.get("")
async def list_entries(db: Db, user: Actor):
    rows = await db.scalars(select(TimeEntry).where(TimeEntry.user_id==user.id).order_by(TimeEntry.updated_at.desc()))
    return {"entries": [read(e) for e in rows], "user_id": user.id}


@router.post("", status_code=201)
async def create_entry(data: EntryInput, db: Db, user: Actor):
    await db.scalar(select(User.id).where(User.id==user.id).with_for_update())
    existing = await db.get(TimeEntry,data.id)
    if existing is not None:
        if existing.user_id == user.id and existing.data == data.data.model_dump(mode="json"):
            return read(existing)
        raise HTTPException(409,"Record already exists")
    await validate_links(db,user,data.data)
    count = await db.scalar(select(func.count()).select_from(TimeEntry).where(TimeEntry.user_id==user.id))
    if count >= 5000:
        raise HTTPException(409,"Time record limit reached")
    if data.data.kind == "settings" and await db.scalar(select(TimeEntry.id).where(TimeEntry.user_id==user.id,TimeEntry.kind=="settings")):
        raise HTTPException(409,"Settings already exist; refresh")
    entry=TimeEntry(id=data.id,user_id=user.id,kind=data.data.kind,data=data.data.model_dump(mode="json"))
    db.add(entry)
    await db.commit()
    return read(entry)


@router.put("/{entry_id}")
async def update_entry(entry_id: UUID,data: EntryUpdate,db: Db,user: Actor):
    entry = await get_owned(db,entry_id,user,True)
    if entry.version != data.version:
        raise HTTPException(409,"Record changed on another device")
    if entry.kind != data.data.kind:
        raise HTTPException(422,"Record type cannot change")
    # Existing historical task/project links survive personal task deletion.
    if entry.data.get("task_id") != getattr(data.data,"task_id",None) and entry.data.get("task_id") != str(getattr(data.data,"task_id",None)):
        await validate_links(db,user,data.data)
    elif isinstance(data.data, Log) and entry.data.get("project_id") != (str(data.data.project_id) if data.data.project_id else None):
        await validate_links(db,user,data.data)
    entry.data=data.data.model_dump(mode="json")
    entry.version+=1
    entry.updated_at=now()
    await db.commit()
    return read(entry)


@router.delete("/{entry_id}", status_code=204)
async def remove_entry(entry_id: UUID,db: Db,user: Actor):
    entry = await get_owned(db,entry_id,user,True)
    await db.delete(entry)
    await db.commit()
    return Response(status_code=204)
