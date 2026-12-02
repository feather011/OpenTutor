"""Add mentor resource selection, citations and exercise drafts."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_mentor_resource_learning"
down_revision: str | None = "0015_resource_files"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "mentor_sessions",
        sa.Column(
            "selected_resource_ids",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.add_column("mentor_messages", sa.Column("citations", sa.JSON(), nullable=True))
    op.add_column("assessment_questions", sa.Column("source", sa.JSON(), nullable=True))
    op.create_table(
        "mentor_exercise_drafts",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.Column("session_id", sa.String(36), nullable=False),
        sa.Column("resource_ids", sa.JSON(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("assessment_id", sa.String(36), nullable=True),
        sa.Column("validation", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_exercise_drafts"),
        sa.UniqueConstraint("assessment_id", name="uq_mentor_exercise_drafts_assessment"),
    )
    op.create_index(
        "ix_mentor_exercise_drafts_user_project",
        "mentor_exercise_drafts",
        ["user_id", "project_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_mentor_exercise_drafts_user_project", table_name="mentor_exercise_drafts")
    op.drop_table("mentor_exercise_drafts")
    with op.batch_alter_table("assessment_questions") as batch:
        batch.drop_column("source")
    with op.batch_alter_table("mentor_messages") as batch:
        batch.drop_column("citations")
    with op.batch_alter_table("mentor_sessions") as batch:
        batch.drop_column("selected_resource_ids")
