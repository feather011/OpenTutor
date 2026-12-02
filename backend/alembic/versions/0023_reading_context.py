"""Persist whether a mentor turn inherited resource context.

Revision ID: 0023_reading_context
Revises: 0022_reading_focus

A general chat turn can restate an earlier resource answer without producing its
own citations. Focus turns must exclude such inherited turns, so each user turn
records whether the history sent to the model contained resource-grounded
material. Existing resource-scoped turns are marked true. General turns that inherited
resource material are repaired by 0024 using their assistants' verified
citations; this migration does not guess from ordering alone.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0023_reading_context"
down_revision = "0022_reading_focus"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.add_column(
            sa.Column(
                "answer_context_has_resource",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )

    bind = op.get_bind()
    bind.execute(
        sa.text(
            "UPDATE mentor_messages SET answer_context_has_resource = :true "
            "WHERE role = 'user' AND answer_scope IN ('project', 'selected')"
        ),
        {"true": True},
    )
    # Existing general turns are repaired by 0024 from verified citations;
    # this migration only marks turns that were themselves resource-scoped.


def downgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch:
        batch.drop_column("answer_context_has_resource")
