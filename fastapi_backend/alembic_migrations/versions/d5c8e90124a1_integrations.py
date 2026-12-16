"""Scoped integration credentials and authorization grants."""
from alembic import op
import sqlalchemy as sa

revision = "d5c8e90124a1"
down_revision = "d4b6c8e90124"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("dm_integrations",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="CASCADE")),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)))
    op.create_index("ix_dm_integrations_owner", "dm_integrations", ["user_id", "kind"])


def downgrade():
    op.drop_table("dm_integrations")
