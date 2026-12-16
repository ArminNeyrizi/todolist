"""Rich task metadata and per-user organizer state."""
from alembic import op
import sqlalchemy as sa

revision = "efa53972ac12"
down_revision = "cc5b241edd01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "todo_tasks",
        sa.Column("details", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )
    op.add_column(
        "todo_projects",
        sa.Column("details", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )
    op.create_table(
        "todo_organizers",
        sa.Column(
            "user_id",
            sa.UUID(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("data", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("todo_organizers")
    op.drop_column("todo_projects", "details")
    op.drop_column("todo_tasks", "details")
