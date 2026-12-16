"""Authenticated multi-tenant collaboration. All writes serialize within a team."""
from datetime import date, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models import User
from app.team_models import (
    Team, TeamMember, TeamGroup, GroupMember, TeamProject, TeamTask,
    TeamComment, TeamInvite, TeamActivity, TeamWorkLog, TeamCapacity, now,
)
from app.users import current_active_user
from app.routes.todos import ChecklistItem, Color, Name, Title, TagList

router = APIRouter(tags=["teams"])
Role = Literal["admin", "member", "viewer"]
Db = Annotated[AsyncSession, Depends(get_async_session)]
Actor = Annotated[User, Depends(current_active_user)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TeamInput(Strict):
    name: Name
    description: str = Field(default="", max_length=4000)


class GroupInput(TeamInput):
    tags: TagList = Field(default_factory=list)
    color: Color = "blue"
    members: list[UUID] = Field(default_factory=list, max_length=100)
    archived: bool = False


class ProjectInput(TeamInput):
    tags: TagList = Field(default_factory=list)
    color: Color = "blue"
    group_id: UUID | None = None
    archived: bool = False


class TaskInput(Strict):
    title: Title
    description: str = Field(default="", max_length=4000)
    status: Literal["todo", "doing", "review", "done"] = "todo"
    priority: int = Field(default=4, ge=1, le=4)
    due_date: date | None = None
    due_time: str = Field(default="", pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$|^$")
    alarm_minutes: int | None = Field(default=None, ge=0, le=1440)
    estimate: int = Field(default=0, ge=0, le=720)
    project_id: UUID | None = None
    assignees: list[UUID] = Field(default_factory=list, max_length=20)
    checklist: list[ChecklistItem] = Field(default_factory=list, max_length=60)
    tags: TagList = Field(default_factory=list)
    dependencies: list[UUID] | None = Field(default=None, max_length=40)
    archived: bool = False


class TaskUpdate(TaskInput):
    version: int = Field(ge=1)


class InviteInput(Strict):
    email: EmailStr
    role: Role = "member"


class JoinInput(Strict):
    token: str = Field(min_length=30, max_length=100)


class RoleInput(Strict):
    role: Role


class CommentInput(Strict):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


def values(row, fields):
    return {f: getattr(row, f) for f in fields.split()}


def team_read(team, role):
    return {**values(team, "id name description created_at archived"), "role": role}


def project_read(p):
    return values(p, "id name description color group_id archived tags")


def task_read(t):
    return values(t, "id title description status priority due_date due_time alarm_minutes estimate project_id assignees checklist tags dependencies archived version created_by created_at updated_at completed_at")


def invite_read(i):
    return values(i, "id email role expires_at used_at revoked created_at")


def record(db, team_id, actor, action, target="", task_id=None):
    db.add(TeamActivity(team_id=team_id, actor_id=actor, action=action, target=target[:240], task_id=task_id))


async def access(db: AsyncSession, user_id: UUID, team_id: UUID, write=False, roles=None):
    # Lock team before re-reading membership, so revocations and writes cannot race.
    stmt = select(Team).where(Team.id == team_id)
    if write:
        stmt = stmt.with_for_update()
    team = await db.scalar(stmt)
    member = await db.get(TeamMember, (team_id, user_id))
    if not team or not member or team.archived:
        raise HTTPException(404, "Team not found")
    if roles and member.role not in roles:
        raise HTTPException(403, "Insufficient team permissions")
    return team, member.role


async def close_member_timers(db, team_id, member_id=None):
    stmt = select(TeamWorkLog).where(TeamWorkLog.team_id == team_id, TeamWorkLog.status.in_(("active", "paused")))
    if member_id is not None:
        stmt = stmt.where(TeamWorkLog.user_id == member_id)
    for work in await db.scalars(stmt):
        if work.running_since:
            start = work.running_since
            if not start.tzinfo:
                start = start.replace(tzinfo=timezone.utc)
            work.seconds = min(86400, work.seconds + max(0, int((now() - start).total_seconds())))
        work.running_since, work.status = None, "draft"
        work.version += 1
        work.updated_at = now()


ADMIN = ("owner", "admin")
EDIT = ("owner", "admin", "member")


async def entity(db, model, team_id, entity_id):
    row = await db.scalar(select(model).where(model.team_id == team_id, model.id == entity_id))
    if row is None:
        raise HTTPException(404, "Record not found")
    return row


async def validate_members(db, team_id, ids):
    unique = list(dict.fromkeys(ids))
    if unique:
        members = set(await db.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team_id, TeamMember.user_id.in_(unique))))
        if members != set(unique):
            raise HTTPException(422, "Assignee or group member is outside this team")
    return unique


