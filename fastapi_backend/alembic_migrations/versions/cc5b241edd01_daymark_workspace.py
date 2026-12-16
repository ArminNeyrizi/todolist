"""Add user-owned Daymark projects and tasks."""

from alembic import op
import sqlalchemy as sa

revision = "cc5b241edd01"
down_revision = "b389592974f8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "todo_projects",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "user_id",
            sa.UUID(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("color", sa.String(12), nullable=False),
    )
    op.create_index("ix_todo_projects_user", "todo_projects", ["user_id"])
    op.create_table(
        "todo_tasks",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "user_id",
            sa.UUID(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            sa.UUID(),
            sa.ForeignKey("todo_projects.id", ondelete="SET NULL"),
        ),
        sa.Column("title", sa.String(240), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("due_date", sa.Date()),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("priority BETWEEN 1 AND 4", name="ck_todo_task_priority"),
    )
    op.create_index("ix_todo_tasks_user", "todo_tasks", ["user_id"])


def downgrade() -> None:
    op.drop_table("todo_tasks")
    op.drop_table("todo_projects")
