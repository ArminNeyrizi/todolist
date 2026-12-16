"""Add receipts for durable personal offline task operations."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "d7aa170214e1"
down_revision = "d6f8c90124b2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "todo_offline_receipts",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("user.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("operation_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
    )


def downgrade():
    op.drop_table("todo_offline_receipts")
