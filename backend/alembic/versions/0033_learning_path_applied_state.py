"""Applied state and stable result snapshot for learning-path drafts.

Revision ID: 0033_learning_path_applied_state
Revises: 0032_learning_path_artifacts

The result snapshot lets repeated applications of the same draft version return
identical IDs without reconstructing ordering from artifact rows.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0033_learning_path_applied_state"
down_revision = "0032_learning_path_artifacts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.add_column(sa.Column("applied_version", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("applied_result", sa.JSON(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    applied = bind.execute(
        sa.text("SELECT COUNT(*) FROM learning_path_drafts WHERE applied_version IS NOT NULL")
    ).scalar_one()
    if applied:
        raise RuntimeError("无法降级：已有已应用的学习路径；请先清理已应用草稿")
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.drop_column("applied_result")
        batch_op.drop_column("applied_at")
        batch_op.drop_column("applied_version")
