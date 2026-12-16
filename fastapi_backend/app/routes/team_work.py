"""Shared timesheets, durable timers, capacity and project discussion."""
from datetime import date, datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from pydantic import Field
from sqlalchemy import select, func

from app.models import User
from app.routes.todos import Title, TagList
from app.routes.teams import Actor, Db, Strict, CommentInput, ADMIN, EDIT, access, entity, record, values
from app.team_models import TeamWorkLog, TeamCapacity, TeamMessage, TeamMember, TeamTask, TeamProject, now

router = APIRouter(tags=["team work"])
Category = Literal["focus", "meeting", "admin", "learning", "other"]


class WorkInput(Strict):
    title: Title
    task_id: UUID | None = None
    work_date: date
    minutes: int = Field(default=0, ge=0, le=1440)
    category: Category = "focus"
    billable: bool = False
    notes: str = Field(default="", max_length=4000)
    tags: TagList = Field(default_factory=list)
    start_timer: bool = False


class WorkUpdate(WorkInput):
    version: int = Field(ge=1)


class Action(Strict):
    action: Literal["pause","resume","stop","submit","approve","reject","reopen"]
    version: int = Field(ge=1)
    note: str = Field(default="", max_length=1000)


class Capacity(Strict):
    minutes: int = Field(ge=0, le=10080)


class MessageInput(CommentInput):
    project_id: UUID | None = None


class MessagePin(Strict):
    pinned: bool


def work_read(row):
    return values(row, "id user_id task_id title work_date seconds running_since status category billable notes tags review_note reviewer_id version created_at updated_at")


def message_read(row):
    return values(row, "id project_id user_id body pinned created_at")


def delta_seconds(dt: datetime) -> int:
    return max(0, int((now() - (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))).total_seconds()))


async def valid_task(db, team_id, task_id):
    if task_id:
        await entity(db, TeamTask, team_id, task_id)


async def active_elsewhere(db, user, exclude=None):
    query = select(TeamWorkLog.id).where(TeamWorkLog.user_id == user.id,
                                         TeamWorkLog.status.in_(["active", "paused"]))
    if exclude:
        query = query.where(TeamWorkLog.id != exclude)
    if await db.scalar(query.limit(1)):
        raise HTTPException(409, "Stop your existing team timer first")


@router.get("/{team_id}/work")
async def workspace_work(team_id: UUID, db: Db, user: Actor):
    _, role = await access(db, user.id, team_id)
    # Draft and active records are private to the worker and administrators.
    stmt = select(TeamWorkLog).where(TeamWorkLog.team_id == team_id)
    if role not in ADMIN:
        stmt = stmt.where((TeamWorkLog.user_id == user.id) | (TeamWorkLog.status == "approved"))
    rows = await db.scalars(stmt.order_by(TeamWorkLog.work_date.desc(), TeamWorkLog.created_at.desc()).limit(2500))
    capacities = await db.scalars(select(TeamCapacity).where(TeamCapacity.team_id == team_id))
    return {"logs": [work_read(row) for row in rows], "capacity": {str(c.user_id): c.minutes for c in capacities}}


@router.post("/{team_id}/work", status_code=201)
async def create_work(team_id: UUID, data: WorkInput, db: Db, user: Actor):
    # Lock the user first to prevent simultaneous timers in two teams.
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    await access(db, user.id, team_id, True, EDIT)
    await valid_task(db, team_id, data.task_id)
    if data.start_timer:
        await active_elsewhere(db, user)
    elif data.minutes < 1:
        raise HTTPException(422, "Enter at least one minute")
    count = await db.scalar(select(func.count()).select_from(TeamWorkLog).where(TeamWorkLog.team_id == team_id, TeamWorkLog.user_id == user.id))
    if count >= 5000:
        raise HTTPException(409, "Work record limit reached")
    row = TeamWorkLog(team_id=team_id, user_id=user.id, title=data.title, task_id=data.task_id,
        work_date=data.work_date, seconds=0 if data.start_timer else data.minutes*60,
        running_since=now() if data.start_timer else None,
        status="active" if data.start_timer else "draft",
        category=data.category, billable=data.billable, notes=data.notes, tags=data.tags)
    db.add(row)
    await db.commit()
    return work_read(row)


@router.put("/{team_id}/work/{log_id}")
async def edit_work(team_id: UUID, log_id: UUID, data: WorkUpdate, db: Db, user: Actor):
    await access(db, user.id, team_id, True, EDIT)
    row = await entity(db, TeamWorkLog, team_id, log_id)
    if row.user_id != user.id:
        raise HTTPException(403, "Only the worker may edit their log")
    if row.version != data.version:
        raise HTTPException(409, "Work record changed; refresh")
    if row.status not in ("draft","rejected") or data.start_timer or data.minutes < 1:
        raise HTTPException(409, "Only stopped, editable work records may be changed")
    await valid_task(db, team_id, data.task_id)
    for k in ("title","task_id","work_date","category","billable","notes"):
        setattr(row, k, getattr(data, k))
    if "tags" in data.model_fields_set:
        row.tags = data.tags
    row.seconds = data.minutes*60
    row.version += 1
    row.updated_at = now()
    await db.commit()
    return work_read(row)


