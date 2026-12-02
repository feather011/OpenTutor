"""Persist the answer scope of a mentor turn.

Revision ID: 0017_mentor_answer_scope
Revises: 0016_mentor_resource_learning

Retry must repeat the original question under the original scope, even after a
reload changed what the composer shows. The user message therefore stores the
normalized scope, and for selected-scope turns the resource IDs that were in
force when it was sent. Retrieval coverage is stored on the assistant message so
a reloaded page can still say how much of the scope was searched.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0017_mentor_answer_scope"
down_revision = "0016_mentor_resource_learning"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.add_column(sa.Column("answer_scope", sa.String(length=20), nullable=True))
        batch.add_column(sa.Column("answer_resource_ids", sa.JSON(), nullable=True))
        batch.add_column(sa.Column("retrieval", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.drop_column("retrieval")
        batch.drop_column("answer_resource_ids")
        batch.drop_column("answer_scope")
