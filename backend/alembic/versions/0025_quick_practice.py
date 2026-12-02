"""Quick practice drafts started from the reading page.

Revision ID: 0025_quick_practice
Revises: 0024_reading_context_backfill

A quick practice has no mentor session, so ``session_id`` becomes nullable.
``client_request_id`` makes repeated starts idempotent, and ``origin`` keeps
reading-page drafts out of the mentor draft preview/confirmation endpoints.
Existing rows are mentor drafts and keep their session id.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0025_quick_practice"
down_revision = "0024_reading_context_backfill"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.alter_column(
            "session_id",
            existing_type=sa.String(length=36),
            nullable=True,
        )
        batch.add_column(
            sa.Column(
                "origin",
                sa.String(length=20),
                nullable=False,
                server_default="mentor",
            )
        )
        batch.add_column(sa.Column("client_request_id", sa.String(length=100), nullable=True))
        batch.create_unique_constraint(
            "uq_mentor_exercise_drafts_user_request",
            ["user_id", "client_request_id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    quick_practice = bind.execute(
        sa.text("SELECT COUNT(*) FROM mentor_exercise_drafts WHERE session_id IS NULL")
    ).scalar_one()
    if quick_practice:
        raise RuntimeError(
            "Cannot downgrade while quick-practice drafts exist: their request/assessment "
            "mapping would be lost. Remove or export those drafts explicitly first."
        )
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.drop_constraint(
            "uq_mentor_exercise_drafts_user_request",
            type_="unique",
        )
        batch.drop_column("client_request_id")
        batch.drop_column("origin")
        batch.alter_column(
            "session_id",
            existing_type=sa.String(length=36),
            nullable=False,
        )
