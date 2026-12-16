"""Add tags to shared resources and scheduled team tasks."""
from alembic import op
import sqlalchemy as sa

revision = "d6f8c90124b2"
down_revision = "d5c8e90124a1"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("dm_team_groups", "dm_team_projects", "dm_team_work_logs"):
        op.add_column(table, sa.Column("tags", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("dm_team_tasks", sa.Column("due_time", sa.String(5), nullable=False, server_default=""))
    op.add_column("dm_team_tasks", sa.Column("alarm_minutes", sa.Integer(), nullable=True))


def downgrade():
    op.drop_column("dm_team_tasks", "alarm_minutes")
    op.drop_column("dm_team_tasks", "due_time")
    for table in ("dm_team_work_logs", "dm_team_projects", "dm_team_groups"):
        op.drop_column(table, "tags")