@router.get("")
async def list_teams(db: Db, user: Actor):
    rows = (await db.execute(select(Team, TeamMember.role).join(TeamMember, TeamMember.team_id == Team.id)
        .where(TeamMember.user_id == user.id).order_by(Team.archived, Team.name))).all()
    return {"user_id": user.id, "teams": [team_read(t, role) for t, role in rows]}


@router.post("", status_code=201)
async def create_team(data: TeamInput, db: Db, user: Actor):
    # Serialize per-user creations to keep the limit reliable.
    await db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    count = await db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.user_id == user.id, TeamMember.role == "owner"))
    if count >= 30:
        raise HTTPException(409, "Team limit reached")
    team = Team(**data.model_dump())
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=user.id, role="owner"))
    record(db, team.id, user.id, "team_created", team.name)
    await db.commit()
    return team_read(team, "owner")


@router.get("/my-reminders")
async def my_reminders(db: Db, user: Actor):
    """Assigned, open reminders visible only to current team members."""
    today = now().date()
    rows = await db.execute(
        select(TeamTask, Team.name)
        .join(Team, TeamTask.team_id == Team.id)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(TeamMember.user_id == user.id, Team.archived.is_(False),
               TeamTask.archived.is_(False), TeamTask.status != "done",
               TeamTask.alarm_minutes.is_not(None), TeamTask.due_time != "",
               TeamTask.due_date >= today - timedelta(days=2),
               TeamTask.due_date <= today + timedelta(days=3))
    )
    return {"reminders": [{"id": t.id, "team_id": t.team_id, "team_name": name,
                            "title": t.title, "due_date": t.due_date,
                            "due_time": t.due_time, "alarm_minutes": t.alarm_minutes}
                           for t, name in rows if str(user.id) in t.assignees]}


@router.get("/{team_id}")
async def team_workspace(team_id: UUID, db: Db, user: Actor):
    team, role = await access(db, user.id, team_id)
    members = (await db.execute(select(TeamMember, User.email).join(User, TeamMember.user_id == User.id)
                    .where(TeamMember.team_id == team_id).order_by(User.email))).all()
    groups = list(await db.scalars(select(TeamGroup).where(TeamGroup.team_id == team_id).order_by(TeamGroup.name)))
    group_links = (await db.execute(select(GroupMember.group_id, GroupMember.user_id).join(TeamGroup, GroupMember.group_id == TeamGroup.id).where(TeamGroup.team_id == team_id))).all()
    projects = list(await db.scalars(select(TeamProject).where(TeamProject.team_id == team_id).order_by(TeamProject.name)))
    tasks = list(await db.scalars(select(TeamTask).where(TeamTask.team_id == team_id).order_by(TeamTask.updated_at.desc()).limit(2000)))
    activity = list(await db.scalars(select(TeamActivity).where(TeamActivity.team_id == team_id).order_by(TeamActivity.created_at.desc()).limit(100)))
    return {
        "team": team_read(team, role), "user_id": user.id,
        "members": [{**values(m, "user_id role joined_at"), "email": email} for m, email in members],
        "groups": [{**values(g, "id name description color archived tags"), "members": [u for gid,u in group_links if gid == g.id]} for g in groups],
        "projects": [project_read(p) for p in projects],
        "tasks": [task_read(t) for t in tasks],
        "activity": [values(a, "id actor_id action target task_id created_at") for a in activity],
    }


@router.put("/{team_id}")
async def edit_team(team_id: UUID, data: TeamInput, db: Db, user: Actor):
    team, role = await access(db, user.id, team_id, True, ADMIN)
    team.name, team.description = data.name, data.description
    record(db, team_id, user.id, "team_updated", team.name)
    await db.commit()
    return team_read(team, role)


@router.post("/{team_id}/archive", status_code=204)
async def archive_team(team_id: UUID, db: Db, user: Actor):
    team, _ = await access(db, user.id, team_id, True, ("owner",))
    team.archived = True
    await close_member_timers(db, team_id)
    record(db, team_id, user.id, "team_archived", team.name)
    await db.commit()
    return Response(status_code=204)


