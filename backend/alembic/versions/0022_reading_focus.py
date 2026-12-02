"""Reading focus columns for mentor user turns.

Revision ID: 0022_reading_focus
Revises: 0021_question_bank_import

A focus turn records the exact resource/paragraph the learner selected so a
retry can rebuild the same evidence. Both columns are nullable: ordinary mentor
messages have no focus. No backfill or data rewrite is needed.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0022_reading_focus"
down_revision = "0021_question_bank_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.add_column(sa.Column("answer_focus_resource_id", sa.String(length=36), nullable=True))
        batch.add_column(
            sa.Column("answer_focus_paragraph_id", sa.String(length=20), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.drop_column("answer_focus_paragraph_id")
        batch.drop_column("answer_focus_resource_id")
