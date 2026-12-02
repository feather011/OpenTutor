"""Add an explicit confirmation claim token.

Revision ID: 0019_mentor_confirm_token
Revises: 0018_mentor_exercise_confirm

A timestamp is a poor ownership marker: a resumed request must prove it still
owns the claim, and comparing datetimes across dialects is fragile. The claim
token is set by the atomic UPDATE and must match when the draft is bound to its
assessment; a lost claim rolls back its own assessment.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0019_mentor_confirm_token"
down_revision = "0018_mentor_exercise_confirm"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.add_column(sa.Column("confirmation_token", sa.String(length=36), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("mentor_exercise_drafts") as batch:
        batch.drop_column("confirmation_token")