@router.post("/{team_id}/restore", status_code=204)
async def restore_team(team_id: UUID, db: Db, user: Actor):
    team = await db.scalar(select(Team).where(Team.id == team_id).with_for_update())
    member = await db.get(TeamMember, (team_id,user.id))
    if not team or not member or member.role != "owner":
        raise HTTPException(404,"Team not found")
    team.archived = False
    record(db,team_id,user.id,"team_restored",team.name)
    await db.commit()
    return Response(status_code=204)


@router.get("/{team_id}/invites")
async def list_invites(team_id: UUID, db: Db, user: Actor):
    await access(db, user.id, team_id, roles=ADMIN)
    rows = await db.scalars(select(TeamInvite).where(TeamInvite.team_id == team_id).order_by(TeamInvite.created_at.desc()).limit(100))
    return [invite_read(i) for i in rows]


@router.post("/{team_id}/invites", status_code=201)
async def create_invite(team_id: UUID, data: InviteInput, db: Db, user: Actor):
    _, role = await access(db, user.id, team_id, True, ADMIN)
    if role == "admin" and data.role == "admin":
        raise HTTPException(403, "Only owners can invite administrators")
    count = await db.scalar(select(func.count()).select_from(TeamInvite).where(TeamInvite.team_id == team_id,
        TeamInvite.used_at.is_(None), TeamInvite.revoked.is_(False), TeamInvite.expires_at > now()))
    if count >= 100:
        raise HTTPException(409, "Active invitation limit reached")
    token = token_urlsafe(32)
    invite = TeamInvite(team_id=team_id, email=str(data.email).lower(), role=data.role,
        token_hash=sha256(token.encode()).hexdigest(), expires_at=now()+timedelta(days=7))
    db.add(invite)
    record(db, team_id, user.id, "member_invited", data.role)
    await db.commit()
    return {**invite_read(invite), "token": token}


@router.delete("/{team_id}/invites/{invite_id}", status_code=204)
async def revoke_invite(team_id: UUID, invite_id: UUID, db: Db, user: Actor):
    _, role = await access(db, user.id, team_id, True, ADMIN)
    invite = await entity(db, TeamInvite, team_id, invite_id)
    if role == "admin" and invite.role == "admin":
        raise HTTPException(403, "Only owners may revoke administrator invitations")
    invite.revoked = True
    record(db, team_id, user.id, "invite_revoked", invite.role)
    await db.commit()
    return Response(status_code=204)


@router.post("/join")
async def join_team(data: JoinInput, db: Db, user: Actor):
    digest = sha256(data.token.strip().encode()).hexdigest()
    candidate = await db.scalar(select(TeamInvite.team_id).where(TeamInvite.token_hash == digest))
    if not candidate:
        raise HTTPException(404, "Invitation invalid or expired")
    team = await db.scalar(select(Team).where(Team.id == candidate).with_for_update())
    invite = await db.scalar(select(TeamInvite).where(TeamInvite.token_hash == digest))
    expires = invite.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if not team or team.archived or invite.revoked or invite.used_at or expires < now() or invite.email != user.email.lower():
        raise HTTPException(404, "Invitation invalid, expired or for a different account")
    member = await db.get(TeamMember, (team.id, user.id))
    if member:
        invite.used_at = now()
        await db.commit()
        return team_read(team, member.role)
    count = await db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.team_id == team.id))
    if count >= 100:
        raise HTTPException(409, "Team member limit reached")
    db.add(TeamMember(team_id=team.id, user_id=user.id, role=invite.role))
    invite.used_at = now()
    record(db, team.id, user.id, "member_joined", invite.role)
    await db.commit()
    return team_read(team, invite.role)


@router.put("/{team_id}/members/{member_id}")
async def edit_role(team_id: UUID, member_id: UUID, data: RoleInput, db: Db, user: Actor):
    await access(db, user.id, team_id, True, ("owner",))
    member = await db.get(TeamMember, (team_id, member_id))
    if not member or member.role == "owner":
        raise HTTPException(404, "Member cannot be modified")
    member.role = data.role
    if data.role == "viewer":
        await close_member_timers(db, team_id, member_id)
    record(db, team_id, user.id, "role_changed", data.role)
    await db.commit()
    return values(member, "user_id role joined_at")


