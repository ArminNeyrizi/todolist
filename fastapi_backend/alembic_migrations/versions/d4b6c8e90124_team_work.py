"""Daymark 4: shared work tracking, capacity, discussion, dependencies."""
from alembic import op
import sqlalchemy as sa

revision = "d4b6c8e90124"
down_revision = "d3a4b9c76210"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("dm_team_tasks", sa.Column("dependencies", sa.JSON(), server_default="[]", nullable=False))
    op.create_table("dm_team_work_logs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("task_id", sa.Uuid(), sa.ForeignKey("dm_team_tasks.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(240), nullable=False),
        sa.Column("work_date", sa.Date(), nullable=False),
        sa.Column("seconds", sa.Integer(), nullable=False),
        sa.Column("running_since", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("category", sa.String(12), nullable=False),
        sa.Column("billable", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("review_note", sa.Text(), nullable=False),
        sa.Column("reviewer_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="SET NULL")),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('draft','active','paused','submitted','approved','rejected')", name="ck_dm_work_status"),
        sa.CheckConstraint("seconds BETWEEN 0 AND 86400", name="ck_dm_work_seconds"))
    op.create_index("ix_dm_work_team_date","dm_team_work_logs",["team_id","work_date"])
    op.create_index("ix_dm_work_user","dm_team_work_logs",["user_id","status"])
    op.create_table("dm_team_capacity",
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("dm_teams.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.CheckConstraint("minutes BETWEEN 0 AND 10080", name="ck_dm_capacity_minutes"))
    op.create_table("dm_team_messages",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("dm_teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("dm_team_projects.id", ondelete="SET NULL")),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="SET NULL")),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("pinned", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_dm_messages_team_time","dm_team_messages",["team_id","created_at"])

def downgrade():
    op.drop_table("dm_team_messages")
    op.drop_table("dm_team_capacity")
    op.drop_table("dm_team_work_logs")
    op.drop_column("dm_team_tasks","dependencies")
