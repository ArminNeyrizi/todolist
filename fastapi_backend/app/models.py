from fastapi_users.db import SQLAlchemyBaseUserTableUUID
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import (
    Column,
    String,
    Integer,
    ForeignKey,
    Boolean,
    Date,
    DateTime,
    Text,
    Index,
    CheckConstraint,
    JSON,
)
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
from uuid import uuid4
from datetime import datetime, timezone


class Base(DeclarativeBase):
    pass


class User(SQLAlchemyBaseUserTableUUID, Base):
    items = relationship("Item", back_populates="user", cascade="all, delete-orphan")


class Item(Base):
    __tablename__ = "items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)
    quantity = Column(Integer, nullable=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=False)

    user = relationship("User", back_populates="items")


# The productivity workspace is independent of the template's example Items API.


class TodoProject(Base):
    __tablename__ = "todo_projects"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=False
    )
    name = Column(String(80), nullable=False)
    color = Column(String(12), nullable=False, default="blue")
    details = Column(JSON, nullable=False, default=dict)
    __table_args__ = (Index("ix_todo_projects_user", "user_id"),)


class TodoTask(Base):
    __tablename__ = "todo_tasks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=False
    )
    project_id = Column(
        UUID(as_uuid=True),
        ForeignKey("todo_projects.id", ondelete="SET NULL"),
        nullable=True,
    )
    title = Column(String(240), nullable=False)
    description = Column(Text, nullable=False, default="")
    due_date = Column(Date, nullable=True)
    priority = Column(Integer, nullable=False, default=4)
    completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    details = Column(JSON, nullable=False, default=dict)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    __table_args__ = (
        Index("ix_todo_tasks_user", "user_id"),
        CheckConstraint("priority BETWEEN 1 AND 4", name="ck_todo_task_priority"),
    )


class TodoOfflineReceipt(Base):
    __tablename__ = "todo_offline_receipts"
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True
    )
    operation_id = Column(UUID(as_uuid=True), primary_key=True)
    fingerprint = Column(String(64), nullable=False)


class TodoOrganizer(Base):
    __tablename__ = "todo_organizers"
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True
    )
    data = Column(JSON(), nullable=False, default=dict)