@router.post("/{team_id}/transfer/{member_id}")
async def transfer_owner(team_id: UUID, member_id: UUID, db: Db, user: Actor):
    await access(db, user.id, team_id, True, ("owner",))
    member = await db.get(TeamMember, (team_id, member_id))
    if not member or member_id == user.id:
        raise HTTPException(422, "Select another team member")
    owner = await db.get(TeamMember, (team_id, user.id))
    owner.role, member.role = "admin", "owner"
    record(db, team_id, user.id, "ownership_transferred")
    await db.commit()
    return {"role": "admin"}


@router.delete("/{team_id}/members/{member_id}", status_code=204)
async def remove_member(team_id: UUID, member_id: UUID, db: Db, user: Actor):
    _, role = await access(db, user.id, team_id, True)
    member = await db.get(TeamMember, (team_id, member_id))
    if not member or member.role == "owner":
        raise HTTPException(403, "Owner must transfer ownership first")
    if member_id != user.id and (role not in ADMIN or (role == "admin" and member.role == "admin")):
        raise HTTPException(403, "Insufficient permissions")
    await db.execute(delete(GroupMember).where(GroupMember.user_id == member_id,
        GroupMember.group_id.in_(select(TeamGroup.id).where(TeamGroup.team_id == team_id))))
    for task in await db.scalars(select(TeamTask).where(TeamTask.team_id == team_id)):
        if str(member_id) in task.assignees:
            task.assignees = [x for x in task.assignees if x != str(member_id)]
            task.version += 1
            task.updated_at = now()
    await close_member_timers(db, team_id, member_id)
    await db.execute(delete(TeamCapacity).where(TeamCapacity.team_id == team_id, TeamCapacity.user_id == member_id))
    await db.delete(member)
    record(db, team_id, user.id, "member_left" if member_id == user.id else "member_removed")
    await db.commit()
    return Response(status_code=204)


async def store_group(team_id, data, db, user, group_id=None):
    await access(db, user.id, team_id, True, ADMIN)
    members = await validate_members(db, team_id, data.members)
    if group_id:
        group = await entity(db, TeamGroup, team_id, group_id)
        for k, v in data.model_dump(exclude={"members"}).items():
            if k != "tags" or k in data.model_fields_set:
                setattr(group, k, v)
        await db.execute(delete(GroupMember).where(GroupMember.group_id == group.id))
    else:
        group = TeamGroup(team_id=team_id, **data.model_dump(exclude={"members"}))
        db.add(group)
        await db.flush()
    db.add_all([GroupMember(group_id=group.id, user_id=m) for m in members])
    record(db, team_id, user.id, "group_updated" if group_id else "group_created", group.name)
    await db.commit()
    return {**values(group, "id name description color archived tags"), "members": members}


@router.post("/{team_id}/groups", status_code=201)
async def create_group(team_id: UUID, data: GroupInput, db: Db, user: Actor):
    return await store_group(team_id, data, db, user)


@router.put("/{team_id}/groups/{group_id}")
async def update_group(team_id: UUID, group_id: UUID, data: GroupInput, db: Db, user: Actor):
    return await store_group(team_id, data, db, user, group_id)


async def store_project(team_id, data, db, user, project_id=None):
    await access(db, user.id, team_id, True, ADMIN)
    if data.group_id:
        await entity(db, TeamGroup, team_id, data.group_id)
    if project_id:
        project = await entity(db, TeamProject, team_id, project_id)
        for k,v in data.model_dump().items():
            if k != "tags" or k in data.model_fields_set:
                setattr(project,k,v)
    else:
        project = TeamProject(team_id=team_id, **data.model_dump())
        db.add(project)
        await db.flush()
    record(db, team_id, user.id, "project_updated" if project_id else "project_created", project.name)
    await db.commit()
    return project_read(project)


@router.post("/{team_id}/projects", status_code=201)
async def create_project(team_id: UUID, data: ProjectInput, db: Db, user: Actor):
    return await store_project(team_id,data,db,user)


@router.put("/{team_id}/projects/{project_id}")
async def update_project(team_id: UUID, project_id: UUID, data: ProjectInput, db: Db, user: Actor):
    return await store_project(team_id,data,db,user,project_id)


