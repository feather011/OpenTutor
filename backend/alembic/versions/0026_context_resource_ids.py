"""Persist the resource ids actually replayed in a turn's history.

Revision ID: 0026_context_resource_ids
Revises: 0025_quick_practice

The old boolean only said that resource material was present. When a later
answer restates an earlier source without citing it, replaying that answer can
still leak material whose file has since left the project. Recording the actual
source ids lets history filtering validate every inherited source.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0026_context_resource_ids"
down_revision = "0025_quick_practice"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.add_column(sa.Column("answer_context_resource_ids", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.drop_column("answer_context_resource_ids")
