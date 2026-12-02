"""Archive state for mentor sessions.

Revision ID: 0027_session_archive
Revises: 0026_context_resource_ids

``archived_at`` is nullable: NULL means active. Existing sessions therefore stay
active with no backfill. The index supports owner-scoped status listings.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0027_session_archive"
down_revision = "0026_context_resource_ids"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_sessions") as batch:
        batch.add_column(sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
        batch.create_index(
            "ix_mentor_sessions_user_archived_updated",
            ["user_id", "archived_at", "updated_at"],
        )


def downgrade() -> None:
    with op.batch_alter_table("mentor_sessions") as batch:
        batch.drop_index("ix_mentor_sessions_user_archived_updated")
        batch.drop_column("archived_at")