async def task_fields(db, team_id, data, existing=None):
    if data.project_id:
        project = await entity(db, TeamProject, team_id, data.project_id)
        if project.archived and not data.archived:
            # Existing tasks can remain in archived projects; a restore requires active project.
            raise HTTPException(422, "Project is archived")
    assignees = await validate_members(db, team_id, data.assignees)
    fields = data.model_dump(exclude={"assignees", "version", "dependencies"})
    deps = list(dict.fromkeys(str(x) for x in data.dependencies)) if data.dependencies is not None else (existing.dependencies if existing else [])
    if deps:
        tasks = {str(t.id): t for t in await db.scalars(select(TeamTask).where(TeamTask.team_id == team_id))}
        if any(d not in tasks for d in deps):
            raise HTTPException(422, "Dependency must belong to this team")
        visited = set()
        pending = deps[:]
        while pending:
            current = pending.pop()
            if existing and current == str(existing.id):
                raise HTTPException(422, "Task dependencies cannot form a cycle")
            if current in visited:
                continue
            visited.add(current)
            if current in tasks:
                pending.extend(tasks[current].dependencies or [])
        # Dependencies are a planning signal; allow explicit completion regardless.
    fields["dependencies"] = deps
    fields["assignees"] = [str(x) for x in assignees]
    for key in ("due_time", "alarm_minutes"):
        if existing and key not in data.model_fields_set:
            fields[key] = getattr(existing, key)
    if not fields["due_date"]:
        fields["due_time"] = ""
        fields["alarm_minutes"] = None
    if fields["alarm_minutes"] is not None and not fields["due_time"]:
        raise HTTPException(422, "A task alarm requires a due time")
    fields["tags"] = list(dict.fromkeys(fields["tags"]))
    return fields


@router.post("/{team_id}/tasks", status_code=201)
async def create_task(team_id: UUID, data: TaskInput, db: Db, user: Actor):
    await access(db, user.id, team_id, True, EDIT)
    count = await db.scalar(select(func.count()).select_from(TeamTask).where(TeamTask.team_id == team_id))
    if count >= 2000:
        raise HTTPException(409, "Team task limit reached")
    fields = await task_fields(db, team_id, data)
    task = TeamTask(team_id=team_id, created_by=user.id, **fields, completed_at=now() if data.status=="done" else None)
    db.add(task)
    await db.flush()
    record(db, team_id, user.id, "task_created", task.title, task.id)
    await db.commit()
    return task_read(task)


@router.put("/{team_id}/tasks/{task_id}")
async def update_task(team_id: UUID, task_id: UUID, data: TaskUpdate, db: Db, user: Actor):
    await access(db, user.id, team_id, True, EDIT)
    task = await entity(db, TeamTask, team_id, task_id)
    if task.version != data.version:
        raise HTTPException(409, "Task changed by another member; refresh and retry")
    fields = await task_fields(db, team_id, data, task)
    old_status = task.status
    old_assignees = task.assignees[:]
    old_archived = task.archived
    for k,v in fields.items():
        setattr(task,k,v)
    task.version += 1
    task.updated_at = now()
    if old_status != task.status:
        task.completed_at = now() if task.status == "done" else None
    action = "task_archived" if task.archived and not old_archived else "task_restored" if old_archived and not task.archived else "task_completed" if task.status == "done" and old_status != "done" else "task_assigned" if old_assignees != task.assignees else "task_updated"
    record(db, team_id, user.id, action, task.title, task.id)
    await db.commit()
    return task_read(task)


@router.get("/{team_id}/tasks/{task_id}/comments")
async def comments(team_id: UUID, task_id: UUID, db: Db, user: Actor):
    await access(db,user.id,team_id)
    await entity(db, TeamTask, team_id, task_id)
    rows = list(await db.scalars(select(TeamComment).where(TeamComment.task_id == task_id).order_by(TeamComment.created_at.desc()).limit(200)))
    return [values(c,"id user_id body created_at") for c in reversed(rows)]


@router.post("/{team_id}/tasks/{task_id}/comments", status_code=201)
async def add_comment(team_id: UUID, task_id: UUID, data: CommentInput, db: Db, user: Actor):
    await access(db,user.id,team_id,True,EDIT)
    task = await entity(db, TeamTask, team_id, task_id)
    if task.archived:
        raise HTTPException(422,"Task is archived")
    comment = TeamComment(task_id=task.id, user_id=user.id, body=data.body)
    db.add(comment)
    record(db,team_id,user.id,"comment_added",task.title,task.id)
    await db.commit()
    return values(comment,"id user_id body created_at")
