"""Mark generated path steps stale when their inputs change.

Revision ID: 0031_learning_path_steps_stale
Revises: 0030_learning_path_steps

The steps stay visible and editable; the flag tells the UI that regenerating
will replace them. No formal learning rows are involved.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0031_learning_path_steps_stale"
down_revision = "0030_learning_path_steps"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.add_column(
            sa.Column("steps_stale", sa.Boolean(), nullable=False, server_default=sa.false())
        )


def downgrade() -> None:
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.drop_column("steps_stale")
