"""Exercise confirmation claim and question explanations.

Revision ID: 0018_mentor_exercise_confirm
Revises: 0017_mentor_answer_scope

Confirmation must claim a pending draft with one database-level atomic update so
two service instances cannot both create an assessment. `confirmation_started_at`
records that claim and lets a crashed confirmation be reclaimed after a timeout.
Exercise questions also keep their explanation so the result page can show it.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0018_mentor_exercise_confirm"
down_revision = "0017_mentor_answer_scope"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.add_column(
            sa.Column("confirmation_started_at", sa.DateTime(timezone=True), nullable=True)
        )
    with op.batch_alter_table("assessment_questions") as batch:
        batch.add_column(sa.Column("explanation", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("assessment_questions") as batch:
        batch.drop_column("explanation")
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.drop_column("confirmation_started_at")