@router.post("/{team_id}/work/{log_id}/action")
async def action_work(team_id: UUID, log_id: UUID, data: Action, db: Db, user: Actor):
    if data.action == "resume":
        await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    _, role = await access(db, user.id, team_id, True, EDIT)
    row = await entity(db, TeamWorkLog, team_id, log_id)
    reviewing = data.action in ("approve","reject")
    if reviewing and role not in ADMIN or not reviewing and row.user_id != user.id:
        raise HTTPException(403, "Insufficient permission for this work record")
    if row.version != data.version:
        raise HTTPException(409, "Work record changed; refresh")
    action = data.action
    if action in ("pause","stop") and row.status in ("active","paused"):
        if action == "pause" and row.status != "active":
            raise HTTPException(409, "Timer is not running")
        if row.running_since:
            row.seconds = min(86400, row.seconds + delta_seconds(row.running_since))
        row.running_since = None
        row.status = "paused" if action=="pause" else "draft"
    elif action == "resume" and row.status == "paused":
        await active_elsewhere(db, user, row.id)
        row.running_since, row.status = now(), "active"
    elif action == "submit" and row.status in ("draft","rejected") and row.seconds > 0:
        row.status, row.reviewer_id, row.review_note = "submitted", None, ""
        record(db, team_id, user.id, "time_submitted", row.title, row.task_id)
    elif reviewing and row.status == "submitted":
        if action == "reject" and not data.note.strip():
            raise HTTPException(422, "Explain why the record is returned")
        row.status = "approved" if action == "approve" else "rejected"
        row.reviewer_id, row.review_note = user.id, data.note.strip()
        record(db, team_id, user.id, "time_"+row.status, row.title, row.task_id)
    elif action == "reopen" and row.status == "submitted":
        row.status = "draft"
    else:
        raise HTTPException(409, "This action is invalid for the current status")
    row.version += 1
    row.updated_at = now()
    await db.commit()
    return work_read(row)


@router.delete("/{team_id}/work/{log_id}", status_code=204)
async def delete_work(team_id: UUID, log_id: UUID, db: Db, user: Actor):
    await access(db, user.id, team_id, True, EDIT)
    row = await entity(db, TeamWorkLog, team_id, log_id)
    if row.user_id != user.id or row.status not in ("draft","rejected"):
        raise HTTPException(403, "Only your editable work records can be deleted")
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)


@router.put("/{team_id}/capacity/{member_id}")
async def edit_capacity(team_id: UUID, member_id: UUID, data: Capacity, db: Db, user: Actor):
    _, role = await access(db, user.id, team_id, True, EDIT)
    if role not in ADMIN and member_id != user.id:
        raise HTTPException(403, "Cannot change another member's capacity")
    if not await db.get(TeamMember, (team_id,member_id)):
        raise HTTPException(404, "Member not found")
    row = await db.get(TeamCapacity, (team_id,member_id))
    if not row:
        row = TeamCapacity(team_id=team_id,user_id=member_id,minutes=data.minutes)
        db.add(row)
    else:
        row.minutes = data.minutes
    await db.commit()
    return {"minutes": row.minutes}


@router.get("/{team_id}/messages")
async def list_messages(team_id: UUID, db: Db, user: Actor):
    await access(db, user.id, team_id)
    rows = await db.scalars(select(TeamMessage).where(TeamMessage.team_id==team_id).order_by(TeamMessage.pinned.desc(),TeamMessage.created_at.desc()).limit(200))
    return [message_read(r) for r in rows]


@router.post("/{team_id}/messages", status_code=201)
async def post_message(team_id: UUID, data: MessageInput, db: Db, user: Actor):
    await access(db, user.id, team_id, True, EDIT)
    if data.project_id:
        await entity(db, TeamProject, team_id, data.project_id)
    row=TeamMessage(team_id=team_id,user_id=user.id,project_id=data.project_id,body=data.body)
    db.add(row)
    await db.commit()
    return message_read(row)


@router.put("/{team_id}/messages/{message_id}")
async def pin_message(team_id: UUID, message_id: UUID, data: MessagePin, db: Db, user: Actor):
    await access(db,user.id,team_id,True,ADMIN)
    row=await entity(db,TeamMessage,team_id,message_id)
    row.pinned=data.pinned
    await db.commit()
    return message_read(row)


@router.delete("/{team_id}/messages/{message_id}",status_code=204)
async def delete_message(team_id: UUID, message_id: UUID, db: Db, user: Actor):
    _, role=await access(db,user.id,team_id,True,EDIT)
    row=await entity(db,TeamMessage,team_id,message_id)
    if row.user_id != user.id and role not in ADMIN:
        raise HTTPException(403,"Cannot remove another member's message")
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)
