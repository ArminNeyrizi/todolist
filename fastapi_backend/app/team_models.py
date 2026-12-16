"""Collaboration entities. Membership is the access boundary, not the task creator."""
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from fastapi_users_db_sqlalchemy.generics import GUID

from app.models import Base


def now():
    return datetime.now(timezone.utc)


class Team(Base):
    __tablename__ = "dm_teams"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    name = Column(String(80), nullable=False)
    description = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    archived = Column(Boolean, nullable=False, default=False)


class TeamMember(Base):
    __tablename__ = "dm_team_members"
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    role = Column(String(12), nullable=False)
    joined_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (
        CheckConstraint("role IN ('owner','admin','member','viewer')", name="ck_dm_team_role"),
        Index("ix_dm_members_user", "user_id"),
    )


class TeamGroup(Base):
    __tablename__ = "dm_team_groups"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(80), nullable=False)
    description = Column(Text, nullable=False, default="")
    color = Column(String(12), nullable=False, default="blue")
    archived = Column(Boolean, nullable=False, default=False)
    tags = Column(JSON, nullable=False, default=list, server_default="[]")
    __table_args__ = (Index("ix_dm_groups_team", "team_id"),)


class GroupMember(Base):
    __tablename__ = "dm_group_members"
    group_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_groups.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)


class TeamProject(Base):
    __tablename__ = "dm_team_projects"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    group_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_groups.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(80), nullable=False)
    description = Column(Text, nullable=False, default="")
    color = Column(String(12), nullable=False, default="blue")
    archived = Column(Boolean, nullable=False, default=False)
    tags = Column(JSON, nullable=False, default=list, server_default="[]")
    __table_args__ = (Index("ix_dm_projects_team", "team_id"),)


class TeamTask(Base):
    __tablename__ = "dm_team_tasks"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    project_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_projects.id", ondelete="SET NULL"))
    created_by = Column(GUID(), ForeignKey("user.id", ondelete="SET NULL"))
    title = Column(String(240), nullable=False)
    description = Column(Text, nullable=False, default="")
    status = Column(String(12), nullable=False, default="todo")
    priority = Column(Integer, nullable=False, default=4)
    due_date = Column(Date)
    due_time = Column(String(5), nullable=False, default="", server_default="")
    alarm_minutes = Column(Integer, nullable=True)
    estimate = Column(Integer, nullable=False, default=0)
    assignees = Column(JSON, nullable=False, default=list)
    checklist = Column(JSON, nullable=False, default=list)
    dependencies = Column(JSON, nullable=False, default=list, server_default="[]")
    tags = Column(JSON, nullable=False, default=list)
    archived = Column(Boolean, nullable=False, default=False)
    version = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=now)
    completed_at = Column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("priority BETWEEN 1 AND 4", name="ck_dm_team_task_priority"),
        CheckConstraint("estimate BETWEEN 0 AND 720", name="ck_dm_team_task_estimate"),
        CheckConstraint("status IN ('todo','doing','review','done')", name="ck_dm_team_task_status"),
        Index("ix_dm_team_tasks_team", "team_id"),
        Index("ix_dm_team_tasks_project", "project_id"),
    )


class TeamComment(Base):
    __tablename__ = "dm_team_comments"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    task_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_tasks.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="SET NULL"))
    body = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (Index("ix_dm_comments_task", "task_id", "created_at"),)


class TeamInvite(Base):
    __tablename__ = "dm_team_invites"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(String(64), nullable=False, unique=True)
    email = Column(String(320), nullable=False)
    role = Column(String(12), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True))
    revoked = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (Index("ix_dm_invites_team", "team_id"),)


class TeamActivity(Base):
    __tablename__ = "dm_team_activity"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    actor_id = Column(GUID(), ForeignKey("user.id", ondelete="SET NULL"))
    action = Column(String(40), nullable=False)
    target = Column(String(240), nullable=False, default="")
    task_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_tasks.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (Index("ix_dm_activity_team_time", "team_id", "created_at"),)


class TimeEntry(Base):
    """Individual rows avoid overwriting a whole organizer when two devices write."""
    __tablename__ = "dm_time_entries"
    id = Column(UUID(as_uuid=True), primary_key=True)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(12), nullable=False)
    data = Column(JSON, nullable=False)
    version = Column(Integer, nullable=False, default=1)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (
        CheckConstraint("kind IN ('block','log','settings')", name="ck_dm_time_kind"),
        Index("ix_dm_time_user_kind", "user_id", "kind"),
    )


class TeamWorkLog(Base):
    """Explicitly shared work records; personal time entries remain private."""
    __tablename__ = "dm_team_work_logs"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    task_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_tasks.id", ondelete="SET NULL"))
    title = Column(String(240), nullable=False)
    work_date = Column(Date, nullable=False)
    seconds = Column(Integer, nullable=False, default=0)
    running_since = Column(DateTime(timezone=True))
    status = Column(String(12), nullable=False, default="draft")
    category = Column(String(12), nullable=False, default="focus")
    billable = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=False, default="")
    review_note = Column(Text, nullable=False, default="")
    reviewer_id = Column(GUID(), ForeignKey("user.id", ondelete="SET NULL"))
    version = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=now)
    tags = Column(JSON, nullable=False, default=list, server_default="[]")
    __table_args__ = (
        CheckConstraint("status IN ('draft','active','paused','submitted','approved','rejected')", name="ck_dm_work_status"),
        CheckConstraint("seconds BETWEEN 0 AND 86400", name="ck_dm_work_seconds"),
        Index("ix_dm_work_team_date", "team_id", "work_date"),
        Index("ix_dm_work_user", "user_id", "status"),
    )


class TeamCapacity(Base):
    __tablename__ = "dm_team_capacity"
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    minutes = Column(Integer, nullable=False, default=2400)
    __table_args__ = (CheckConstraint("minutes BETWEEN 0 AND 10080", name="ck_dm_capacity_minutes"),)


class TeamMessage(Base):
    __tablename__ = "dm_team_messages"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    team_id = Column(UUID(as_uuid=True), ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False)
    project_id = Column(UUID(as_uuid=True), ForeignKey("dm_team_projects.id", ondelete="SET NULL"))
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="SET NULL"))
    body = Column(Text, nullable=False)
    pinned = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    __table_args__ = (Index("ix_dm_messages_team_time", "team_id", "created_at"),)


class IntegrationRecord(Base):
    """Hashed credentials and short-lived authorization grants; no raw bearer secrets."""
    __tablename__ = "dm_integrations"
    id = Column(String(64), primary_key=True)
    user_id = Column(GUID(), ForeignKey("user.id", ondelete="CASCADE"), nullable=True)
    kind = Column(String(24), nullable=False)
    data = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    expires_at = Column(DateTime(timezone=True))
    __table_args__ = (Index("ix_dm_integrations_owner", "user_id", "kind"),)
